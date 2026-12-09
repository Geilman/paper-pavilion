package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/store"
)

const maxBatchBooks = 500

type batchSet struct {
	Author *string `json:"author"`
	Series *string `json:"series"`
	Volume *string `json:"volume"`
	Rating *int    `json:"rating"`
}

type batchRequest struct {
	IDs        []int64  `json:"ids"`
	Set        batchSet `json:"set"`
	TagsAdd    []string `json:"tagsAdd"`
	TagsRemove []string `json:"tagsRemove"`
}

type batchResponse struct {
	Updated int `json:"updated"`
	Skipped int `json:"skipped"`
}

// batchBooks applies one metadata patch to several books and writes
// library.yaml once.
func (d Deps) batchBooks(w http.ResponseWriter, r *http.Request) {
	var body batchRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	if len(body.IDs) == 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "请先选择作品")
		return
	}
	if len(body.IDs) > maxBatchBooks {
		writeError(w, http.StatusBadRequest, "bad_request", "一次最多修改 500 部作品")
		return
	}
	if body.Set.Rating != nil && (*body.Set.Rating < 0 || *body.Set.Rating > 5) {
		writeError(w, http.StatusBadRequest, "bad_request", "评分必须在 0 到 5 之间")
		return
	}
	if body.Set.Author == nil && body.Set.Series == nil && body.Set.Volume == nil &&
		body.Set.Rating == nil && len(body.TagsAdd) == 0 && len(body.TagsRemove) == 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "没有要修改的字段")
		return
	}
	addTags := normalizeTags(body.TagsAdd)
	removeTags := normalizeTags(body.TagsRemove)

	seen := make(map[int64]bool, len(body.IDs))
	filenames := make([]string, 0, len(body.IDs))
	skipped := 0
	for _, id := range body.IDs {
		if id <= 0 || seen[id] {
			skipped++
			continue
		}
		seen[id] = true
		book, err := d.Store.GetBook(r.Context(), id)
		if errors.Is(err, store.ErrNotFound) || (err == nil && book.Missing) {
			skipped++
			continue
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
			return
		}
		filenames = append(filenames, book.Filename)
	}

	updated, err := d.Library.UpdateBooks(filenames, func(meta *library.BookMeta) {
		if body.Set.Author != nil {
			meta.Author = strings.TrimSpace(*body.Set.Author)
		}
		if body.Set.Series != nil {
			meta.Series = strings.TrimSpace(*body.Set.Series)
		}
		if body.Set.Volume != nil {
			meta.Volume = strings.TrimSpace(*body.Set.Volume)
		}
		if body.Set.Rating != nil {
			meta.Rating = *body.Set.Rating
		}
		if len(addTags) > 0 || len(removeTags) > 0 {
			meta.Tags = mergeTags(meta.Tags, addTags, removeTags)
		}
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, batchResponse{Updated: updated, Skipped: skipped})
}

type tagRenameRequest struct {
	From string `json:"from"`
	To   string `json:"to"`
}

type tagDeleteRequest struct {
	Name string `json:"name"`
}

type tagMutationResponse struct {
	Updated int `json:"updated"`
}

// listTags returns tag counts for visible books.
func (d Deps) listTags(w http.ResponseWriter, r *http.Request) {
	books, err := d.Store.ListBooks(r.Context(), store.BookFilter{})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	resolved := make([]library.Resolved, 0, len(books))
	for _, b := range books {
		resolved = append(resolved, library.Resolve(b, snapshot))
	}
	_, tags, _, _ := facetsFor(resolved)
	writeJSON(w, http.StatusOK, map[string]any{"tags": tags})
}

func (d Deps) renameTag(w http.ResponseWriter, r *http.Request) {
	var body tagRenameRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	from := strings.TrimSpace(body.From)
	to := strings.TrimSpace(body.To)
	if from == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "标签名不能为空")
		return
	}
	if from == to {
		writeJSON(w, http.StatusOK, tagMutationResponse{Updated: 0})
		return
	}
	filenames, ok := d.visibleFilenames(w, r)
	if !ok {
		return
	}
	updated, err := d.Library.MutateBooksFor(filenames, func(meta *library.BookMeta) bool {
		if !containsString(meta.Tags, from) {
			return false
		}
		if to == "" {
			meta.Tags = mergeTags(meta.Tags, nil, []string{from})
		} else {
			meta.Tags = replaceTag(meta.Tags, from, to)
		}
		return true
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tagMutationResponse{Updated: updated})
}

func (d Deps) deleteTag(w http.ResponseWriter, r *http.Request) {
	var body tagDeleteRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "标签名不能为空")
		return
	}
	filenames, ok := d.visibleFilenames(w, r)
	if !ok {
		return
	}
	updated, err := d.Library.MutateBooksFor(filenames, func(meta *library.BookMeta) bool {
		if !containsString(meta.Tags, name) {
			return false
		}
		meta.Tags = mergeTags(meta.Tags, nil, []string{name})
		return true
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, tagMutationResponse{Updated: updated})
}

func (d Deps) visibleFilenames(w http.ResponseWriter, r *http.Request) ([]string, bool) {
	books, err := d.Store.ListBooks(r.Context(), store.BookFilter{})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return nil, false
	}
	out := make([]string, 0, len(books))
	for _, book := range books {
		out = append(out, book.Filename)
	}
	return out, true
}

// mergeTags removes unwanted tags, appends new ones, and keeps first-seen
// order with case-sensitive de-duplication.
func mergeTags(current, add, remove []string) []string {
	drop := make(map[string]bool, len(remove))
	for _, tag := range remove {
		drop[tag] = true
	}
	keep := make(map[string]bool, len(current)+len(add))
	out := make([]string, 0, len(current)+len(add))
	for _, tag := range append(append([]string(nil), current...), add...) {
		tag = strings.TrimSpace(tag)
		if tag == "" || drop[tag] || keep[tag] {
			continue
		}
		keep[tag] = true
		out = append(out, tag)
	}
	return out
}

// replaceTag renames a tag in place and drops the duplicate that already
// existed later in the list.
func replaceTag(tags []string, from, to string) []string {
	seen := make(map[string]bool, len(tags))
	out := make([]string, 0, len(tags))
	for _, tag := range tags {
		if tag == from {
			tag = to
		}
		tag = strings.TrimSpace(tag)
		if tag == "" || seen[tag] {
			continue
		}
		seen[tag] = true
		out = append(out, tag)
	}
	return out
}
