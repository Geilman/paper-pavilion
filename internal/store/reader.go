package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"

	"paper-pavilion/internal/model"
)

const historyDedupeWindow = 30 * time.Minute

func normalizeLimit(limit int) int {
	if limit <= 0 {
		return 20
	}
	if limit > 100 {
		return 100
	}
	return limit
}

// GetProgress returns a book's saved reading position.
func (s *Store) GetProgress(ctx context.Context, bookID int64) (model.Progress, error) {
	var (
		p         model.Progress
		updatedAt int64
		finished  int
	)
	err := s.db.QueryRowContext(ctx, `
		SELECT book_id, page, page_name, finished, updated_at
		FROM progress WHERE book_id = ?`, bookID).
		Scan(&p.BookID, &p.Page, &p.PageName, &finished, &updatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Progress{}, ErrNotFound
	}
	if err != nil {
		return model.Progress{}, fmt.Errorf("get progress %d: %w", bookID, err)
	}
	p.Finished = finished != 0
	p.UpdatedAt = time.Unix(updatedAt, 0)
	return p, nil
}

// SetProgress inserts or replaces a book's saved reading position.
func (s *Store) SetProgress(ctx context.Context, p model.Progress) error {
	if p.BookID <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	if p.Page < 0 {
		return fmt.Errorf("page must not be negative")
	}
	now := time.Now().Unix()
	if p.UpdatedAt.IsZero() {
		p.UpdatedAt = time.Unix(now, 0)
	}
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO progress (book_id, page, page_name, finished, updated_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(book_id) DO UPDATE SET
			page = excluded.page,
			page_name = excluded.page_name,
			finished = excluded.finished,
			updated_at = excluded.updated_at`,
		p.BookID, p.Page, p.PageName, boolInt(p.Finished), p.UpdatedAt.Unix())
	if err != nil {
		return fmt.Errorf("set progress %d: %w", p.BookID, err)
	}
	return nil
}

// AddHistory records an open or page turn. Repeated entries for the same book
// inside 30 minutes are collapsed into the latest row.
func (s *Store) AddHistory(ctx context.Context, bookID int64, page int, at time.Time) error {
	if bookID <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	if page < 0 {
		return fmt.Errorf("page must not be negative")
	}
	if at.IsZero() {
		at = time.Now()
	}

	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin history: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	var (
		id       int64
		openedAt int64
	)
	err = tx.QueryRowContext(ctx, `
		SELECT id, opened_at FROM history
		WHERE book_id = ? ORDER BY opened_at DESC, id DESC LIMIT 1`, bookID).
		Scan(&id, &openedAt)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO history (book_id, page, opened_at) VALUES (?, ?, ?)`,
			bookID, page, at.Unix()); err != nil {
			return fmt.Errorf("insert history: %w", err)
		}
	case err != nil:
		return fmt.Errorf("lookup history: %w", err)
	case at.Sub(time.Unix(openedAt, 0)) <= historyDedupeWindow:
		if _, err := tx.ExecContext(ctx,
			`UPDATE history SET page = ?, opened_at = ? WHERE id = ?`,
			page, at.Unix(), id); err != nil {
			return fmt.Errorf("update history: %w", err)
		}
	default:
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO history (book_id, page, opened_at) VALUES (?, ?, ?)`,
			bookID, page, at.Unix()); err != nil {
			return fmt.Errorf("insert history: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit history: %w", err)
	}
	return nil
}

// ListHistory returns the most recent history rows, newest first.
func (s *Store) ListHistory(ctx context.Context, limit int) ([]model.HistoryEntry, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, book_id, page, opened_at FROM history
		ORDER BY opened_at DESC, id DESC LIMIT ?`, normalizeLimit(limit))
	if err != nil {
		return nil, fmt.Errorf("list history: %w", err)
	}
	defer rows.Close()

	out := make([]model.HistoryEntry, 0)
	for rows.Next() {
		var (
			h        model.HistoryEntry
			openedAt int64
		)
		if err := rows.Scan(&h.ID, &h.BookID, &h.Page, &openedAt); err != nil {
			return nil, fmt.Errorf("scan history: %w", err)
		}
		h.OpenedAt = time.Unix(openedAt, 0)
		out = append(out, h)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list history: %w", err)
	}
	return out, nil
}

