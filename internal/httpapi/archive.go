package httpapi

import (
	"io"

	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/model"
)

// listPagesFromArchive and openArchiveEntry route reading through the shared
// LRU cache when one is configured, and fall back to one-shot readers in tests
// or callers that build Deps by hand.
func (d Deps) listPagesFromArchive(path string) ([]model.Page, error) {
	if d.Archive == nil {
		return archive.ListPages(path)
	}
	return d.Archive.ListPages(path)
}

func (d Deps) openArchiveEntry(path, rawName string) (io.ReadCloser, error) {
	if d.Archive == nil {
		return archive.OpenEntry(path, rawName)
	}
	return d.Archive.OpenEntry(path, rawName)
}

func (d Deps) invalidateArchive(path string) {
	if d.Archive != nil {
		d.Archive.Invalidate(path)
	}
}
