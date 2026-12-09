package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/store"
)

type metadataPatch struct {
	Title        *string   `json:"title"`
	EnglishTitle *string   `json:"englishTitle"`
	Author       *string   `json:"author"`
	Tags         *[]string `json:"tags"`
	Rating       *int      `json:"rating"`
	Series       *string   `json:"series"`
	Volume       *string   `json:"volume"`
	Summary      *string   `json:"summary"`
	Language     *string   `json:"language"`
	Uncensored   *bool     `json:"uncensored"`
	Direction    *string   `json:"direction"`
	Note         *string   `json:"note"`
}

// updateBookMetadata writes user-editable fields to library.yaml. Empty
// strings clear an override so parsing defaults apply again.
func (d Deps) updateBookMetadata(w http.ResponseWriter, r *http.Request) {
	id, err := parseBookID(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	book, err := d.Store.GetBook(r.Context(), id)
	if errors.Is(err, store.ErrNotFound) {
		writeError(w, http.StatusNotFound, "not_found", "书目不存在")
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}

	var patch metadataPatch
	if !decodeJSON(w, r, &patch) {
		return
	}
	if patch.Rating != nil && (*patch.Rating < 0 || *patch.Rating > 5) {
		writeError(w, http.StatusBadRequest, "bad_request", "评分必须在 0 到 5 之间")
		return
	}
	if patch.Direction != nil {
		dir := strings.TrimSpace(*patch.Direction)
		if dir != "" && dir != "rtl" && dir != "ltr" {
			writeError(w, http.StatusBadRequest, "bad_request", "阅读方向必须是 rtl 或 ltr")
			return
		}
	}
	if patch.Language != nil {
		lang := strings.TrimSpace(*patch.Language)
		if lang != "" && lang != "zh" && lang != "en" && lang != "ja" {
			writeError(w, http.StatusBadRequest, "bad_request", "语言必须是 zh、en 或 ja")
			return
		}
	}

	err = d.Library.UpdateBook(book.Filename, func(meta *library.BookMeta) {
		if patch.Title != nil {
			meta.Title = strings.TrimSpace(*patch.Title)
		}
		if patch.EnglishTitle != nil {
			meta.EnglishTitle = strings.TrimSpace(*patch.EnglishTitle)
		}
		if patch.Author != nil {
			meta.Author = strings.TrimSpace(*patch.Author)
		}
		if patch.Tags != nil {
			meta.Tags = normalizeTags(*patch.Tags)
		}
		if patch.Rating != nil {
			meta.Rating = *patch.Rating
		}
		if patch.Series != nil {
			meta.Series = strings.TrimSpace(*patch.Series)
		}
		if patch.Volume != nil {
			meta.Volume = strings.TrimSpace(*patch.Volume)
		}
		if patch.Summary != nil {
			meta.Summary = strings.TrimSpace(*patch.Summary)
		}
		if patch.Language != nil {
			meta.Language = strings.TrimSpace(*patch.Language)
		}
		if patch.Uncensored != nil {
			meta.Uncensored = *patch.Uncensored
		}
		if patch.Direction != nil {
			meta.ReadingDirection = strings.TrimSpace(*patch.Direction)
		}
		if patch.Note != nil {
			meta.Note = strings.TrimSpace(*patch.Note)
		}
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}

	updated, err := d.Store.GetBook(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, toBookDTO(library.Resolve(updated, d.Library.Snapshot())))
}

func normalizeTags(tags []string) []string {
	seen := make(map[string]bool, len(tags))
	out := make([]string, 0, len(tags))
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" || seen[tag] {
			continue
		}
		seen[tag] = true
		out = append(out, tag)
	}
	if len(out) == 0 {
		return nil
	}
	return out
}
