package archive

import (
	"archive/zip"
	"io"
	"os"
	"sort"
	"sync"
	"time"

	"paper-pavilion/internal/model"
)

// Cache keeps a small LRU of open ZIP readers. Opening a ZIP for every page
// request scans the central directory and opens the file again; for a reader
// that requests consecutive pages, keeping four archives open removes most of
// that work.
type Cache struct {
	mu      sync.Mutex
	max     int
	entries map[string]*cachedArchive
}

type cachedArchive struct {
	zr      *zip.ReadCloser
	mtime   int64
	size    int64
	refs    int
	lastUse time.Time
	stale   bool

	files    map[string]*zip.File
	pageOnce sync.Once
	pages    []model.Page
	pageErr  error
}

func (a *cachedArchive) pageList() ([]model.Page, error) {
	a.pageOnce.Do(func() {
		a.pages, a.pageErr = listPages(a.zr.File)
	})
	if a.pageErr != nil {
		return nil, a.pageErr
	}
	return append([]model.Page(nil), a.pages...), nil
}

// NewCache returns a cache holding at most max open archives.
func NewCache(max int) *Cache {
	if max < 1 {
		max = 1
	}
	return &Cache{max: max, entries: make(map[string]*cachedArchive)}
}

// ListPages returns the image entries of an archive, using the cached reader
// when possible.
func (c *Cache) ListPages(path string) ([]model.Page, error) {
	a, err := c.acquire(path)
	if err != nil {
		return nil, err
	}
	defer c.release(a)
	return a.pageList()
}

// OpenEntry opens one entry by raw ZIP name. The returned reader keeps the
// cached archive referenced until Close.
func (c *Cache) OpenEntry(path, rawName string) (io.ReadCloser, error) {
	a, err := c.acquire(path)
	if err != nil {
		return nil, err
	}
	f, ok := a.files[rawName]
	if !ok {
		c.release(a)
		return nil, ErrPageNotFound
	}
	if f.Flags&0x1 != 0 {
		c.release(a)
		return nil, ErrEncrypted
	}
	rc, err := f.Open()
	if err != nil {
		c.release(a)
		return nil, err
	}
	return &cachedEntry{ReadCloser: rc, cache: c, archive: a}, nil
}

// Invalidate closes and forgets the cached archive for path. An archive still
// in use is marked stale and closed when its last reader is released.
func (c *Cache) Invalidate(path string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if a, ok := c.entries[path]; ok {
		a.stale = true
		delete(c.entries, path)
		if a.refs == 0 {
			_ = a.zr.Close()
		}
	}
}

// Close releases every cached archive that is not currently in use.
func (c *Cache) Close() {
	c.mu.Lock()
	defer c.mu.Unlock()
	for path, a := range c.entries {
		a.stale = true
		delete(c.entries, path)
		if a.refs == 0 {
			_ = a.zr.Close()
		}
	}
}

func (c *Cache) acquire(path string) (*cachedArchive, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	mtime := info.ModTime().UnixNano()
	size := info.Size()

	c.mu.Lock()
	if a, ok := c.entries[path]; ok && a.mtime == mtime && a.size == size && !a.stale {
		a.refs++
		a.lastUse = time.Now()
		c.mu.Unlock()
		return a, nil
	}
	c.mu.Unlock()

	zr, err := zip.OpenReader(path)
	if err != nil {
		return nil, err
	}
	files := make(map[string]*zip.File, len(zr.File))
	for _, f := range zr.File {
		if !f.FileInfo().IsDir() {
			if _, exists := files[f.Name]; !exists {
				files[f.Name] = f
			}
		}
	}
	a := &cachedArchive{zr: zr, mtime: mtime, size: size, refs: 1, lastUse: time.Now(), files: files}

	c.mu.Lock()
	defer c.mu.Unlock()
	if old, ok := c.entries[path]; ok {
		old.stale = true
		delete(c.entries, path)
		if old.refs == 0 {
			_ = old.zr.Close()
		}
	}
	c.entries[path] = a
	c.evictLocked()
	return a, nil
}

func (c *Cache) release(a *cachedArchive) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if a.refs > 0 {
		a.refs--
	}
	if a.refs == 0 && a.stale {
		_ = a.zr.Close()
	}
}

func (c *Cache) evictLocked() {
	if len(c.entries) <= c.max {
		return
	}
	type candidate struct {
		path    string
		lastUse time.Time
	}
	candidates := make([]candidate, 0, len(c.entries))
	for path, a := range c.entries {
		if a.refs == 0 && !a.stale {
			candidates = append(candidates, candidate{path: path, lastUse: a.lastUse})
		}
	}
	sort.Slice(candidates, func(i, j int) bool { return candidates[i].lastUse.Before(candidates[j].lastUse) })
	for _, item := range candidates {
		if len(c.entries) <= c.max {
			return
		}
		a := c.entries[item.path]
		a.stale = true
		delete(c.entries, item.path)
		_ = a.zr.Close()
	}
}

type cachedEntry struct {
	io.ReadCloser
	cache   *Cache
	archive *cachedArchive
}

func (e *cachedEntry) Close() error {
	err := e.ReadCloser.Close()
	if e.archive != nil {
		e.cache.release(e.archive)
		e.archive = nil
	}
	return err
}

// listPages is the shared, reader-based implementation used by both the
// uncached helper and the cache.
func listPages(files []*zip.File) ([]model.Page, error) {
	pages := make([]model.Page, 0)
	for _, f := range files {
		if f.FileInfo().IsDir() {
			continue
		}
		if f.Flags&0x1 != 0 {
			return nil, ErrEncrypted
		}
		if !IsImageEntry(f.Name) || isJunkEntry(f.Name) {
			continue
		}
		pages = append(pages, model.Page{Name: DecodeEntryName(f), RawName: f.Name, Size: f.UncompressedSize64})
	}
	sort.SliceStable(pages, func(i, j int) bool {
		return NaturalLess(pages[i].Name, pages[j].Name)
	})
	for i := range pages {
		pages[i].Index = i
	}
	return pages, nil
}
