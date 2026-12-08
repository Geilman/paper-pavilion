package httpapi

import (
	"errors"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/store"
)

type bookDTO struct {
	ID                    int64     `json:"id"`
	Filename              string    `json:"filename"`
	Title                 string    `json:"title"`
	TitleOverride         string    `json:"titleOverride"`
	Author                string    `json:"author"`
	AuthorOverride        string    `json:"authorOverride"`
	Tags                  []string  `json:"tags"`
	Rating                int       `json:"rating"`
	Note                  string    `json:"note"`
	PageCount             int       `json:"pageCount"`
	Direction             string    `json:"direction"`
	DirectionOverride     string    `json:"directionOverride"`
	DoublePageCoverSingle bool      `json:"doublePageCoverSingle"`
	Size                  int64     `json:"size"`
	Mtime                 int64     `json:"mtime"`
	AddedAt               time.Time `json:"addedAt"`
	Missing               bool      `json:"missing"`
}

func toBookDTO(r library.Resolved) bookDTO {
	tags := r.Meta.Tags
	if tags == nil {
		tags = []string{}
	}
	return bookDTO{
		ID:                    r.Book.ID,
		Filename:              r.Book.Filename,
		Title:                 r.Title,
		TitleOverride:         r.Meta.Title,
		Author:                r.Author,
		AuthorOverride:        r.Meta.Author,
		Tags:                  tags,
		Rating:                r.Meta.Rating,
		Note:                  r.Meta.Note,
		PageCount:             r.Book.PageCount,
		Direction:             r.Direction,
		DirectionOverride:     r.Meta.ReadingDirection,
		DoublePageCoverSingle: r.DoublePageCoverSingle,
		Size:                  r.Book.Size,
		Mtime:                 r.Book.Mtime,
		AddedAt:               r.Book.CreatedAt,
		Missing:               r.Book.Missing,
	}
}

func (d Deps) listBooks(w http.ResponseWriter, r *http.Request) {
	books, err := d.Store.ListBooks(r.Context(), store.BookFilter{})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	out := make([]bookDTO, 0, len(books))
	for _, b := range books {
		out = append(out, toBookDTO(library.Resolve(b, snapshot)))
	}
	writeJSON(w, http.StatusOK, map[string]any{"books": out})
}

func (d Deps) getBook(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(chi.URLParam(r, "id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(w, http.StatusBadRequest, "bad_request", "书目标识无效")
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
	writeJSON(w, http.StatusOK, toBookDTO(library.Resolve(book, d.Library.Snapshot())))
}

type authorDTO struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

func (d Deps) listAuthors(w http.ResponseWriter, r *http.Request) {
	books, err := d.Store.ListBooks(r.Context(), store.BookFilter{})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	snapshot := d.Library.Snapshot()
	counts := make(map[string]int)
	for _, b := range books {
		counts[library.Resolve(b, snapshot).Author]++
	}
	authors := make([]authorDTO, 0, len(counts))
	for name, count := range counts {
		authors = append(authors, authorDTO{Name: name, Count: count})
	}
	sort.Slice(authors, func(i, j int) bool {
		if authors[i].Count != authors[j].Count {
			return authors[i].Count > authors[j].Count
		}
		return authors[i].Name < authors[j].Name
	})
	writeJSON(w, http.StatusOK, map[string]any{"authors": authors})
}
