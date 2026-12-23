package library

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode"

	"gopkg.in/yaml.v3"

	"paper-pavilion/internal/model"
)

// ErrInvalidYAML is returned when library.yaml cannot be parsed.
var ErrInvalidYAML = errors.New("library.yaml 格式错误")

// ErrMetadataExists is returned when renaming a book would overwrite metadata
// already stored under the destination filename.
var ErrMetadataExists = errors.New("目标书名已有元数据")

// BookMeta is the user-editable metadata for one archive.
type BookMeta struct {
	Title                 string         `yaml:"title,omitempty"`
	EnglishTitle          string         `yaml:"english_title,omitempty"`
	TitleAliases          []string       `yaml:"title_aliases,omitempty"`
	Author                string         `yaml:"author,omitempty"`
	Tags                  []string       `yaml:"tags,omitempty"`
	Rating                int            `yaml:"rating,omitempty"`
	Series                string         `yaml:"series,omitempty"`
	Volume                string         `yaml:"volume,omitempty"`
	Summary               string         `yaml:"summary,omitempty"`
	Language              string         `yaml:"language,omitempty"`
	Uncensored            bool           `yaml:"uncensored,omitempty"`
	ReadingDirection      string         `yaml:"reading_direction,omitempty"`
	Cover                 string         `yaml:"cover,omitempty"`
	Note                  string         `yaml:"note,omitempty"`
	DoublePageCoverSingle *bool          `yaml:"double_page_cover_single,omitempty"`
	Extra                 map[string]any `yaml:",inline"`
}

// AuthorInfo maps aliases to one canonical author name.
type AuthorInfo struct {
	EnglishName  string         `yaml:"english_name,omitempty"`
	JapaneseName string         `yaml:"japanese_name,omitempty"`
	Aliases      []string       `yaml:"aliases,omitempty"`
	Extra        map[string]any `yaml:",inline"`
}

// Defaults holds library-wide defaults stored in YAML.
type Defaults struct {
	ReadingDirection      string         `yaml:"reading_direction,omitempty"`
	DoublePageCoverSingle *bool          `yaml:"double_page_cover_single,omitempty"`
	Extra                 map[string]any `yaml:",inline"`
}

// Data is the in-memory form of library.yaml.
type Data struct {
	Version  int                   `yaml:"version"`
	Defaults Defaults              `yaml:"defaults"`
	Authors  map[string]AuthorInfo `yaml:"authors,omitempty"`
	Books    map[string]BookMeta   `yaml:"books,omitempty"`
	Extra    map[string]any        `yaml:",inline"`
}

// Library owns library.yaml and serializes all reads and writes.
type Library struct {
	path  string
	mu    sync.Mutex
	data  Data
	mtime time.Time
}

// Open loads library.yaml. A missing file yields an empty library in memory
// without creating the file.
func Open(path string) (*Library, error) {
	l := &Library{path: path}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return nil, err
	}
	return l, nil
}

// Snapshot returns a deep copy of current data, reloading first if the file
// changed on disk.
func (l *Library) Snapshot() Data {
	l.mu.Lock()
	defer l.mu.Unlock()
	_ = l.refreshLocked()
	return cloneData(l.data)
}

// Reload forces a reload from disk.
func (l *Library) Reload() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.loadLocked()
}

// UpdateBook mutates one book's metadata and atomically writes the file.
func (l *Library) UpdateBook(filename string, mutate func(*BookMeta)) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return err
	}
	if l.data.Books == nil {
		l.data.Books = make(map[string]BookMeta)
	}
	meta := l.data.Books[filename]
	mutate(&meta)
	l.data.Books[filename] = meta
	return l.writeLocked()
}

// UpdateBooks mutates metadata for several archives and writes the file once.
// Missing entries are created so batch edits work on books that have no
// metadata yet. Duplicate filenames are applied once.
func (l *Library) UpdateBooks(filenames []string, mutate func(*BookMeta)) (int, error) {
	if len(filenames) == 0 {
		return 0, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return 0, err
	}
	if l.data.Books == nil {
		l.data.Books = make(map[string]BookMeta)
	}
	seen := make(map[string]bool, len(filenames))
	updated := 0
	for _, filename := range filenames {
		if filename == "" || seen[filename] {
			continue
		}
		seen[filename] = true
		meta := l.data.Books[filename]
		mutate(&meta)
		l.data.Books[filename] = meta
		updated++
	}
	if updated == 0 {
		return 0, nil
	}
	if err := l.writeLocked(); err != nil {
		return 0, err
	}
	return updated, nil
}

