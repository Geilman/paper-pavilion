package httpapi

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func authDeps(t *testing.T) Deps {
	t.Helper()
	d := newTestDeps(t, "")
	d.Config.AuthDisabled = false
	return d
}

func postJSON(h http.Handler, path, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, path, bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func cookieFrom(rec *httptest.ResponseRecorder) *http.Cookie {
	for _, c := range rec.Result().Cookies() {
		if c.Name == sessionCookie {
			return c
		}
	}
	return nil
}

func TestAuthLoginAndProtectedAPI(t *testing.T) {
	h := New(authDeps(t))

	rec := doRequest(t, h, http.MethodGet, "/api/auth/status")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"username":"root"`) || !strings.Contains(rec.Body.String(), `"authenticated":false`) {
		t.Fatalf("initial status: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doRequest(t, h, http.MethodGet, "/api/books"); rec.Code != http.StatusUnauthorized {
		t.Fatalf("books before login: %d", rec.Code)
	}
	if rec := postJSON(h, "/api/auth/setup", `{"username":"root","password":"another one"}`); rec.Code != http.StatusNotFound {
		t.Fatalf("setup route should be gone: %d %s", rec.Code, rec.Body.String())
	}
	for _, body := range []string{
		`{"username":"root","password":"wrong"}`,
		`{"username":"admin","password":"123456"}`,
	} {
		rec = postJSON(h, "/api/auth/login", body)
		if rec.Code != http.StatusUnauthorized || !strings.Contains(rec.Body.String(), "用户名或密码错误") {
			t.Fatalf("bad login %s: %d %s", body, rec.Code, rec.Body.String())
		}
	}
	rec = postJSON(h, "/api/auth/login", `{"username":"root","password":"123456"}`)
	if rec.Code != http.StatusOK {
		t.Fatalf("default login: %d %s", rec.Code, rec.Body.String())
	}
	cookie := cookieFrom(rec)
	if cookie == nil || !cookie.HttpOnly || cookie.SameSite != http.SameSiteLaxMode {
		t.Fatalf("login cookie = %+v", cookie)
	}
	req := httptest.NewRequest(http.MethodGet, "/api/books", nil)
	req.AddCookie(cookie)
	authed := httptest.NewRecorder()
	h.ServeHTTP(authed, req)
	if authed.Code != http.StatusOK {
		t.Fatalf("books with cookie: %d %s", authed.Code, authed.Body.String())
	}
	req = httptest.NewRequest(http.MethodGet, "/api/auth/status", nil)
	req.AddCookie(cookie)
	status := httptest.NewRecorder()
	h.ServeHTTP(status, req)
	if !strings.Contains(status.Body.String(), `"authenticated":true`) || !strings.Contains(status.Body.String(), `"username":"root"`) {
		t.Fatalf("authed status: %s", status.Body.String())
	}
}

func TestAuthLogoutClearsSession(t *testing.T) {
	h := New(authDeps(t))
	login := postJSON(h, "/api/auth/login", `{"username":"root","password":"123456"}`)
	cookie := cookieFrom(login)
	if cookie == nil {
		t.Fatal("no login cookie")
	}
	req := httptest.NewRequest(http.MethodPost, "/api/auth/logout", nil)
	req.AddCookie(cookie)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("logout: %d", rec.Code)
	}
	cleared := cookieFrom(rec)
	if cleared == nil || cleared.MaxAge >= 0 {
		t.Fatalf("clear cookie = %+v", cleared)
	}
}

func TestAuthLoginRateLimit(t *testing.T) {
	h := New(authDeps(t))
	for i := 0; i < loginLimit; i++ {
		if rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"wrong"}`); rec.Code != http.StatusUnauthorized {
			t.Fatalf("attempt %d: %d", i, rec.Code)
		}
	}
	rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"123456"}`)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("rate limit: %d %s", rec.Code, rec.Body.String())
	}
}

func TestCheckOriginRejectsCrossSiteWrites(t *testing.T) {
	h := New(authDeps(t))
	req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"root","password":"x"}`))
	req.Header.Set("Origin", "https://evil.example")
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "bad_origin") {
		t.Fatalf("bad origin: %d %s", rec.Code, rec.Body.String())
	}
	// Same-origin writes still reach the handler.
	req = httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"root","password":"x"}`))
	req.Header.Set("Origin", "http://example.com")
	req.Host = "example.com"
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code == http.StatusForbidden {
		t.Fatalf("same origin rejected: %s", rec.Body.String())
	}
}

func TestBasePathMountsAPIAndSPA(t *testing.T) {
	d := newTestDeps(t, "")
	d.Config.BasePath = "/comics"
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/comics/api/auth/status")
	if rec.Code != http.StatusOK {
		t.Fatalf("base api: %d %s", rec.Code, rec.Body.String())
	}
	if rec := doRequest(t, h, http.MethodGet, "/api/auth/status"); rec.Code != http.StatusNotFound {
		t.Fatalf("api outside base: %d", rec.Code)
	}
	if rec := doRequest(t, h, http.MethodGet, "/healthz"); rec.Code != http.StatusOK {
		t.Fatalf("root health: %d", rec.Code)
	}
	rec = doRequest(t, h, http.MethodGet, "/comics/settings")
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `<base href="/comics/">`) {
		t.Fatalf("spa base: %d %s", rec.Code, rec.Body.String())
	}
	redirect := doRequest(t, h, http.MethodGet, "/comics")
	if redirect.Code != http.StatusMovedPermanently || redirect.Header().Get("Location") != "/comics/" {
		t.Fatalf("base redirect: %d %q", redirect.Code, redirect.Header().Get("Location"))
	}
}

func TestCookiePathUsesBasePath(t *testing.T) {
	d := authDeps(t)
	d.Config.BasePath = "/comics"
	h := New(d)
	rec := postJSON(h, "/comics/api/auth/login", `{"username":"root","password":"123456"}`)
	cookie := cookieFrom(rec)
	if cookie == nil || cookie.Path != "/comics" {
		t.Fatalf("cookie = %+v", cookie)
	}
}

func TestAuthStatusJSON(t *testing.T) {
	h := New(authDeps(t))
	rec := doRequest(t, h, http.MethodGet, "/api/auth/status")
	var body authStatusDTO
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.Disabled || body.Authenticated || body.PasswordManagedByEnv || body.Username != "root" {
		t.Fatalf("body = %+v", body)
	}
}

func requestWithCookie(h http.Handler, method, path, body string, cookie *http.Cookie) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != "" {
		reader = bytes.NewBufferString(body)
	}
	req := httptest.NewRequest(method, path, reader)
	if cookie != nil {
		req.AddCookie(cookie)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestChangePasswordRotatesSessions(t *testing.T) {
	h := New(authDeps(t))
	login := postJSON(h, "/api/auth/login", `{"username":"root","password":"123456"}`)
	old := cookieFrom(login)
	if old == nil {
		t.Fatal("no login cookie")
	}
	rec := requestWithCookie(h, http.MethodPost, "/api/auth/password",
		`{"currentPassword":"wrong","newPassword":"new password"}`, old)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong current: %d %s", rec.Code, rec.Body.String())
	}
	rec = requestWithCookie(h, http.MethodPost, "/api/auth/password",
		`{"currentPassword":"123456","newPassword":"new password"}`, old)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("change: %d %s", rec.Code, rec.Body.String())
	}
	fresh := cookieFrom(rec)
	if fresh == nil {
		t.Fatal("no fresh cookie")
	}
	if rec := requestWithCookie(h, http.MethodGet, "/api/books", "", old); rec.Code != http.StatusUnauthorized {
		t.Fatalf("old session: %d", rec.Code)
	}
	if rec := requestWithCookie(h, http.MethodGet, "/api/books", "", fresh); rec.Code != http.StatusOK {
		t.Fatalf("fresh session: %d %s", rec.Code, rec.Body.String())
	}
	if rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"123456"}`); rec.Code != http.StatusUnauthorized {
		t.Fatalf("default password after change: %d", rec.Code)
	}
	if rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"new password"}`); rec.Code != http.StatusOK {
		t.Fatalf("new password login: %d %s", rec.Code, rec.Body.String())
	}
}

func TestEnvPasswordTakesPrecedence(t *testing.T) {
	d := authDeps(t)
	d.Config.AuthPassword = "env password"
	h := New(d)

	rec := doRequest(t, h, http.MethodGet, "/api/auth/status")
	if !strings.Contains(rec.Body.String(), `"passwordManagedByEnv":true`) || !strings.Contains(rec.Body.String(), `"username":"root"`) {
		t.Fatalf("status: %s", rec.Body.String())
	}
	if rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"wrong"}`); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong env login: %d", rec.Code)
	}
	if rec := postJSON(h, "/api/auth/login", `{"username":"admin","password":"env password"}`); rec.Code != http.StatusUnauthorized {
		t.Fatalf("wrong env username: %d", rec.Code)
	}
	if rec := postJSON(h, "/api/auth/login", `{"username":"root","password":"env password"}`); rec.Code != http.StatusOK || cookieFrom(rec) == nil {
		t.Fatalf("env login: %d %s", rec.Code, rec.Body.String())
	}
}

