package scanner

import (
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/model"
	"paper-pavilion/internal/store"
)

// Result summarizes one scan.
type Result struct {
	Added   int `json:"added"`
	Updated int `json:"updated"`
	Missing int `json:"missing"`
	Errors  int `json:"errors"`
}

// Status is the observable state of the scanner.
type Status struct {
	State      string `json:"state"`
	Total      int    `json:"total"`
	Done       int    `json:"done"`
	Error      string `json:"error,omitempty"`
	StartedAt  int64  `json:"startedAt,omitempty"`
	FinishedAt int64  `json:"finishedAt,omitempty"`
}

// Scanner walks the library directory and keeps the store in sync.
type Scanner struct {
	st     *store.Store
	libDir string

	mu      sync.Mutex
	status  Status
	running atomic.Bool
}

// New creates a scanner for libDir.
func New(st *store.Store, libDir string) *Scanner {
	return &Scanner{st: st, libDir: libDir, status: Status{State: "idle"}}
}

// Status returns a snapshot of the scanner state.
func (s *Scanner) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// Start launches a scan in the background. It returns false when a scan is
// already running.
func (s *Scanner) Start(ctx context.Context) bool {
	if !s.running.CompareAndSwap(false, true) {
		return false
	}
	s.setStatus(Status{State: "running", StartedAt: time.Now().Unix()})
	go func() {
		defer s.running.Store(false)
		// The request context is canceled once the HTTP handler returns, so
		// detach cancellation while keeping request values.
		_, _ = s.scan(context.WithoutCancel(ctx))
	}()
	return true
}

// Scan runs a scan synchronously and updates status.
func (s *Scanner) Scan(ctx context.Context) (Result, error) {
	return s.scan(ctx)
}

func (s *Scanner) scan(ctx context.Context) (Result, error) {
	s.setStatus(Status{State: "running", StartedAt: time.Now().Unix()})
	res := Result{}

	entries, err := os.ReadDir(s.libDir)
	if err != nil {
		s.finishWithError(err)
		return res, err
	}

	candidates := make([]string, 0, len(entries))
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() || strings.HasPrefix(name, ".") {
			continue
		}
		switch strings.ToLower(filepath.Ext(name)) {
		case ".zip", ".cbz":
			candidates = append(candidates, name)
		}
	}
	s.updateStatus(func(st *Status) { st.Total = len(candidates) })

	before, err := s.st.ListBooks(ctx, store.BookFilter{IncludeMissing: true})
	if err != nil {
		log.Printf("扫描前读取书目失败: %v", err)
		before = nil
	}

	seen := make([]string, 0, len(candidates))
	for _, name := range candidates {
		s.updateStatus(func(st *Status) { st.Done++ })
		fullPath := filepath.Join(s.libDir, name)

		info, err := os.Stat(fullPath)
		if err != nil {
			res.Errors++
			log.Printf("扫描 %s 失败: %v", name, err)
			continue
		}
		size := info.Size()
		mtime := info.ModTime().Unix()
		// The file exists, so any existing row must stay out of the missing
		// set even if reading the archive fails below.
		seen = append(seen, name)

		existing, err := s.st.GetBookByFilename(ctx, name)
		switch {
		case err == nil && existing.DeletedAt == nil && existing.Size == size && existing.Mtime == mtime &&
			existing.ParseVersion == library.ParseVersion && !existing.Missing:
			continue
		case err != nil && !errors.Is(err, store.ErrNotFound):
			res.Errors++
			log.Printf("查询 %s 失败: %v", name, err)
			continue
		}

		pages, err := archive.ListPages(fullPath)
		if err != nil {
			res.Errors++
			log.Printf("读取压缩包 %s 失败: %v", name, err)
			continue
		}

		parsed := library.ParseFilename(name)
		book := model.Book{
			Filename:     name,
			Size:         size,
			Mtime:        mtime,
			PageCount:    len(pages),
			ParsedTitle:  parsed.Title,
			ParsedAuthor: parsed.Author,
			ParseVersion: library.ParseVersion,
		}
		if len(pages) > 0 {
			book.CoverEntry = pages[0].Name
		}

		_, created, err := s.st.UpsertBook(ctx, book)
		if err != nil {
			res.Errors++
			log.Printf("写入书目 %s 失败: %v", name, err)
			continue
		}
		if created {
			res.Added++
		} else {
			res.Updated++
		}
	}

	if err := s.st.MarkMissingExcept(ctx, seen); err != nil {
		s.finishWithError(err)
		return res, err
	}

	seenSet := make(map[string]struct{}, len(seen))
	for _, name := range seen {
		seenSet[name] = struct{}{}
	}
	for _, b := range before {
		if !b.Missing {
			if _, ok := seenSet[b.Filename]; !ok {
				res.Missing++
			}
		}
	}

	s.setStatus(Status{
		State:      "done",
		Total:      len(candidates),
		Done:       len(candidates),
		StartedAt:  s.Status().StartedAt,
		FinishedAt: time.Now().Unix(),
	})
	return res, nil
}

func (s *Scanner) setStatus(st Status) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status = st
}

func (s *Scanner) updateStatus(fn func(*Status)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	fn(&s.status)
}

func (s *Scanner) finishWithError(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status.State = "error"
	s.status.Error = err.Error()
	s.status.FinishedAt = time.Now().Unix()
}
