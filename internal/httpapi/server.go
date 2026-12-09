package httpapi

import (
	"html"
	"io/fs"
	"net/http"
	"path"
	"strings"

	"github.com/go-chi/chi/v5"

	"paper-pavilion/internal/ai"
	"paper-pavilion/internal/archive"
	"paper-pavilion/internal/auth"
	"paper-pavilion/internal/booklock"
	"paper-pavilion/internal/config"
	"paper-pavilion/internal/library"
	"paper-pavilion/internal/metasearch"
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
	Archive *archive.Cache
	Auth    *auth.Manager
	AI      *ai.Manager
	Search  *metasearch.Searcher

	loginLimiter *loginLimiter
}

// New builds the HTTP handler for the service.
func New(d Deps) http.Handler {
	if d.Locks == nil {
		d.Locks = booklock.New()
	}
	if d.Archive == nil {
		d.Archive = archive.NewCache(4)
	}
	if d.Auth == nil && d.Store != nil {
		d.Auth = auth.New(d.Store, d.Config.AuthPassword, d.Config.AuthDisabled)
	}
	if d.AI == nil && d.Store != nil {
		d.AI = ai.New(aiSettingsAdapter{store: d.Store})
	}
	if d.Search == nil {
		d.Search = metasearch.New(nil)
	}
	if d.loginLimiter == nil {
		d.loginLimiter = newLoginLimiter()
	}
	r := chi.NewRouter()

	r.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	r.Route("/api", func(api chi.Router) {
		api.Use(d.checkOrigin)
		api.Get("/auth/status", d.authStatus)
		api.Post("/auth/login", d.login)
		api.Post("/auth/setup", d.setup)
		api.Post("/auth/logout", d.logout)

		api.Group(func(api chi.Router) {
			api.Use(d.requireAuth)
			api.Post("/auth/password", d.changePassword)

			api.Get("/books", d.listBooks)
			api.Post("/books/batch", d.batchBooks)
			api.Get("/stats", d.libraryStats)
			api.Get("/tags", d.listTags)
			api.Post("/tags/rename", d.renameTag)
			api.Post("/tags/delete", d.deleteTag)
			api.Get("/books/{id}", d.getBook)
			api.Patch("/books/{id}/metadata", d.updateBookMetadata)
			api.Post("/books/{id}/rename", d.renameBook)
			api.Delete("/books/{id}", d.trashBook)
			api.Get("/books/{id}/pages", d.listPages)
			api.Patch("/books/{id}/pages/{index}", d.renamePage)
			api.Delete("/books/{id}/pages/{index}", d.deletePage)
			api.Get("/books/{id}/pages/{index}/image", d.pageImage)
			api.Get("/books/{id}/cover", d.coverImage)
			api.Post("/books/{id}/cover", d.uploadCover)
			api.Get("/books/{id}/download", d.downloadBook)
			api.Get("/books/{id}/progress", d.getProgress)
			api.Put("/books/{id}/progress", d.putProgress)
			api.Post("/books/{id}/history", d.addHistory)
			api.Get("/books/{id}/bookmarks", d.listBookmarks)
			api.Post("/books/{id}/bookmarks", d.addBookmark)
			api.Delete("/books/{id}/bookmarks/{bookmarkId}", d.deleteBookmark)
			api.Put("/books/{id}/direction", d.setDirection)
			api.Get("/authors", d.listAuthors)
			api.Get("/authors/{name}", d.getAuthor)
			api.Get("/history", d.listHistory)
			api.Get("/continue", d.listContinue)
			api.Get("/trash", d.listTrash)
			api.Post("/trash/{id}/restore", d.restoreTrash)
			api.Delete("/trash/{id}", d.deleteTrash)
			api.Get("/ai/settings", d.aiSettings)
			api.Put("/ai/settings", d.saveAiSettings)
			api.Post("/ai/test", d.testAi)
			api.Post("/books/{id}/ai/suggest", d.aiSuggest)
			api.Post("/scan", d.startScan)
			api.Get("/scan/status", d.scanStatus)
		})
		api.NotFound(func(w http.ResponseWriter, _ *http.Request) {
			writeError(w, http.StatusNotFound, "not_found", "接口不存在")
		})
	})

	r.NotFound(d.serveSPA)
	return withBasePath(r, d.Config.BasePath)
}

// withBasePath mounts the whole application under BASE_PATH while keeping
// /healthz reachable at the root for container health checks.
func withBasePath(next http.Handler, base string) http.Handler {
	if base == "" {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/healthz":
			next.ServeHTTP(w, r)
		case r.URL.Path == base:
			target := base + "/"
			if r.URL.RawQuery != "" {
				target += "?" + r.URL.RawQuery
			}
			http.Redirect(w, r, target, http.StatusMovedPermanently)
		case strings.HasPrefix(r.URL.Path, base+"/"):
			clone := r.Clone(r.Context())
			clone.URL.Path = strings.TrimPrefix(r.URL.Path, base)
			clone.URL.RawPath = strings.TrimPrefix(r.URL.RawPath, base)
			next.ServeHTTP(w, clone)
		default:
			http.NotFound(w, r)
		}
	})
}

// serveSPA serves embedded static assets and falls back to index.html for
// client-side routes.
func (d Deps) serveSPA(w http.ResponseWriter, r *http.Request) {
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
	base := "/"
	if d.Config.BasePath != "" {
		base = d.Config.BasePath + "/"
	}
	body := strings.Replace(string(index), `<base href="/" />`,
		`<base href="`+html.EscapeString(base)+`">`, 1)
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = w.Write([]byte(body))
}