func TestEnvUsernameTakesPrecedence(t *testing.T) {
	d := authDeps(t)
	d.Config.AuthUsername = "alice"
	d.Config.AuthPassword = "env password"
	h := New(d)
	if rec := postJSON(h, "/api/auth/login", `{"username":"alice","password":"env password"}`); rec.Code != http.StatusOK {
		t.Fatalf("env username login: %d %s", rec.Code, rec.Body.String())
	}
}

func TestAuthDisabledBypassesLogin(t *testing.T) {
	d := newTestDeps(t, "")
	h := New(d)
	rec := doRequest(t, h, http.MethodGet, "/api/auth/status")
	if !strings.Contains(rec.Body.String(), `"disabled":true`) {
		t.Fatalf("status: %s", rec.Body.String())
	}
	if rec := doRequest(t, h, http.MethodGet, "/api/books"); rec.Code != http.StatusOK {
		t.Fatalf("books: %d", rec.Code)
	}
}

func TestCheckOriginAllowsProxyScenarios(t *testing.T) {
	tests := []struct {
		name       string
		origin     string
		host       string
		forwarded  string
		fetchSite  string
		wantStatus int
	}{
		{
			name:       "loopback origin through LAN proxy host",
			origin:     "http://127.0.0.1:18081",
			host:       "192.168.170.151:18081",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "loopback alias",
			origin:     "http://127.0.0.1:18081",
			host:       "localhost:18081",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "forwarded host",
			origin:     "http://127.0.0.1:18081",
			host:       "paper-pavilion:8080",
			forwarded:  "127.0.0.1:18081",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "browser same-origin fetch metadata",
			origin:     "http://127.0.0.1:18081",
			host:       "paper-pavilion:8080",
			fetchSite:  "same-origin",
			wantStatus: http.StatusUnauthorized,
		},
		{
			name:       "cross site still rejected",
			origin:     "https://evil.example",
			host:       "192.168.170.151:18081",
			wantStatus: http.StatusForbidden,
		},
		{
			name:       "loopback different port rejected",
			origin:     "http://127.0.0.1:9999",
			host:       "127.0.0.1:18081",
			wantStatus: http.StatusForbidden,
		},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			h := New(authDeps(t))
			req := httptest.NewRequest(http.MethodPost, "/api/auth/login", bytes.NewBufferString(`{"username":"root","password":"x"}`))
			req.Host = tc.host
			req.Header.Set("Origin", tc.origin)
			if tc.forwarded != "" {
				req.Header.Set("X-Forwarded-Host", tc.forwarded)
			}
			if tc.fetchSite != "" {
				req.Header.Set("Sec-Fetch-Site", tc.fetchSite)
			}
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, req)
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d: %s", rec.Code, tc.wantStatus, rec.Body.String())
			}
		})
	}
}
