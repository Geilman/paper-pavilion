package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestOpenMigratesReaderColumns(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "paper-pavilion.db")
	legacy, err := sql.Open("sqlite", "file:"+filepath.ToSlash(path))
	if err != nil {
		t.Fatalf("open legacy db: %v", err)
	}
	for _, stmt := range []string{
		`CREATE TABLE progress (
			book_id INTEGER PRIMARY KEY,
			page INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		)`,
		`CREATE TABLE bookmarks (
			id INTEGER PRIMARY KEY AUTOINCREMENT,
			book_id INTEGER NOT NULL,
			page INTEGER NOT NULL,
			note TEXT NOT NULL DEFAULT '',
			created_at INTEGER NOT NULL
		)`,
	} {
		if _, err := legacy.Exec(stmt); err != nil {
			t.Fatalf("create legacy table: %v", err)
		}
	}
	if err := legacy.Close(); err != nil {
		t.Fatalf("close legacy db: %v", err)
	}

	st, err := Open(dir)
	if err != nil {
		t.Fatalf("open migrated db: %v", err)
	}
	defer st.Close()

	columns := []struct{ table, column string }{
		{"progress", "page_name"},
		{"progress", "finished"},
		{"bookmarks", "page_name"},
	}
	for _, c := range columns {
		ok, err := hasColumn(st.db, c.table, c.column)
		if err != nil {
			t.Fatalf("check %s.%s: %v", c.table, c.column, err)
		}
		if !ok {
			t.Errorf("%s.%s was not added", c.table, c.column)
		}
	}
}
