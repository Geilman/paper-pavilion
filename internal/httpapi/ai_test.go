package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"

	aidata "paper-pavilion/internal/ai"
	"paper-pavilion/internal/metasearch"
)

type testAiStore struct {
	values map[string]string
}

func (s *testAiStore) LoadSetting(_ context.Context, key string) (string, bool, error) {
	value, ok := s.values[key]
	return value, ok, nil
}

func (s *testAiStore) SaveSetting(_ context.Context, key, value string) error {
	s.values[key] = value
	return nil
}

func enableTestAI(t *testing.T, d *Deps, aiURL, metaURL string) *aidata.Manager {
	t.Helper()
	manager := aidata.New(&testAiStore{values: map[string]string{}})
	if _, err := manager.Save(context.Background(), aidata.SettingsInput{
		Enabled:  true,
		Provider: "openai",
		BaseURL:  aiURL + "/v1",
		Model:    "test-model",
		APIKey:   "secret",
		Sources:  []string{"bangumi", "anilist"},
	}); err != nil {
		t.Fatal(err)
	}
	d.AI = manager
	searcher := metasearch.New(nil)
	searcher.BangumiURL = metaURL
	searcher.AniListURL = metaURL + "/graphql"
	d.Search = searcher
	return manager
}

func TestAiSettingsNeverLeaksKey(t *testing.T) {
	d := newTestDeps(t, "")
	enableTestAI(t, &d, "https://ai.test", "https://meta.test")
	h := New(d)
	rec := doRequest(t, h, http.MethodGet, "/api/ai/settings")
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	if strings.Contains(rec.Body.String(), "secret") || !strings.Contains(rec.Body.String(), `"hasApiKey":true`) {
		t.Fatalf("body = %s", rec.Body.String())
	}
}

func TestAiSuggestReturnsCandidatesAndFiltersURLs(t *testing.T) {
	aiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"title\":\"补全标题\",\"author\":\"补全作者\",\"tags\":[\"科幻\"],\"sourceUrls\":[\"https://bgm.tv/subject/12\",\"https://fake.test/x\"],\"confidence\":0.9}"}}]}`))
	}))
	defer aiServer.Close()
	metaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/search/subject/") {
			_, _ = w.Write([]byte(`{"list":[{"id":12,"name":"Test","name_cn":"测试漫画","summary":"简介"}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"data":{"Page":{"media":[]}}}`))
	}))
	defer metaServer.Close()

	d := newTestDeps(t, "")
	enableTestAI(t, &d, aiServer.URL, metaServer.URL)
	book := insertBook(t, d.Store, "A.zip", "测试漫画", "未知作者", 4)
	h := New(d)

	rec := doJSONRequest(t, h, http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/ai/suggest", `{}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
	var body aiSuggestResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Suggestion.Title != "补全标题" || len(body.Candidates) != 1 {
		t.Fatalf("body = %+v", body)
	}
	if len(body.Suggestion.SourceURLs) != 1 || body.Suggestion.SourceURLs[0] != "https://bgm.tv/subject/12" {
		t.Fatalf("urls = %+v", body.Suggestion.SourceURLs)
	}
	if len(body.Warnings) != 0 {
		t.Fatalf("warnings = %+v", body.Warnings)
	}
}

func TestAiSuggestDisabled(t *testing.T) {
	d := newTestDeps(t, "")
	enableTestAI(t, &d, "https://ai.test", "https://meta.test")
	settings := aidata.New(&testAiStore{values: map[string]string{}})
	d.AI = settings
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	h := New(d)
	rec := doJSONRequest(t, h, http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/ai/suggest", `{}`)
	if rec.Code != http.StatusConflict || !strings.Contains(rec.Body.String(), "ai_disabled") {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
}

func TestAiInvalidResponseMapsTo502(t *testing.T) {
	aiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"not json"}}]}`))
	}))
	defer aiServer.Close()
	metaServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"list":[]}`))
	}))
	defer metaServer.Close()

	d := newTestDeps(t, "")
	enableTestAI(t, &d, aiServer.URL, metaServer.URL)
	book := insertBook(t, d.Store, "A.zip", "A", "作者", 1)
	h := New(d)
	rec := doJSONRequest(t, h, http.MethodPost, "/api/books/"+strconv.FormatInt(book.ID, 10)+"/ai/suggest", `{}`)
	if rec.Code != http.StatusBadGateway || !strings.Contains(rec.Body.String(), "ai_invalid_response") {
		t.Fatalf("status = %d; body=%s", rec.Code, rec.Body.String())
	}
}
