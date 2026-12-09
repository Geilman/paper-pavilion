package httpapi

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"paper-pavilion/internal/library"
	"paper-pavilion/internal/store"
)

const (
	defaultBookPageSize = 24
	maxBookPageSize     = 100
)

type tagCountDTO struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

type bookPageDTO struct {
	Books     []bookDTO     `json:"books"`
	Total     int           `json:"total"`
	Filtered  int           `json:"filtered"`
	Page      int           `json:"page"`
	PageSize  int           `json:"pageSize"`
	Authors   []authorDTO   `json:"authors"`
	Tags      []tagCountDTO `json:"tags"`
	Series    []tagCountDTO `json:"series"`
	Languages []tagCountDTO `json:"languages"`
}

type bookQuery struct {
	page       int
	pageSize   int
	query      string
	author     string
	tag        string
	series     string
	language   string
	rating     string
	incomplete bool
	sortKey    string
	sortDir    string
}

func wantsBookPage(r *http.Request) bool {
	q := r.URL.Query()
	for _, key := range []string{"page", "pageSize", "q", "author", "tag", "series", "language", "rating", "incomplete", "sort"} {
		if q.Has(key) {
			return true
		}
	}
	return false
}

func parseBookQuery(r *http.Request) (bookQuery, error) {
	values := r.URL.Query()
	out := bookQuery{
		page:     1,
		pageSize: defaultBookPageSize,
		query:    strings.TrimSpace(values.Get("q")),
		author:   strings.TrimSpace(values.Get("author")),
		tag:      strings.TrimSpace(values.Get("tag")),
		series:   strings.TrimSpace(values.Get("series")),
		language: strings.TrimSpace(values.Get("language")),
		rating:   strings.TrimSpace(values.Get("rating")),
		sortKey:  "addedAt",
		sortDir:  "desc",
	}
	if raw := strings.TrimSpace(values.Get("incomplete")); raw != "" {
		switch raw {
		case "1", "true", "yes":
			out.incomplete = true
		case "0", "false", "no":
			out.incomplete = false
		default:
			return bookQuery{}, fmt.Errorf("完整度筛选无效")
		}
	}
	if raw := values.Get("page"); raw != "" {
		page, err := strconv.Atoi(raw)
		if err != nil || page < 1 {
			return bookQuery{}, fmt.Errorf("页码无效")
		}
		out.page = page
	}
	if raw := values.Get("pageSize"); raw != "" {
		size, err := strconv.Atoi(raw)
		if err != nil || size < 1 {
			return bookQuery{}, fmt.Errorf("每页数量无效")
		}
		if size > maxBookPageSize {
			size = maxBookPageSize
		}
		out.pageSize = size
	}
	switch out.rating {
	case "", "all", "unrated", "1", "2", "3", "4", "5":
	default:
		return bookQuery{}, fmt.Errorf("评分筛选无效")
	}
	switch out.language {
	case "", "all", "zh", "en", "ja", "unset":
	default:
		return bookQuery{}, fmt.Errorf("语言筛选无效")
	}
	if raw := strings.TrimSpace(values.Get("sort")); raw != "" {
		key, direction, ok := strings.Cut(raw, ":")
		if !ok {
			direction = ""
		}
		switch key {
		case "title", "author", "rating", "pageCount", "addedAt", "size":
		default:
			return bookQuery{}, fmt.Errorf("排序字段无效")
		}
		switch direction {
		case "":
			if key == "title" || key == "author" {
				direction = "asc"
			} else {
				direction = "desc"
			}
		case "asc", "desc":
		default:
			return bookQuery{}, fmt.Errorf("排序方向无效")
		}
		out.sortKey = key
		out.sortDir = direction
	}
	return out, nil
}

func (d Deps) listBooksPage(w http.ResponseWriter, r *http.Request) {
	query, err := parseBookQuery(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", err.Error())
		return
	}
	books, err := d.Store.ListBooks(r.Context(), store.BookFilter{})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}

	snapshot := d.Library.Snapshot()
	all := make([]library.Resolved, 0, len(books))
	for _, b := range books {
		all = append(all, library.Resolve(b, snapshot))
	}

	authors, tags, series, languages := facetsFor(all)
	matched := make([]library.Resolved, 0, len(all))
	for _, book := range all {
		if matchesBookFilters(book, query) {
			matched = append(matched, book)
		}
	}
	sortResolvedBooks(matched, query.sortKey, query.sortDir)

	start := (query.page - 1) * query.pageSize
	if start > len(matched) {
		start = len(matched)
	}
	end := start + query.pageSize
	if end > len(matched) {
		end = len(matched)
	}
	pageBooks := make([]bookDTO, 0, end-start)
	for _, book := range matched[start:end] {
		pageBooks = append(pageBooks, toBookDTO(book))
	}

	writeJSON(w, http.StatusOK, bookPageDTO{
		Books:     pageBooks,
		Total:     len(all),
		Filtered:  len(matched),
		Page:      query.page,
		PageSize:  query.pageSize,
		Authors:   authors,
		Tags:      tags,
		Series:    series,
		Languages: languages,
	})
}

