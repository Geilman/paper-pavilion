package ai

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"paper-pavilion/internal/metasearch"
)

type memoryStore struct {
	values map[string]string
}

func (m *memoryStore) LoadSetting(_ context.Context, key string) (string, bool, error) {
	value, ok := m.values[key]
	return value, ok, nil
}

func (m *memoryStore) SaveSetting(_ context.Context, key, value string) error {
	m.values[key] = value
	return nil
}

func TestSaveKeepsAndClearsAPIKey(t *testing.T) {
	store := &memoryStore{values: map[string]string{}}
	manager := New(store)
	ctx := context.Background()

	public, err := manager.Save(ctx, SettingsInput{
		Enabled:  true,
		Provider: "openai",
		BaseURL:  "https://example.test/v1",
		Model:    "model-a",
		APIKey:   "secret-a",
		Sources:  []string{"bangumi", "unknown", "anilist"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !public.HasAPIKey || len(public.Sources) != 2 {
		t.Fatalf("public = %+v", public)
	}
	raw, _ := json.Marshal(public)
	if strings.Contains(string(raw), "secret-a") {
		t.Fatalf("public settings leak key: %s", raw)
	}

	public, err = manager.Save(ctx, SettingsInput{
		Enabled:  true,
		Provider: "openai",
		BaseURL:  "https://example.test/v1",
		Model:    "model-b",
		Sources:  []string{"bangumi"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if !public.HasAPIKey {
		t.Fatal("empty apiKey should keep the stored key")
	}

	public, err = manager.Save(ctx, SettingsInput{
		Enabled:     true,
		Provider:    "openai",
		BaseURL:     "https://example.test/v1",
		Model:       "model-b",
		ClearAPIKey: true,
		Sources:     []string{"bangumi"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if public.HasAPIKey {
		t.Fatal("clearApiKey should remove the key")
	}
}

func TestOpenAISuggestFiltersSourceURLs(t *testing.T) {
	var seenPath, seenAuth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPath = r.URL.Path
		seenAuth = r.Header.Get("Authorization")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"{\"title\":\"中文标题\",\"englishTitle\":\"English Title\",\"author\":\"作者\",\"series\":\"系列\",\"volume\":\"2\",\"summary\":\"简介\",\"tags\":[\"科幻\",\"科幻\",\"\"],\"sourceUrls\":[\"https://bgm.tv/subject/1\",\"https://evil.test/x\"],\"confidence\":1.4}"}}]}`))
	}))
	defer server.Close()

	store := &memoryStore{values: map[string]string{}}
	manager := New(store)
	ctx := context.Background()
	if _, err := manager.Save(ctx, SettingsInput{
		Enabled:  true,
		Provider: "openai",
		BaseURL:  server.URL + "/v1",
		Model:    "test-model",
		APIKey:   "secret",
		Sources:  []string{"bangumi"},
	}); err != nil {
		t.Fatal(err)
	}
	suggestion, err := manager.Suggest(ctx, BookInput{Title: "测试"}, []metasearch.Candidate{
		{Source: "bangumi", Title: "测试", URL: "https://bgm.tv/subject/1"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if seenPath != "/v1/chat/completions" || seenAuth != "Bearer secret" {
		t.Fatalf("path=%q auth=%q", seenPath, seenAuth)
	}
	if suggestion.Title != "中文标题" || suggestion.Confidence != 1 {
		t.Fatalf("suggestion = %+v", suggestion)
	}
	if strings.Join(suggestion.Tags, ",") != "科幻" {
		t.Fatalf("tags = %+v", suggestion.Tags)
	}
	if len(suggestion.SourceURLs) != 1 || suggestion.SourceURLs[0] != "https://bgm.tv/subject/1" {
		t.Fatalf("source urls = %+v", suggestion.SourceURLs)
	}
}

func TestAnthropicUsesMessagesEndpoint(t *testing.T) {
	var seenPath, seenKey, seenVersion string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPath = r.URL.Path
		seenKey = r.Header.Get("x-api-key")
		seenVersion = r.Header.Get("anthropic-version")
		_, _ = w.Write([]byte(`{"content":[{"type":"text","text":"{\"title\":\"标题\"}"}]}`))
	}))
	defer server.Close()

	manager := New(&memoryStore{values: map[string]string{}})
	ctx := context.Background()
	if _, err := manager.Save(ctx, SettingsInput{
		Enabled:  true,
		Provider: "anthropic",
		BaseURL:  server.URL,
		Model:    "claude-test",
		APIKey:   "secret",
		Sources:  []string{"anilist"},
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := manager.Suggest(ctx, BookInput{Title: "测试"}, nil); err != nil {
		t.Fatal(err)
	}
	if seenPath != "/v1/messages" || seenKey != "secret" || seenVersion == "" {
		t.Fatalf("path=%q key=%q version=%q", seenPath, seenKey, seenVersion)
	}
}

func TestSuggestRejectsInvalidJSON(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"不是 JSON"}}]}`))
	}))
	defer server.Close()
	manager := New(&memoryStore{values: map[string]string{}})
	ctx := context.Background()
	if _, err := manager.Save(ctx, SettingsInput{
		Enabled:  true,
		Provider: "openai",
		BaseURL:  server.URL,
		Model:    "test",
		Sources:  []string{"bangumi"},
	}); err != nil {
		t.Fatal(err)
	}
	_, err := manager.Suggest(ctx, BookInput{Title: "测试"}, nil)
	if !errors.Is(err, ErrInvalidResponse) {
		t.Fatalf("err = %v", err)
	}
}

func TestSuggestRequiresEnabled(t *testing.T) {
	manager := New(&memoryStore{values: map[string]string{}})
	_, err := manager.Suggest(context.Background(), BookInput{Title: "测试"}, nil)
	if !errors.Is(err, ErrDisabled) {
		t.Fatalf("err = %v", err)
	}
}
