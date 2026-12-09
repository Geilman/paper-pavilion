package metasearch

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestSearchParsesBothSources(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/search/subject/", func(w http.ResponseWriter, r *http.Request) {
		if got := r.URL.Path; got != "/search/subject/测试 漫画" {
			t.Errorf("path = %q", got)
		}
		_, _ = w.Write([]byte(`{"list":[{"id":12,"name":"Test Manga","name_cn":"测试漫画","summary":"简介"}]}`))
	})
	mux.HandleFunc("/graphql", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":{"Page":{"media":[{"id":34,"title":{"romaji":"Romaji","english":"English","native":"日本語"},"description":"<p>Desc<br>line</p>","staff":{"edges":[{"node":{"name":{"full":"作者甲"}}}]}}]}}}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()

	searcher := New(server.Client())
	searcher.BangumiURL = server.URL
	searcher.AniListURL = server.URL + "/graphql"
	candidates, warnings := searcher.Search(context.Background(), "测试 漫画", []string{"bangumi", "anilist"})
	if len(warnings) != 0 {
		t.Fatalf("warnings = %+v", warnings)
	}
	if len(candidates) != 2 {
		t.Fatalf("candidates = %+v", candidates)
	}
	if candidates[0].Title != "测试漫画" || candidates[0].EnglishTitle != "Test Manga" || candidates[0].URL != "https://bgm.tv/subject/12" {
		t.Fatalf("bangumi = %+v", candidates[0])
	}
	if candidates[1].Author != "作者甲" || strings.Contains(candidates[1].Summary, "<") || !strings.Contains(candidates[1].Summary, "Desc") {
		t.Fatalf("anilist = %+v", candidates[1])
	}
}

func TestSearchDegradesWhenSourceFails(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/search/subject/", func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "boom", http.StatusInternalServerError)
	})
	mux.HandleFunc("/graphql", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"data":{"Page":{"media":[{"id":34,"title":{"native":"标题"},"staff":{"edges":[]}}]}}}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()

	searcher := New(server.Client())
	searcher.BangumiURL = server.URL
	searcher.AniListURL = server.URL + "/graphql"
	candidates, warnings := searcher.Search(context.Background(), "测试", []string{"bangumi", "anilist"})
	if len(candidates) != 1 || candidates[0].Source != "anilist" {
		t.Fatalf("candidates = %+v", candidates)
	}
	if len(warnings) != 1 || !strings.Contains(warnings[0], "Bangumi") {
		t.Fatalf("warnings = %+v", warnings)
	}
}
