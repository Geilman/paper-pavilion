package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"paper-pavilion/internal/model"
)

// UpdateFileInfo refreshes the file-derived fields after an in-place archive
// rewrite. Metadata and reading state are left untouched.
func (s *Store) UpdateFileInfo(ctx context.Context, id, size, mtime int64, pageCount int, coverEntry string) error {
	if id <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE books SET size = ?, mtime = ?, page_count = ?, cover_entry = ?,
			missing = 0, updated_at = ?
		WHERE id = ?`,
		size, mtime, pageCount, coverEntry, time.Now().Unix(), id)
	if err != nil {
		return fmt.Errorf("update file info %d: %w", id, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("update file info %d: %w", id, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// RenameBook changes a book's archive filename while keeping its id and
// reading state.
func (s *Store) RenameBook(ctx context.Context, id int64, filename string) error {
	if id <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	if filename == "" {
		return fmt.Errorf("filename must not be empty")
	}
	var existingID int64
	err := s.db.QueryRowContext(ctx,
		`SELECT id FROM books WHERE filename = ?`, filename).Scan(&existingID)
	switch {
	case err == nil && existingID != id:
		return ErrConflict
	case err != nil && !errors.Is(err, sql.ErrNoRows):
		return fmt.Errorf("check filename %q: %w", filename, err)
	}

	res, err := s.db.ExecContext(ctx,
		`UPDATE books SET filename = ?, updated_at = ? WHERE id = ?`,
		filename, time.Now().Unix(), id)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrConflict
		}
		return fmt.Errorf("rename book %d: %w", id, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("rename book %d: %w", id, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// TrashBook soft-deletes a book and records where its file was moved.
func (s *Store) TrashBook(ctx context.Context, id int64, trashedName string, at time.Time) error {
	if id <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	if trashedName == "" {
		return fmt.Errorf("trashed name must not be empty")
	}
	if at.IsZero() {
		at = time.Now()
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin trash: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now().Unix()
	res, err := tx.ExecContext(ctx, `
		UPDATE books SET deleted_at = ?, updated_at = ?
		WHERE id = ? AND deleted_at IS NULL`, at.Unix(), now, id)
	if err != nil {
		return fmt.Errorf("mark book trashed %d: %w", id, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("mark book trashed %d: %w", id, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, `
		INSERT INTO trash (book_id, trashed_name, deleted_at)
		VALUES (?, ?, ?)
		ON CONFLICT(book_id) DO UPDATE SET
			trashed_name = excluded.trashed_name,
			deleted_at = excluded.deleted_at`,
		id, trashedName, at.Unix()); err != nil {
		return fmt.Errorf("record trash %d: %w", id, err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit trash: %w", err)
	}
	return nil
}

// GetTrash returns one soft-deleted book.
func (s *Store) GetTrash(ctx context.Context, id int64) (model.TrashItem, error) {
	var (
		item      model.TrashItem
		deletedAt int64
	)
	err := s.db.QueryRowContext(ctx,
		`SELECT trashed_name, deleted_at FROM trash WHERE book_id = ?`, id).
		Scan(&item.TrashedName, &deletedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return model.TrashItem{}, ErrNotFound
	}
	if err != nil {
		return model.TrashItem{}, fmt.Errorf("get trash %d: %w", id, err)
	}
	book, err := s.GetBook(ctx, id)
	if errors.Is(err, ErrNotFound) {
		return model.TrashItem{}, ErrNotFound
	}
	if err != nil {
		return model.TrashItem{}, err
	}
	if book.DeletedAt == nil {
		return model.TrashItem{}, ErrNotFound
	}
	item.Book = book
	item.DeletedAt = time.Unix(deletedAt, 0)
	return item, nil
}

// ListTrash returns soft-deleted books, newest first.
func (s *Store) ListTrash(ctx context.Context) ([]model.TrashItem, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT book_id, trashed_name, deleted_at FROM trash
		ORDER BY deleted_at DESC, book_id DESC`)
	if err != nil {
		return nil, fmt.Errorf("list trash: %w", err)
	}
	defer rows.Close()

	items := make([]model.TrashItem, 0)
	for rows.Next() {
		var (
			item      model.TrashItem
			bookID    int64
			deletedAt int64
		)
		if err := rows.Scan(&bookID, &item.TrashedName, &deletedAt); err != nil {
			return nil, fmt.Errorf("scan trash: %w", err)
		}
		book, err := s.GetBook(ctx, bookID)
		if errors.Is(err, ErrNotFound) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if book.DeletedAt == nil {
			continue
		}
		item.Book = book
		item.DeletedAt = time.Unix(deletedAt, 0)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list trash: %w", err)
	}
	return items, nil
}

