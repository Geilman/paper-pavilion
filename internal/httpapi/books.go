package httpapi

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/store"
)

type bookDTO struct {
	ID                    int64     `json:"id"`
	Filename              string    `json:"filename"`
	Title                 string    `json:"title"`
	EnglishTitle          string    `json:"englishTitle"`
	TitleOverride         string    `json:"titleOverride"`
	Author                string    `json:"author"`
	AuthorOverride        string    `json:"authorOverride"`
	Tags                  []string  `json:"tags"`
	Rating                int       `json:"rating"`
	Series                string    `json:"series"`
	Volume                string    `json:"volume"`
	Summary               string    `json:"summary"`
	Language              string    `json:"language"`
	Uncensored            bool      `json:"uncensored"`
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
		EnglishTitle:          r.EnglishTitle,
		TitleOverride:         r.Meta.Title,
		Author:                r.Author,
		AuthorOverride:        r.Meta.Author,
		Tags:                  tags,
		Rating:                r.Meta.Rating,
		Series:                r.Series,
		Volume:                r.Volume,
		Summary:               r.Summary,
		Language:              r.Language,
		Uncensored:            r.Uncensored,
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
	if wantsBookPage(r) {
		d.listBooksPage(w, r)
		return
	}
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

type authorDetailDTO struct {
	Name         string    `json:"name"`
	EnglishName  string    `json:"englishName"`
	JapaneseName string    `json:"japaneseName"`
	Aliases      []string  `json:"aliases"`
	Count        int       `json:"count"`
	Books        []bookDTO `json:"books"`
}

var (
	errAuthorNameRequired = errors.New("author name required")
	errAuthorNotFound     = errors.New("author not found")
)

// authorNameParam returns the decoded {name} path parameter. chi reads
// r.URL.RawPath when it is set, so names containing characters such as
// parentheses can arrive percent-encoded even in r.URL.Path; unescape them
// before looking up the author.
func authorNameParam(r *http.Request) (string, error) {
	name, err := url.PathUnescape(chi.URLParam(r, "name"))
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(name), nil
}

func (d Deps) getAuthor(w http.ResponseWriter, r *http.Request) {
	name, err := authorNameParam(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "作者名称无效")
		return
	}
	detail, err := d.loadAuthorDetail(r.Context(), name)
	switch {
	case errors.Is(err, errAuthorNameRequired):
		writeError(w, http.StatusBadRequest, "bad_request", "作者名称不能为空")
	case errors.Is(err, errAuthorNotFound):
		writeError(w, http.StatusNotFound, "author_not_found", "作者不存在")
	case err != nil:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	default:
		writeJSON(w, http.StatusOK, detail)
	}
}

func (d Deps) loadAuthorDetail(ctx context.Context, name string) (authorDetailDTO, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return authorDetailDTO{}, errAuthorNameRequired
	}
	books, err := d.Store.ListBooks(ctx, store.BookFilter{})
	if err != nil {
		return authorDetailDTO{}, err
	}
	snapshot := d.Library.Snapshot()
	canonical := snapshot.CanonicalAuthor(name)
	info := snapshot.Authors[canonical]
	out := make([]bookDTO, 0)
	for _, b := range books {
		resolved := library.Resolve(b, snapshot)
		if resolved.Author == canonical {
			out = append(out, toBookDTO(resolved))
		}
	}
	if len(out) == 0 {
		if _, exists := snapshot.Authors[canonical]; !exists {
			return authorDetailDTO{}, errAuthorNotFound
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Title != out[j].Title {
			return out[i].Title < out[j].Title
		}
		return out[i].ID < out[j].ID
	})
	aliases := info.Aliases
	if aliases == nil {
		aliases = []string{}
	}
	return authorDetailDTO{
		Name:         canonical,
		EnglishName:  info.EnglishName,
		JapaneseName: info.JapaneseName,
		Aliases:      aliases,
		Count:        len(out),
		Books:        out,
	}, nil
}
