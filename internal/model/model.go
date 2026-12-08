package model

import "time"

// Book is a comic archive tracked by the library.
type Book struct {
	ID           int64      `json:"id"`
	Filename     string     `json:"filename"`
	Size         int64      `json:"size"`
	Mtime        int64      `json:"mtime"`
	PageCount    int        `json:"page_count"`
	CoverEntry   string     `json:"cover_entry,omitempty"`
	ParsedTitle  string     `json:"parsed_title"`
	ParsedAuthor string     `json:"parsed_author"`
	ParseVersion int        `json:"parse_version"`
	Missing      bool       `json:"missing"`
	DeletedAt    *time.Time `json:"deleted_at,omitempty"`
	CreatedAt    time.Time  `json:"created_at"`
	UpdatedAt    time.Time  `json:"updated_at"`
}

// Page is one image entry inside a book archive. Index is the zero-based
// position after natural sorting.
type Page struct {
	Index int    `json:"index"`
	Name  string `json:"name"`
	Size  uint64 `json:"size"`
}
