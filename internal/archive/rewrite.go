package archive

import (
	"archive/zip"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode"
)

// RewriteOptions describes entry renames, deletions, and additions for one
// archive.
type RewriteOptions struct {
	// Renames maps a raw ZIP entry name to its new raw name.
	Renames map[string]string
	// Deletes contains raw ZIP entry names to omit.
	Deletes map[string]bool
	// Adds contains new raw ZIP entry names and their bytes. Added entries are
	// written after the existing entries.
	Adds map[string][]byte
}

type rewriteEntry struct {
	file *zip.File
	name string
}

// Rewrite atomically replaces path with a copy of itself, renaming and deleting
// the requested entries. The temporary ZIP is written beside the source and
// renamed into place only after it is complete and synced. On any error the
// original archive is left untouched.
func Rewrite(path string, opts RewriteOptions) error {
	for name := range opts.Renames {
		if opts.Deletes[name] {
			return fmt.Errorf("entry %q is both renamed and deleted", name)
		}
	}
	for name, target := range opts.Renames {
		if strings.TrimSpace(target) == "" {
			return fmt.Errorf("rename target for %q is empty", name)
		}
		if err := validateEntryName(target); err != nil {
			return fmt.Errorf("rename target %q: %w", target, err)
		}
	}
	for name := range opts.Adds {
		if err := validateEntryName(name); err != nil {
			return fmt.Errorf("added entry %q: %w", name, err)
		}
	}

	info, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("stat archive: %w", err)
	}
	r, err := zip.OpenReader(path)
	if err != nil {
		return fmt.Errorf("open archive: %w", err)
	}
	closed := false
	defer func() {
		if !closed {
			_ = r.Close()
		}
	}()

	seen := make(map[string]bool)
	plan := make([]rewriteEntry, 0, len(r.File))
	finalNames := make(map[string]string, len(r.File))
	changed := false
	for _, f := range r.File {
		seen[f.Name] = true
		if f.Flags&0x1 != 0 {
			return ErrEncrypted
		}
		if opts.Deletes[f.Name] {
			changed = true
			continue
		}
		name := f.Name
		if target, ok := opts.Renames[f.Name]; ok {
			name = target
			changed = true
		}
		key := strings.ToLower(name)
		if previous, ok := finalNames[key]; ok {
			return fmt.Errorf("entry %q collides with %q", name, previous)
		}
		finalNames[key] = name
		plan = append(plan, rewriteEntry{file: f, name: name})
	}
	for name := range opts.Deletes {
		if !seen[name] {
			return fmt.Errorf("delete target %q not found", name)
		}
	}
	for name := range opts.Renames {
		if !seen[name] {
			return fmt.Errorf("rename target %q not found", name)
		}
	}
	addNames := make([]string, 0, len(opts.Adds))
	for name := range opts.Adds {
		key := strings.ToLower(name)
		if previous, ok := finalNames[key]; ok {
			return fmt.Errorf("entry %q collides with %q", name, previous)
		}
		finalNames[key] = name
		addNames = append(addNames, name)
	}
	if len(addNames) > 0 {
		changed = true
	}
	if !changed {
		return nil
	}

	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, ".pp-rewrite-*.zip")
	if err != nil {
		return fmt.Errorf("create temporary archive: %w", err)
	}
	tmpName := tmp.Name()
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmpName)
		}
	}()

	zw := zip.NewWriter(tmp)
	if err := zw.SetComment(r.Comment); err != nil {
		return fmt.Errorf("copy archive comment: %w", err)
	}
	for _, entry := range plan {
		header := entry.file.FileHeader
		header.Name = entry.name
		if entry.name != entry.file.Name {
			header.NonUTF8 = false
			header.Flags &^= 0x800
		}
		w, err := zw.CreateHeader(&header)
		if err != nil {
			return fmt.Errorf("create entry %q: %w", entry.name, err)
		}
		if entry.file.FileInfo().IsDir() {
			continue
		}
		rc, err := entry.file.Open()
		if err != nil {
			return fmt.Errorf("open entry %q: %w", entry.file.Name, err)
		}
		_, copyErr := io.Copy(w, rc)
		closeErr := rc.Close()
		if copyErr != nil {
			return fmt.Errorf("copy entry %q: %w", entry.file.Name, copyErr)
		}
		if closeErr != nil {
			return fmt.Errorf("close entry %q: %w", entry.file.Name, closeErr)
		}
	}
	sort.Strings(addNames)
	for _, name := range addNames {
		header := &zip.FileHeader{Name: name, Method: zip.Deflate}
		header.SetModTime(time.Now())
		w, err := zw.CreateHeader(header)
		if err != nil {
			return fmt.Errorf("create added entry %q: %w", name, err)
		}
		if _, err := w.Write(opts.Adds[name]); err != nil {
			return fmt.Errorf("write added entry %q: %w", name, err)
		}
	}
	if err := zw.Close(); err != nil {
		return fmt.Errorf("close archive writer: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		return fmt.Errorf("sync temporary archive: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temporary archive: %w", err)
	}
	if err := os.Chmod(tmpName, info.Mode().Perm()); err != nil {
		return fmt.Errorf("chmod temporary archive: %w", err)
	}
	if err := r.Close(); err != nil {
		return fmt.Errorf("close source archive: %w", err)
	}
	closed = true
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("replace archive: %w", err)
	}
	committed = true
	if err := syncDir(dir); err != nil {
		return fmt.Errorf("sync archive directory: %w", err)
	}
	return nil
}

// CleanupTemps removes rewrite temporaries left behind by an interrupted
// process. Only files created by Rewrite in dir are touched.
func CleanupTemps(dir string) (int, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return 0, err
	}
	removed := 0
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || !strings.HasPrefix(name, ".pp-rewrite-") || !strings.HasSuffix(name, ".zip") {
			continue
		}
		if err := os.Remove(filepath.Join(dir, name)); err != nil && !os.IsNotExist(err) {
			return removed, err
		}
		removed++
	}
	return removed, nil
}

func validateEntryName(name string) error {
	if strings.HasPrefix(name, "/") || strings.Contains(name, "\\") {
		return fmt.Errorf("must be a relative ZIP path")
	}
	if path.Clean(name) != name {
		return fmt.Errorf("contains an invalid path")
	}
	for _, r := range name {
		if unicode.IsControl(r) {
			return fmt.Errorf("contains a control character")
		}
	}
	return nil
}

func syncDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}
