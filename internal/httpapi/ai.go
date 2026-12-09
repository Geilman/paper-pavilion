package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"paper-pavilion/internal/ai"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/metasearch"
	"paper-pavilion/internal/store"
)

type aiSettingsAdapter struct {
	store *store.Store
}

func (a aiSettingsAdapter) LoadSetting(ctx context.Context, key string) (string, bool, error) {
	value, err := a.store.GetSetting(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return value, true, nil
}

func (a aiSettingsAdapter) SaveSetting(ctx context.Context, key, value string) error {
	return a.store.SetSetting(ctx, key, value)
}

func (d Deps) aiSettings(w http.ResponseWriter, r *http.Request) {
	if d.AI == nil {
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
		return
	}
	settings, err := d.AI.Public(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (d Deps) saveAiSettings(w http.ResponseWriter, r *http.Request) {
	if d.AI == nil {
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
		return
	}
	var input ai.SettingsInput
	if !decodeJSON(w, r, &input) {
		return
	}
	settings, err := d.AI.Save(r.Context(), input)
	if err != nil {
		d.writeAiError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, settings)
}

func (d Deps) testAi(w http.ResponseWriter, r *http.Request) {
	if d.AI == nil {
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
		return
	}
	var input ai.SettingsInput
	if !decodeJSON(w, r, &input) {
		return
	}
	result, err := d.AI.Test(r.Context(), input)
	if err != nil {
		d.writeAiError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, result)
}

type aiSuggestResponse struct {
	Suggestion ai.Suggestion          `json:"suggestion"`
	Candidates []metasearch.Candidate `json:"candidates"`
	Warnings   []string               `json:"warnings"`
}

func (d Deps) aiSuggest(w http.ResponseWriter, r *http.Request) {
	if d.AI == nil {
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
		return
	}
	book, ok := d.loadBook(w, r)
	if !ok {
		return
	}
	settings, err := d.AI.Load(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	if !settings.Enabled {
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
		return
	}
	resolved := library.Resolve(book, d.Library.Snapshot())
	query := strings.TrimSpace(resolved.Title)
	if author := strings.TrimSpace(resolved.Author); author != "" && author != library.UnknownAuthor {
		query += " " + author
	}
	candidates := []metasearch.Candidate{}
	warnings := []string{}
	if d.Search != nil {
		candidates, warnings = d.Search.Search(r.Context(), query, settings.Sources)
	}
	if warnings == nil {
		warnings = []string{}
	}
	if candidates == nil {
		candidates = []metasearch.Candidate{}
	}
	suggestion, err := d.AI.Suggest(r.Context(), ai.BookInput{
		Title:        resolved.Title,
		EnglishTitle: resolved.EnglishTitle,
		Author:       resolved.Author,
		Filename:     resolved.Book.Filename,
		Tags:         resolved.Meta.Tags,
	}, candidates)
	if err != nil {
		d.writeAiError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, aiSuggestResponse{
		Suggestion: suggestion,
		Candidates: candidates,
		Warnings:   warnings,
	})
}

func (d Deps) writeAiError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, ai.ErrDisabled):
		writeError(w, http.StatusConflict, "ai_disabled", "AI 功能未启用")
	case errors.Is(err, ai.ErrInvalidSettings):
		writeError(w, http.StatusBadRequest, "bad_request", strings.TrimPrefix(err.Error(), ai.ErrInvalidSettings.Error()+": "))
	case errors.Is(err, ai.ErrInvalidResponse):
		writeError(w, http.StatusBadGateway, "ai_invalid_response", "AI 返回了无法解析的结果")
	case errors.Is(err, ai.ErrRequestFailed):
		writeError(w, http.StatusBadGateway, "ai_failed", "AI 接口请求失败："+strings.TrimPrefix(err.Error(), ai.ErrRequestFailed.Error()+": "))
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}