// MutateBooks visits every metadata entry and writes once when something
// changed. The callback reports whether it changed the entry.
func (l *Library) MutateBooks(mutate func(*BookMeta) bool) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return 0, err
	}
	changed := 0
	for filename, meta := range l.data.Books {
		next := meta
		if !mutate(&next) {
			continue
		}
		l.data.Books[filename] = next
		changed++
	}
	if changed == 0 {
		return 0, nil
	}
	if err := l.writeLocked(); err != nil {
		return 0, err
	}
	return changed, nil
}

// MutateBooksFor visits existing metadata entries for the given filenames and
// writes once when something changed. Unknown filenames are ignored.
func (l *Library) MutateBooksFor(filenames []string, mutate func(*BookMeta) bool) (int, error) {
	if len(filenames) == 0 {
		return 0, nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return 0, err
	}
	allowed := make(map[string]bool, len(filenames))
	for _, filename := range filenames {
		allowed[filename] = true
	}
	changed := 0
	for filename, meta := range l.data.Books {
		if !allowed[filename] {
			continue
		}
		next := meta
		if !mutate(&next) {
			continue
		}
		l.data.Books[filename] = next
		changed++
	}
	if changed == 0 {
		return 0, nil
	}
	if err := l.writeLocked(); err != nil {
		return 0, err
	}
	return changed, nil
}

// SetBook replaces one book's metadata and atomically writes the file.
func (l *Library) SetBook(filename string, meta BookMeta) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return err
	}
	if l.data.Books == nil {
		l.data.Books = make(map[string]BookMeta)
	}
	l.data.Books[filename] = meta
	return l.writeLocked()
}

// UpdateAuthor replaces one author's metadata and atomically writes the file.
// Aliases are trimmed, de-duplicated and never contain the canonical name.
// Removing every field deletes the author entry so default resolution applies.
// capitalizeEnglishName uppercases the first letter of each word in a Latin
// name, e.g. "rocket monkey" -> "Rocket Monkey", preserving existing capitals.
func capitalizeEnglishName(name string) string {
	runes := []rune(name)
	capNext := true
	for i, r := range runes {
		if !unicode.IsLetter(r) && !unicode.IsDigit(r) {
			capNext = true
			continue
		}
		if capNext && r >= 'a' && r <= 'z' {
			runes[i] = r - ('a' - 'A')
		}
		capNext = false
	}
	return string(runes)
}

func (l *Library) UpdateAuthor(name string, info AuthorInfo) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("作者名称不能为空")
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return err
	}
	canonical := l.data.CanonicalAuthor(name)
	if l.data.Authors == nil {
		l.data.Authors = make(map[string]AuthorInfo)
	}
	previous := l.data.Authors[canonical]
	info.EnglishName = capitalizeEnglishName(strings.TrimSpace(info.EnglishName))
	info.JapaneseName = strings.TrimSpace(info.JapaneseName)
	seen := make(map[string]bool, len(info.Aliases))
	aliases := make([]string, 0, len(info.Aliases))
	for _, alias := range info.Aliases {
		alias = strings.TrimSpace(alias)
		if alias == "" || alias == canonical || seen[alias] {
			continue
		}
		seen[alias] = true
		aliases = append(aliases, alias)
	}
	info.Aliases = aliases
	info.Extra = previous.Extra
	if info.EnglishName == "" && info.JapaneseName == "" && len(info.Aliases) == 0 {
		delete(l.data.Authors, canonical)
	} else {
		l.data.Authors[canonical] = info
	}
	return l.writeLocked()
}

// RemoveBook deletes one book's metadata entry.
func (l *Library) RemoveBook(filename string) (BookMeta, bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return BookMeta{}, false, err
	}
	meta, ok := l.data.Books[filename]
	if !ok {
		return BookMeta{}, false, nil
	}
	delete(l.data.Books, filename)
	if err := l.writeLocked(); err != nil {
		return BookMeta{}, false, err
	}
	return meta, true, nil
}

// RenameBook moves one book's metadata to a new filename key without changing
// the metadata itself.
func (l *Library) RenameBook(oldName, newName string) error {
	if oldName == newName {
		return nil
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return err
	}
	meta, ok := l.data.Books[oldName]
	if !ok {
		return nil
	}
	if _, exists := l.data.Books[newName]; exists {
		return ErrMetadataExists
	}
	delete(l.data.Books, oldName)
	l.data.Books[newName] = meta
	return l.writeLocked()
}

