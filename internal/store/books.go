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

const bookColumns = `id, filename, size, mtime, page_count, cover_entry,
	parsed_title, parsed_author, parse_version, missing, deleted_at, created_at, updated_at`

// BookFilter controls which books ListBooks returns.
type BookFilter struct {
	IncludeDeleted bool
	IncludeMissing bool
}

type scanner interface {
	Scan(dest ...any) error
}

func scanBook(row scanner) (model.Book, error) {
	var (
		b         model.Book
		missing   int
		deletedAt sql.NullInt64
		createdAt int64
		updatedAt int64
	)
	err := row.Scan(
		&b.ID, &b.Filename, &b.Size, &b.Mtime, &b.PageCount, &b.CoverEntry,
		&b.ParsedTitle, &b.ParsedAuthor, &b.ParseVersion, &missing, &deletedAt,
		&createdAt, &updatedAt,
	)
	if err != nil {
		return model.Book{}, err
	}
	b.Missing = missing != 0
	if deletedAt.Valid {
		t := time.Unix(deletedAt.Int64, 0)
		b.DeletedAt = &t
	}
	b.CreatedAt = time.Unix(createdAt, 0)
	b.UpdatedAt = time.Unix(updatedAt, 0)
	return b, nil
}

// UpsertBook inserts a book by filename or updates its file-derived fields.
// The returned bool reports whether a new row was created.
func (s *Store) UpsertBook(ctx context.Context, b model.Book) (model.Book, bool, error) {
	now := time.Now().Unix()

	var (
		existingID int64
		deletedAt  sql.NullInt64
	)
	err := s.db.QueryRowContext(ctx, `SELECT id, deleted_at FROM books WHERE filename = ?`, b.Filename).Scan(&existingID, &deletedAt)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		res, err := s.db.ExecContext(ctx, `
			INSERT INTO books (filename, size, mtime, page_count, cover_entry,
				parsed_title, parsed_author, parse_version, missing, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
			b.Filename, b.Size, b.Mtime, b.PageCount, b.CoverEntry,
			b.ParsedTitle, b.ParsedAuthor, b.ParseVersion, now, now)
		if err != nil {
			return model.Book{}, false, fmt.Errorf("insert book %q: %w", b.Filename, err)
		}
		id, err := res.LastInsertId()
		if err != nil {
			return model.Book{}, false, fmt.Errorf("insert book id: %w", err)
		}
		b.ID = id
		b.Missing = false
		b.DeletedAt = nil
		b.CreatedAt = time.Unix(now, 0)
		b.UpdatedAt = time.Unix(now, 0)
		return b, true, nil

	case err != nil:
		return model.Book{}, false, fmt.Errorf("lookup book %q: %w", b.Filename, err)

	default:
		if deletedAt.Valid {
			return model.Book{}, false, fmt.Errorf("%w: 文件名在回收站中", ErrConflict)
		}
		_, err := s.db.ExecContext(ctx, `
			UPDATE books SET size = ?, mtime = ?, page_count = ?, cover_entry = ?,
				parsed_title = ?, parsed_author = ?, parse_version = ?, missing = 0,
				updated_at = ?
			WHERE id = ?`,
			b.Size, b.Mtime, b.PageCount, b.CoverEntry,
			b.ParsedTitle, b.ParsedAuthor, b.ParseVersion, now, existingID)
		if err != nil {
			return model.Book{}, false, fmt.Errorf("update book %q: %w", b.Filename, err)
		}
		got, err := s.GetBook(ctx, existingID)
		if err != nil {
			return model.Book{}, false, err
		}
		return got, false, nil
	}
}

// GetBook returns one book by id.
func (s *Store) GetBook(ctx context.Context, id int64) (model.Book, error) {
	row := s.db.QueryRowContext(ctx, `SELECT `+bookColumns+` FROM books WHERE id = ?`, id)
	b, err := scanBook(row)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Book{}, ErrNotFound
	}
	if err != nil {
		return model.Book{}, fmt.Errorf("get book %d: %w", id, err)
	}
	return b, nil
}

// GetBookByFilename returns one book by its archive filename.
func (s *Store) GetBookByFilename(ctx context.Context, filename string) (model.Book, error) {
	row := s.db.QueryRowContext(ctx, `SELECT `+bookColumns+` FROM books WHERE filename = ?`, filename)
	b, err := scanBook(row)
	if errors.Is(err, sql.ErrNoRows) {
		return model.Book{}, ErrNotFound
	}
	if err != nil {
		return model.Book{}, fmt.Errorf("get book %q: %w", filename, err)
	}
	return b, nil
}

// ListBooks returns books filtered by the given options.
func (s *Store) ListBooks(ctx context.Context, f BookFilter) ([]model.Book, error) {
	var where []string
	if !f.IncludeDeleted {
		where = append(where, "deleted_at IS NULL")
	}
	if !f.IncludeMissing {
		where = append(where, "missing = 0")
	}
	query := `SELECT ` + bookColumns + ` FROM books`
	if len(where) > 0 {
		query += ` WHERE ` + strings.Join(where, " AND ")
	}
	query += ` ORDER BY created_at DESC, id ASC`

	rows, err := s.db.QueryContext(ctx, query)
	if err != nil {
		return nil, fmt.Errorf("list books: %w", err)
	}
	defer rows.Close()

	books := make([]model.Book, 0)
	for rows.Next() {
		b, err := scanBook(rows)
		if err != nil {
			return nil, fmt.Errorf("scan book: %w", err)
		}
		books = append(books, b)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("list books: %w", err)
	}
	return books, nil
}

// CountBooks returns the number of visible books (not deleted, not missing).
func (s *Store) CountBooks(ctx context.Context) (int, error) {
	var total int
	err := s.db.QueryRowContext(ctx,
		`SELECT COUNT(*) FROM books WHERE deleted_at IS NULL AND missing = 0`).Scan(&total)
	if err != nil {
		return 0, fmt.Errorf("count books: %w", err)
	}
	return total, nil
}

// MarkMissingExcept flags every non-deleted book not present in keep as missing,
// and clears the flag on kept books.
func (s *Store) MarkMissingExcept(ctx context.Context, keep []string) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("begin mark missing: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	now := time.Now().Unix()
	if len(keep) == 0 {
		if _, err := tx.ExecContext(ctx,
			`UPDATE books SET missing = 1, updated_at = ? WHERE deleted_at IS NULL AND missing = 0`, now); err != nil {
			return fmt.Errorf("mark all missing: %w", err)
		}
	} else {
		placeholders := strings.TrimSuffix(strings.Repeat("?,", len(keep)), ",")
		args := make([]any, 0, len(keep)+1)
		args = append(args, now)
		for _, name := range keep {
			args = append(args, name)
		}

		if _, err := tx.ExecContext(ctx,
			`UPDATE books SET missing = 1, updated_at = ?
			 WHERE deleted_at IS NULL AND missing = 0 AND filename NOT IN (`+placeholders+`)`,
			args...); err != nil {
			return fmt.Errorf("mark missing: %w", err)
		}

		clearArgs := make([]any, 0, len(keep)+1)
		clearArgs = append(clearArgs, now)
		for _, name := range keep {
			clearArgs = append(clearArgs, name)
		}
		if _, err := tx.ExecContext(ctx,
			`UPDATE books SET missing = 0, updated_at = ?
			 WHERE deleted_at IS NULL AND missing = 1 AND filename IN (`+placeholders+`)`,
			clearArgs...); err != nil {
			return fmt.Errorf("clear missing: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("commit mark missing: %w", err)
	}
	return nil
}
