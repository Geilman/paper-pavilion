package metasearch

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
)

const (
	bangumiBase  = "https://api.bgm.tv"
	anilistURL   = "https://graphql.anilist.co"
	maxBodyBytes = 512 << 10
	perSource    = 8
)

type Candidate struct {
	Source       string `json:"source"`
	Title        string `json:"title"`
	EnglishTitle string `json:"englishTitle,omitempty"`
	Author       string `json:"author,omitempty"`
	Summary      string `json:"summary,omitempty"`
	URL          string `json:"url"`
}

type Searcher struct {
	Client     *http.Client
	BangumiURL string
	AniListURL string
}

func New(client *http.Client) *Searcher {
	if client == nil {
		client = &http.Client{Timeout: 8 * time.Second}
	}
	return &Searcher{Client: client, BangumiURL: bangumiBase, AniListURL: anilistURL}
}

// Search queries the enabled sources in parallel. A failed source only adds a
// warning so metadata suggestions can still be produced.
func (s *Searcher) Search(ctx context.Context, query string, sources []string) ([]Candidate, []string) {
	query = strings.TrimSpace(query)
	if query == "" {
		return nil, nil
	}
	type result struct {
		source     string
		candidates []Candidate
		err        error
	}
	enabled := make([]string, 0, len(sources))
	for _, source := range sources {
		switch source {
		case "bangumi", "anilist":
			enabled = append(enabled, source)
		}
	}
	ch := make(chan result, len(enabled))
	for _, source := range enabled {
		source := source
		go func() {
			switch source {
			case "bangumi":
				candidates, err := s.searchBangumi(ctx, query)
				ch <- result{source: source, candidates: candidates, err: err}
			case "anilist":
				candidates, err := s.searchAniList(ctx, query)
				ch <- result{source: source, candidates: candidates, err: err}
			}
		}()
	}
	candidates := make([]Candidate, 0, perSource*len(enabled))
	warnings := make([]string, 0)
	for range enabled {
		item := <-ch
		if item.err != nil {
			warnings = append(warnings, fmt.Sprintf("%s 查询失败：%v", sourceLabel(item.source), item.err))
			continue
		}
		candidates = append(candidates, item.candidates...)
	}
	return candidates, warnings
}

func sourceLabel(source string) string {
	if source == "anilist" {
		return "AniList"
	}
	return "Bangumi"
}

func (s *Searcher) searchBangumi(ctx context.Context, query string) ([]Candidate, error) {
	endpoint := strings.TrimRight(s.BangumiURL, "/") + "/search/subject/" + url.PathEscape(query) + "?type=2&responseGroup=small"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "PaperPavilion/1.0 (self-hosted manga library)")
	req.Header.Set("Accept", "application/json")
	raw, err := s.do(req)
	if err != nil {
		return nil, err
	}
	var body struct {
		List []struct {
			ID      int    `json:"id"`
			Name    string `json:"name"`
			NameCN  string `json:"name_cn"`
			Summary string `json:"summary"`
		} `json:"list"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, fmt.Errorf("解析响应失败")
	}
	out := make([]Candidate, 0, perSource)
	for _, item := range body.List {
		if len(out) >= perSource {
			break
		}
		title := strings.TrimSpace(item.NameCN)
		english := ""
		if title == "" {
			title = strings.TrimSpace(item.Name)
		} else {
			english = strings.TrimSpace(item.Name)
		}
		if title == "" || item.ID == 0 {
			continue
		}
		out = append(out, Candidate{
			Source:       "bangumi",
			Title:        title,
			EnglishTitle: english,
			Summary:      strings.TrimSpace(item.Summary),
			URL:          fmt.Sprintf("https://bgm.tv/subject/%d", item.ID),
		})
	}
	return out, nil
}

func (s *Searcher) searchAniList(ctx context.Context, query string) ([]Candidate, error) {
	const gql = `query ($search: String) {
  Page(perPage: 8) {
    media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
      id
      title { romaji english native }
      description(asHtml: false)
      staff(perPage: 1) { edges { node { name { full } } } }
    }
  }
}`
	payload, err := json.Marshal(map[string]any{"query": gql, "variables": map[string]string{"search": query}})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.AniListURL, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	raw, err := s.do(req)
	if err != nil {
		return nil, err
	}
	var body struct {
		Data struct {
			Page struct {
				Media []struct {
					ID    int `json:"id"`
					Title struct {
						Romaji  string `json:"romaji"`
						English string `json:"english"`
						Native  string `json:"native"`
					} `json:"title"`
					Description string `json:"description"`
					Staff       struct {
						Edges []struct {
							Node struct {
								Name struct {
									Full string `json:"full"`
								} `json:"name"`
							} `json:"node"`
						} `json:"edges"`
					} `json:"staff"`
				} `json:"media"`
			} `json:"Page"`
		} `json:"data"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, fmt.Errorf("解析响应失败")
	}
	out := make([]Candidate, 0, perSource)
	for _, item := range body.Data.Page.Media {
		if len(out) >= perSource {
			break
		}
		if item.ID == 0 {
			continue
		}
		title := strings.TrimSpace(item.Title.Native)
		if title == "" {
			title = strings.TrimSpace(item.Title.Romaji)
		}
		english := strings.TrimSpace(item.Title.English)
		if english == "" {
			english = strings.TrimSpace(item.Title.Romaji)
		}
		if title == "" {
			continue
		}
		author := ""
		if len(item.Staff.Edges) > 0 {
			author = strings.TrimSpace(item.Staff.Edges[0].Node.Name.Full)
		}
		out = append(out, Candidate{
			Source:       "anilist",
			Title:        title,
			EnglishTitle: english,
			Author:       author,
			Summary:      stripHTML(item.Description),
			URL:          fmt.Sprintf("https://anilist.co/manga/%d", item.ID),
		})
	}
	return out, nil
}

func (s *Searcher) do(req *http.Request) ([]byte, error) {
	resp, err := s.Client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("网络不可达")
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxBodyBytes+1))
	if err != nil {
		return nil, fmt.Errorf("读取响应失败")
	}
	if len(raw) > maxBodyBytes {
		return nil, fmt.Errorf("响应过大")
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("接口返回 %d", resp.StatusCode)
	}
	return raw, nil
}

var htmlTag = regexp.MustCompile(`<[^>]+>`)

func stripHTML(text string) string {
	text = strings.NewReplacer("<br>", "\n", "<br/>", "\n", "<br />", "\n").Replace(text)
	text = htmlTag.ReplaceAllString(text, "")
	return strings.TrimSpace(html.UnescapeString(text))
}
