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
	Index   int    `json:"index"`
	Name    string `json:"name"`
	RawName string `json:"-"`
	Size    uint64 `json:"size"`
}

// Progress is one book's saved reading position.
type Progress struct {
	BookID    int64     `json:"book_id"`
	Page      int       `json:"page"`
	PageName  string    `json:"page_name"`
	Finished  bool      `json:"finished"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Bookmark marks one page in a book.
type Bookmark struct {
	ID        int64     `json:"id"`
	BookID    int64     `json:"book_id"`
	Page      int       `json:"page"`
	PageName  string    `json:"page_name"`
	Note      string    `json:"note"`
	CreatedAt time.Time `json:"created_at"`
}

// HistoryEntry is one recorded open or page turn.
type HistoryEntry struct {
	ID       int64     `json:"id"`
	BookID   int64     `json:"book_id"`
	Page     int       `json:"page"`
	OpenedAt time.Time `json:"opened_at"`
}

// ContinueItem pairs an unfinished book with its saved progress.
type ContinueItem struct {
	Book     Book     `json:"book"`
	Progress Progress `json:"progress"`
}

// TrashItem is a soft-deleted book and the name of its file in the trash.
type TrashItem struct {
	Book        Book      `json:"book"`
	TrashedName string    `json:"trashed_name"`
	DeletedAt   time.Time `json:"deleted_at"`
}
