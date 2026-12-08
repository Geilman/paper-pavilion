package httpapi

import (
	"io/fs"
	"net/http"
	"path"
	"strings"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/booklock"
	"paper-pavilion/internal/config"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/scanner"
	"paper-pavilion/internal/store"
	"paper-pavilion/internal/thumbs"
	"paper-pavilion/internal/webui"
)

// Deps holds the collaborators the HTTP layer needs.
type Deps struct {
	Config  config.Config
	Store   *store.Store
	Library *library.Library
	Scanner *scanner.Scanner
	Thumbs  *thumbs.Cache
	Locks   *booklock.Keyed
}

// New builds the HTTP handler for the service.
func New(d Deps) http.Handler {
	if d.Locks == nil {
		d.Locks = booklock.New()
	}
	r := chi.NewRouter()

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	r.Route("/api", func(api chi.Router) {
		api.Get("/books", d.listBooks)
		api.Get("/books/{id}", d.getBook)
		api.Patch("/books/{id}/metadata", d.updateBookMetadata)
		api.Post("/books/{id}/rename", d.renameBook)
		api.Delete("/books/{id}", d.trashBook)
		api.Get("/books/{id}/pages", d.listPages)
		api.Patch("/books/{id}/pages/{index}", d.renamePage)
		api.Delete("/books/{id}/pages/{index}", d.deletePage)
		api.Get("/books/{id}/pages/{index}/image", d.pageImage)
		api.Get("/books/{id}/cover", d.coverImage)
		api.Get("/books/{id}/download", d.downloadBook)
		api.Get("/books/{id}/progress", d.getProgress)
		api.Put("/books/{id}/progress", d.putProgress)
		api.Post("/books/{id}/history", d.addHistory)
		api.Get("/books/{id}/bookmarks", d.listBookmarks)
		api.Post("/books/{id}/bookmarks", d.addBookmark)
		api.Delete("/books/{id}/bookmarks/{bookmarkId}", d.deleteBookmark)
		api.Put("/books/{id}/direction", d.setDirection)
		api.Get("/authors", d.listAuthors)
		api.Get("/history", d.listHistory)
		api.Get("/continue", d.listContinue)
		api.Get("/trash", d.listTrash)
		api.Post("/trash/{id}/restore", d.restoreTrash)
		api.Delete("/trash/{id}", d.deleteTrash)
		api.Post("/scan", d.startScan)
		api.Get("/scan/status", d.scanStatus)
		api.NotFound(func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusNotFound, "not_found", "接口不存在")
		})
	})

	r.NotFound(serveSPA)
	return r
}

// serveSPA serves embedded static assets and falls back to index.html for
// client-side routes.
func serveSPA(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	assets := http.FileServer(http.FS(webui.FS()))
	name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
	if name != "" && name != "." {
		if _, err := fs.Stat(webui.FS(), name); err == nil {
			switch {
			case strings.HasPrefix(name, "assets/"):
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			case strings.HasPrefix(name, "fonts/"):
				w.Header().Set("Cache-Control", "public, max-age=604800")
			}
			assets.ServeHTTP(w, r)
			return
		}
	}
	// A missing asset (anything with a file extension) is a real 404, not a
	// client-side route. Serving index.html here would hide broken assets.
	if path.Ext(name) != "" {
		http.NotFound(w, r)
		return
	}
	index, err := fs.ReadFile(webui.FS(), "index.html")
	if err != nil {
		http.Error(w, "web UI unavailable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write(index)
}
