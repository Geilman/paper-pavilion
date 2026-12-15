package store

import (
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite"
)

//go:embed schema.sql
var schemaSQL string

// ErrNotFound is returned when a requested row does not exist.
var ErrNotFound = errors.New("记录不存在")

// ErrConflict is returned when an operation would violate a uniqueness
// constraint, such as renaming a book to an existing filename.
var ErrConflict = errors.New("记录冲突")

// Store owns the SQLite database.
type Store struct {
	db *sql.DB
}

// Open opens (and initializes if needed) the database under dataDir.
func Open(dataDir string) (*Store, error) {
	if err := os.MkdirAll(dataDir, 0o755); err != nil {
		return nil, fmt.Errorf("create data dir: %w", err)
	}
	path := filepath.Join(dataDir, "paper-pavilion.db")
	dsn := "file:" + filepath.ToSlash(path) +
		"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(1)"

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("open sqlite: %w", err)
	}
	db.SetMaxOpenConns(4)
	db.SetMaxIdleConns(4)

	if err := db.Ping(); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("ping sqlite: %w", err)
	}
	for _, stmt := range strings.Split(schemaSQL, ";") {
		stmt = strings.TrimSpace(stmt)
		if stmt == "" {
			continue
		}
		if _, err := db.Exec(stmt); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("apply schema: %w", err)
		}
	}
	if err := migrate(db); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("migrate schema: %w", err)
	}
	if _, err := db.Exec(`DELETE FROM settings WHERE key = 'ai.settings'`); err != nil {
		_ = db.Close()
		return nil, fmt.Errorf("clean legacy settings: %w", err)
	}
	return &Store{db: db}, nil
}

// migrate adds columns introduced after the first release. SQLite cannot add
// several columns in one statement, and CREATE TABLE IF NOT EXISTS leaves old
// tables untouched, so each column is checked and added separately.
func migrate(db *sql.DB) error {
	columns := []struct {
		table  string
		column string
		ddl    string
	}{
		{"progress", "page_name", `ALTER TABLE progress ADD COLUMN page_name TEXT NOT NULL DEFAULT ''`},
		{"progress", "finished", `ALTER TABLE progress ADD COLUMN finished INTEGER NOT NULL DEFAULT 0`},
		{"bookmarks", "page_name", `ALTER TABLE bookmarks ADD COLUMN page_name TEXT NOT NULL DEFAULT ''`},
	}
	for _, c := range columns {
		ok, err := hasColumn(db, c.table, c.column)
		if err != nil {
			return err
		}
		if ok {
			continue
		}
		if _, err := db.Exec(c.ddl); err != nil {
			return fmt.Errorf("add %s.%s: %w", c.table, c.column, err)
		}
	}
	return nil
}

func hasColumn(db *sql.DB, table, column string) (bool, error) {
	rows, err := db.Query(`PRAGMA table_info(` + table + `)`)
	if err != nil {
		return false, fmt.Errorf("table info %s: %w", table, err)
	}
	defer rows.Close()
	for rows.Next() {
		var (
			cid     int
			name    string
			typ     string
			notnull int
			dflt    sql.NullString
			pk      int
		)
		if err := rows.Scan(&cid, &name, &typ, &notnull, &dflt, &pk); err != nil {
			return false, fmt.Errorf("scan table info %s: %w", table, err)
		}
		if name == column {
			return true, nil
		}
	}
	return false, rows.Err()
}

// Close closes the database.
func (s *Store) Close() error { return s.db.Close() }