// ContinueReading returns unfinished books with their saved progress, newest
// progress first. Missing and deleted books are omitted.
func (s *Store) ContinueReading(ctx context.Context, limit int) ([]model.ContinueItem, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT book_id, page, page_name, finished, updated_at FROM progress
		WHERE finished = 0 ORDER BY updated_at DESC LIMIT ?`, normalizeLimit(limit))
	if err != nil {
		return nil, fmt.Errorf("list continue: %w", err)
	}
	var progress []model.Progress
	for rows.Next() {
		var (
			p         model.Progress
			finished  int
			updatedAt int64
		)
		if err := rows.Scan(&p.BookID, &p.Page, &p.PageName, &finished, &updatedAt); err != nil {
			_ = rows.Close()
			return nil, fmt.Errorf("scan continue: %w", err)
		}
		p.Finished = finished != 0
		p.UpdatedAt = time.Unix(updatedAt, 0)
		progress = append(progress, p)
	}
	if err := rows.Err(); err != nil {
		_ = rows.Close()
		return nil, fmt.Errorf("list continue: %w", err)
	}
	_ = rows.Close()

	out := make([]model.ContinueItem, 0, len(progress))
	for _, p := range progress {
		b, err := s.GetBook(ctx, p.BookID)
		if errors.Is(err, ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if b.Missing || b.DeletedAt != nil {
			continue
		}
		out = append(out, model.ContinueItem{Book: b, Progress: p})
	}
	return out, nil
}

// AddBookmark creates a bookmark or updates the note at an existing page.
func (s *Store) AddBookmark(ctx context.Context, bm model.Bookmark) (model.Bookmark, error) {
	if bm.BookID <= 0 {
		return model.Bookmark{}, fmt.Errorf("book id must be positive")
	}
	if bm.Page < 0 {
		return model.Bookmark{}, fmt.Errorf("page must not be negative")
	}
	now := time.Now().Unix()
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO bookmarks (book_id, page, page_name, note, created_at)
		VALUES (?, ?, ?, ?, ?)
		ON CONFLICT(book_id, page) DO UPDATE SET
			page_name = excluded.page_name,
			note = excluded.note`,
		bm.BookID, bm.Page, bm.PageName, bm.Note, now); err != nil {
		return model.Bookmark{}, fmt.Errorf("add bookmark: %w", err)
	}

	var (
		got       model.Bookmark
		createdAt int64
	)
	if err := s.db.QueryRowContext(ctx, `
		SELECT id, book_id, page, page_name, note, created_at FROM bookmarks
		WHERE book_id = ? AND page = ?`, bm.BookID, bm.Page).
		Scan(&got.ID, &got.BookID, &got.Page, &got.PageName, &got.Note, &createdAt); err != nil {
		return model.Bookmark{}, fmt.Errorf("read bookmark: %w", err)
	}
	got.CreatedAt = time.Unix(createdAt, 0)
	return got, nil
}

// ListBookmarks returns a book's bookmarks ordered by page.
func (s *Store) ListBookmarks(ctx context.Context, bookID int64) ([]model.Bookmark, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT id, book_id, page, page_name, note, created_at FROM bookmarks
		WHERE book_id = ? ORDER BY page ASC, id ASC`, bookID)
	if err != nil {
		return nil, fmt.Errorf("list bookmarks: %w", err)
	}
	defer rows.Close()

	out := make([]model.Bookmark, 0)
	for rows.Next() {
		var (
			bm        model.Bookmark
			createdAt int64
		)
		if err := rows.Scan(&bm.ID, &bm.BookID, &bm.Page, &bm.PageName, &bm.Note, &createdAt); err != nil {
			return nil, fmt.Errorf("scan bookmark: %w", err)
		}
		bm.CreatedAt = time.Unix(createdAt, 0)
		out = append(out, bm)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list bookmarks: %w", err)
	}
	return out, nil
}

// DeleteBookmark removes one bookmark owned by a book.
func (s *Store) DeleteBookmark(ctx context.Context, bookID, bookmarkID int64) error {
	res, err := s.db.ExecContext(ctx,
		`DELETE FROM bookmarks WHERE id = ? AND book_id = ?`, bookmarkID, bookID)
	if err != nil {
		return fmt.Errorf("delete bookmark: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("delete bookmark: %w", err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func boolInt(v bool) int {
	if v {
		return 1
	}
	return 0
}