// RestoreBook clears a book's soft-delete marker and removes its trash record.
// The caller is responsible for moving the file back into the library.
func (s *Store) RestoreBook(ctx context.Context, id int64) error {
	if id <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin restore: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	res, err := tx.ExecContext(ctx, `
		UPDATE books SET deleted_at = NULL, missing = 0, updated_at = ?
		WHERE id = ? AND deleted_at IS NOT NULL`, time.Now().Unix(), id)
	if err != nil {
		return fmt.Errorf("restore book %d: %w", id, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("restore book %d: %w", id, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM trash WHERE book_id = ?`, id); err != nil {
		return fmt.Errorf("remove trash %d: %w", id, err)
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit restore: %w", err)
	}
	return nil
}

// DeleteBookPermanently removes a book and cascades its reading state.
func (s *Store) DeleteBookPermanently(ctx context.Context, id int64) error {
	res, err := s.db.ExecContext(ctx, `DELETE FROM books WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("delete book %d: %w", id, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("delete book %d: %w", id, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

// BookmarkMove describes a bookmark's new page after a page rewrite.
type BookmarkMove struct {
	ID       int64
	Page     int
	PageName string
}

// RemapBookmarks applies a page rewrite to all bookmarks in one transaction.
// Bookmarks are parked on negative pages first so moves that swap positions do
// not trip the unique(book_id, page) constraint.
func (s *Store) RemapBookmarks(ctx context.Context, bookID int64, moves []BookmarkMove, deleteIDs []int64) error {
	if bookID <= 0 {
		return fmt.Errorf("book id must be positive")
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin bookmark remap: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	for _, m := range moves {
		if m.Page < 0 {
			return fmt.Errorf("page must not be negative")
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE bookmarks SET page = ? WHERE id = ? AND book_id = ?`,
			-m.ID, m.ID, bookID); err != nil {
			return fmt.Errorf("park bookmark %d: %w", m.ID, err)
		}
	}
	for _, m := range moves {
		if _, err := tx.ExecContext(ctx,
			`UPDATE bookmarks SET page = ?, page_name = ? WHERE id = ? AND book_id = ?`,
			m.Page, m.PageName, m.ID, bookID); err != nil {
			return fmt.Errorf("move bookmark %d: %w", m.ID, err)
		}
	}
	for _, id := range deleteIDs {
		if _, err := tx.ExecContext(ctx,
			`DELETE FROM bookmarks WHERE id = ? AND book_id = ?`, id, bookID); err != nil {
			return fmt.Errorf("delete bookmark %d: %w", id, err)
		}
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit bookmark remap: %w", err)
	}
	return nil
}

// UpdateBookmarkPage moves a bookmark after pages were renamed or deleted.
func (s *Store) UpdateBookmarkPage(ctx context.Context, bookID, bookmarkID int64, page int, pageName string) error {
	if page < 0 {
		return fmt.Errorf("page must not be negative")
	}
	res, err := s.db.ExecContext(ctx, `
		UPDATE bookmarks SET page = ?, page_name = ?
		WHERE id = ? AND book_id = ?`, page, pageName, bookmarkID, bookID)
	if err != nil {
		if isUniqueViolation(err) {
			return ErrConflict
		}
		return fmt.Errorf("move bookmark %d: %w", bookmarkID, err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return fmt.Errorf("move bookmark %d: %w", bookmarkID, err)
	}
	if n == 0 {
		return ErrNotFound
	}
	return nil
}

func isUniqueViolation(err error) bool {
	return strings.Contains(strings.ToLower(err.Error()), "unique constraint")
}