// UpdateDefaults mutates the library-wide defaults and atomically writes the file.
func (l *Library) UpdateDefaults(mutate func(*Defaults)) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if err := l.loadLocked(); err != nil {
		return err
	}
	mutate(&l.data.Defaults)
	return l.writeLocked()
}

// SetDefaultDirection sets the library-wide reading direction.
func (l *Library) SetDefaultDirection(dir string) error {
	if !validDirection(dir) {
		return fmt.Errorf("阅读方向必须是 rtl 或 ltr")
	}
	return l.UpdateDefaults(func(d *Defaults) {
		d.ReadingDirection = dir
	})
}

func validDirection(dir string) bool { return dir == "rtl" || dir == "ltr" }

const currentVersion = 2

func newData() Data {
	return Data{Version: currentVersion, Defaults: Defaults{ReadingDirection: "ltr"}}
}

func normalizeData(d *Data) {
	// Version 1 libraries used right-to-left as the built-in default. Treat
	// that value as legacy unless a book overrides it, so upgrading changes
	// the default direction without touching explicit per-book settings.
	if d.Version < currentVersion && d.Defaults.ReadingDirection == "rtl" {
		d.Defaults.ReadingDirection = "ltr"
	}
	if d.Version < currentVersion {
		d.Version = currentVersion
	}
	if !validDirection(d.Defaults.ReadingDirection) {
		d.Defaults.ReadingDirection = "ltr"
	}
}

func (l *Library) loadLocked() error {
	st, err := os.Stat(l.path)
	if errors.Is(err, os.ErrNotExist) {
		l.data = newData()
		l.mtime = time.Time{}
		return nil
	}
	if err != nil {
		return fmt.Errorf("stat library.yaml: %w", err)
	}
	raw, err := os.ReadFile(l.path)
	if err != nil {
		return fmt.Errorf("read library.yaml: %w", err)
	}
	var d Data
	if err := yaml.Unmarshal(raw, &d); err != nil {
		return fmt.Errorf("%w: %v", ErrInvalidYAML, err)
	}
	normalizeData(&d)
	l.data = d
	l.mtime = st.ModTime()
	return nil
}

func (l *Library) refreshLocked() error {
	st, err := os.Stat(l.path)
	if errors.Is(err, os.ErrNotExist) {
		if !l.mtime.IsZero() {
			l.data = newData()
			l.mtime = time.Time{}
		}
		return nil
	}
	if err != nil {
		return err
	}
	if st.ModTime().Equal(l.mtime) {
		return nil
	}
	return l.loadLocked()
}

func (l *Library) writeLocked() error {
	// If the write fails, the in-memory copy no longer matches disk. Clearing
	// mtime forces the next Snapshot to reload and discard the failed edit.
	committedOK := false
	defer func() {
		if !committedOK {
			l.mtime = time.Time{}
		}
	}()
	raw, err := yaml.Marshal(l.data)
	if err != nil {
		return fmt.Errorf("marshal library.yaml: %w", err)
	}
	dir := filepath.Dir(l.path)
	tmp, err := os.CreateTemp(dir, ".library-*.yaml")
	if err != nil {
		return fmt.Errorf("create temp library.yaml: %w", err)
	}
	tmpName := tmp.Name()
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmpName)
		}
	}()

	if _, err := tmp.Write(raw); err != nil {
		return fmt.Errorf("write temp library.yaml: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		return fmt.Errorf("chmod temp library.yaml: %w", err)
	}
	if err := tmp.Sync(); err != nil {
		return fmt.Errorf("sync temp library.yaml: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close temp library.yaml: %w", err)
	}
	if err := os.Rename(tmpName, l.path); err != nil {
		return fmt.Errorf("replace library.yaml: %w", err)
	}
	committed = true

	if d, err := os.Open(dir); err == nil {
		_ = d.Sync()
		_ = d.Close()
	}
	if st, err := os.Stat(l.path); err == nil {
		l.mtime = st.ModTime()
	} else {
		l.mtime = time.Now()
	}
	committedOK = true
	return nil
}

// Resolved is one book's effective metadata after merging YAML over parsing.
type Resolved struct {
	Book                  model.Book
	Meta                  BookMeta
	Title                 string
	EnglishTitle          string
	Author                string
	Series                string
	Volume                string
	Summary               string
	Language              string
	Uncensored            bool
	Direction             string
	DoublePageCoverSingle bool
}