func facetsFor(books []library.Resolved) ([]authorDTO, []tagCountDTO, []tagCountDTO, []tagCountDTO) {
	authorCounts := make(map[string]int)
	tagCounts := make(map[string]int)
	seriesCounts := make(map[string]int)
	languageCounts := make(map[string]int)
	for _, book := range books {
		authorCounts[book.Author]++
		languageCounts[book.Language]++
		if book.Series != "" {
			seriesCounts[book.Series]++
		}
		for _, tag := range book.Meta.Tags {
			if tag != "" {
				tagCounts[tag]++
			}
		}
	}
	collator := collate.New(language.SimplifiedChinese, collate.Numeric)
	authors := make([]authorDTO, 0, len(authorCounts))
	for name, count := range authorCounts {
		authors = append(authors, authorDTO{Name: name, Count: count})
	}
	sort.Slice(authors, func(i, j int) bool {
		return collator.CompareString(authors[i].Name, authors[j].Name) < 0
	})
	tags := countsToDTO(tagCounts, collator)
	series := countsToDTO(seriesCounts, collator)
	languages := countsToDTO(languageCounts, collator)
	return authors, tags, series, languages
}

func countsToDTO(counts map[string]int, collator *collate.Collator) []tagCountDTO {
	out := make([]tagCountDTO, 0, len(counts))
	for name, count := range counts {
		out = append(out, tagCountDTO{Name: name, Count: count})
	}
	sort.Slice(out, func(i, j int) bool {
		return collator.CompareString(out[i].Name, out[j].Name) < 0
	})
	return out
}

func matchesBookFilters(book library.Resolved, query bookQuery) bool {
	if query.author != "" && book.Author != query.author {
		return false
	}
	if query.tag != "" && !containsString(book.Meta.Tags, query.tag) {
		return false
	}
	if query.series != "" && book.Series != query.series {
		return false
	}
	if query.language == "unset" {
		if book.Language != "" {
			return false
		}
	} else if query.language != "" && query.language != "all" && book.Language != query.language {
		return false
	}
	if query.incomplete && metadataComplete(book) {
		return false
	}
	switch query.rating {
	case "", "all":
	case "unrated":
		if book.Meta.Rating > 0 {
			return false
		}
	case "1", "2", "3", "4", "5":
		want, _ := strconv.Atoi(query.rating)
		if book.Meta.Rating < want {
			return false
		}
	}
	if query.query != "" {
		haystack := strings.Join(append([]string{
			bookTitle(book), book.Book.Filename, book.Author,
			book.EnglishTitle, book.Series, book.Volume, book.Summary, book.Language,
		}, book.Meta.Tags...), "\n")
		if !strings.Contains(strings.ToLower(haystack), strings.ToLower(query.query)) {
			return false
		}
	}
	return true
}

func metadataComplete(book library.Resolved) bool {
	if book.Author == "" || book.Author == library.UnknownAuthor {
		return false
	}
	if len(book.Meta.Tags) == 0 || book.Meta.Rating == 0 {
		return false
	}
	return true
}

func bookTitle(book library.Resolved) string {
	if title := strings.TrimSpace(book.Title); title != "" {
		return title
	}
	return book.Book.Filename
}

func containsString(values []string, want string) bool {
	for _, value := range values {
		if value == want {
			return true
		}
	}
	return false
}

func sortResolvedBooks(books []library.Resolved, key, direction string) {
	collator := collate.New(language.SimplifiedChinese, collate.Numeric)
	compare := func(left, right library.Resolved) int {
		switch key {
		case "title":
			return collator.CompareString(bookTitle(left), bookTitle(right))
		case "author":
			return collator.CompareString(left.Author, right.Author)
		case "rating":
			return compareInt(left.Meta.Rating, right.Meta.Rating)
		case "pageCount":
			return compareInt(left.Book.PageCount, right.Book.PageCount)
		case "size":
			return compareInt64(left.Book.Size, right.Book.Size)
		case "addedAt":
			return compareTime(left.Book.CreatedAt, right.Book.CreatedAt)
		default:
			return 0
		}
	}
	sort.SliceStable(books, func(i, j int) bool {
		primary := compare(books[i], books[j])
		if direction == "desc" {
			primary = -primary
		}
		return primary < 0
	})
}

func compareInt(left, right int) int {
	switch {
	case left < right:
		return -1
	case left > right:
		return 1
	default:
		return 0
	}
}

func compareInt64(left, right int64) int {
	switch {
	case left < right:
		return -1
	case left > right:
		return 1
	default:
		return 0
	}
}

func compareTime(left, right time.Time) int {
	switch {
	case left.Before(right):
		return -1
	case left.After(right):
		return 1
	default:
		return 0
	}
}

func (d Deps) libraryStats(w http.ResponseWriter, r *http.Request) {
	total, err := d.Store.CountBooks(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"total": total})
}