// Resolve merges a book's parsed fields with library metadata.
func Resolve(b model.Book, d Data) Resolved {
	meta := d.Books[b.Filename]

	title := meta.Title
	if title == "" {
		title = b.ParsedTitle
	}
	if title == "" {
		title = strings.TrimSuffix(b.Filename, filepath.Ext(b.Filename))
	}

	author := meta.Author
	if author == "" {
		author = b.ParsedAuthor
	}
	author = d.CanonicalAuthor(author)

	dir := meta.ReadingDirection
	if !validDirection(dir) {
		dir = d.Defaults.ReadingDirection
	}
	if !validDirection(dir) {
		dir = "ltr"
	}

	doubleCoverSingle := true
	if d.Defaults.DoublePageCoverSingle != nil {
		doubleCoverSingle = *d.Defaults.DoublePageCoverSingle
	}
	if meta.DoublePageCoverSingle != nil {
		doubleCoverSingle = *meta.DoublePageCoverSingle
	}

	return Resolved{
		Book:                  b,
		Meta:                  meta,
		Title:                 title,
		EnglishTitle:          meta.EnglishTitle,
		Author:                author,
		Series:                strings.TrimSpace(meta.Series),
		Volume:                strings.TrimSpace(meta.Volume),
		Summary:               strings.TrimSpace(meta.Summary),
		Language:              strings.TrimSpace(meta.Language),
		Uncensored:            meta.Uncensored || HasUncensoredMark(title),
		Direction:             dir,
		DoublePageCoverSingle: doubleCoverSingle,
	}
}

// HasUncensoredMark reports whether a title carries the uncensored marker.
// Both simplified and traditional spellings are accepted.
func HasUncensoredMark(title string) bool {
	return strings.Contains(title, "无修正") || strings.Contains(title, "無修正")
}

// CanonicalAuthor maps an alias to its canonical author name.
func (d Data) CanonicalAuthor(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return UnknownAuthor
	}
	if _, ok := d.Authors[name]; ok {
		return name
	}

	keys := make([]string, 0, len(d.Authors))
	for k := range d.Authors {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	for _, canonical := range keys {
		for _, alias := range d.Authors[canonical].Aliases {
			if strings.TrimSpace(alias) == name {
				return canonical
			}
		}
	}
	return name
}

func cloneData(d Data) Data {
	out := Data{
		Version:  d.Version,
		Defaults: cloneDefaults(d.Defaults),
	}
	if d.Authors != nil {
		out.Authors = make(map[string]AuthorInfo, len(d.Authors))
		for k, v := range d.Authors {
			clone := AuthorInfo{
				EnglishName:  v.EnglishName,
				JapaneseName: v.JapaneseName,
				Aliases:      append([]string(nil), v.Aliases...),
			}
			clone.Extra = cloneAnyMap(v.Extra)
			out.Authors[k] = clone
		}
	}
	if d.Books != nil {
		out.Books = make(map[string]BookMeta, len(d.Books))
		for k, v := range d.Books {
			out.Books[k] = cloneBookMeta(v)
		}
	}
	out.Extra = cloneAnyMap(d.Extra)
	return out
}

func cloneDefaults(d Defaults) Defaults {
	out := Defaults{ReadingDirection: d.ReadingDirection, Extra: cloneAnyMap(d.Extra)}
	if d.DoublePageCoverSingle != nil {
		v := *d.DoublePageCoverSingle
		out.DoublePageCoverSingle = &v
	}
	return out
}

func cloneBookMeta(m BookMeta) BookMeta {
	out := BookMeta{
		Title:            m.Title,
		EnglishTitle:     m.EnglishTitle,
		TitleAliases:     append([]string(nil), m.TitleAliases...),
		Author:           m.Author,
		Tags:             append([]string(nil), m.Tags...),
		Rating:           m.Rating,
		Series:           m.Series,
		Volume:           m.Volume,
		Summary:          m.Summary,
		Language:         m.Language,
		Uncensored:       m.Uncensored,
		ReadingDirection: m.ReadingDirection,
		Cover:            m.Cover,
		Note:             m.Note,
		Extra:            cloneAnyMap(m.Extra),
	}
	if m.DoublePageCoverSingle != nil {
		v := *m.DoublePageCoverSingle
		out.DoublePageCoverSingle = &v
	}
	return out
}

func cloneAnyMap(m map[string]any) map[string]any {
	if m == nil {
		return nil
	}
	out := make(map[string]any, len(m))
	for k, v := range m {
		out[k] = cloneAny(v)
	}
	return out
}

func cloneAny(v any) any {
	switch x := v.(type) {
	case map[string]any:
		return cloneAnyMap(x)
	case []any:
		out := make([]any, len(x))
		for i, item := range x {
			out[i] = cloneAny(item)
		}
		return out
	default:
		return v
	}
}
