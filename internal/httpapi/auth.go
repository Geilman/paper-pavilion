package httpapi

import (
	"errors"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"paper-pavilion/internal/auth"
)

const sessionCookie = "pp_session"

type authStatusDTO struct {
	Initialized          bool `json:"initialized"`
	Authenticated        bool `json:"authenticated"`
	Disabled             bool `json:"disabled"`
	PasswordManagedByEnv bool `json:"passwordManagedByEnv"`
}

type passwordRequest struct {
	Password string `json:"password"`
}

type changePasswordRequest struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

func (d Deps) authStatus(w http.ResponseWriter, r *http.Request) {
	if d.Auth == nil || d.Auth.Disabled() {
		writeJSON(w, http.StatusOK, authStatusDTO{
			Initialized: true, Authenticated: true, Disabled: true,
		})
		return
	}
	initialized, err := d.Auth.Initialized(r.Context())
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	ok, err := d.Auth.Authenticate(r.Context(), d.sessionToken(r))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, authStatusDTO{
		Initialized:          initialized,
		Authenticated:        ok,
		Disabled:             false,
		PasswordManagedByEnv: d.Auth.EnvManaged(),
	})
}

func (d Deps) login(w http.ResponseWriter, r *http.Request) {
	if d.Auth == nil || d.Auth.Disabled() {
		writeJSON(w, http.StatusOK, authStatusDTO{Initialized: true, Authenticated: true, Disabled: true})
		return
	}
	ip := clientIP(r)
	if !d.loginLimiter.Allow(ip) {
		w.Header().Set("Retry-After", "900")
		writeError(w, http.StatusTooManyRequests, "rate_limited", "尝试次数过多，请稍后再试")
		return
	}
	var body passwordRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	token, err := d.Auth.Login(r.Context(), body.Password)
	if err != nil {
		d.writeAuthError(w, err)
		return
	}
	d.loginLimiter.Reset(ip)
	d.setSession(w, r, token)
	writeJSON(w, http.StatusOK, authStatusDTO{Initialized: true, Authenticated: true, PasswordManagedByEnv: d.Auth.EnvManaged()})
}

func (d Deps) setup(w http.ResponseWriter, r *http.Request) {
	if d.Auth == nil || d.Auth.Disabled() {
		writeError(w, http.StatusConflict, "auth_disabled", "认证已关闭")
		return
	}
	var body passwordRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	token, err := d.Auth.Setup(r.Context(), body.Password)
	if err != nil {
		d.writeAuthError(w, err)
		return
	}
	d.setSession(w, r, token)
	writeJSON(w, http.StatusOK, authStatusDTO{Initialized: true, Authenticated: true, PasswordManagedByEnv: d.Auth.EnvManaged()})
}

func (d Deps) logout(w http.ResponseWriter, r *http.Request) {
	if d.Auth != nil && !d.Auth.Disabled() {
		if err := d.Auth.Logout(r.Context(), d.sessionToken(r)); err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
			return
		}
	}
	d.clearSession(w, r)
	w.WriteHeader(http.StatusNoContent)
}

func (d Deps) changePassword(w http.ResponseWriter, r *http.Request) {
	if d.Auth == nil || d.Auth.Disabled() {
		writeError(w, http.StatusConflict, "auth_disabled", "认证已关闭")
		return
	}
	var body changePasswordRequest
	if !decodeJSON(w, r, &body) {
		return
	}
	token, err := d.Auth.ChangePassword(r.Context(), body.CurrentPassword, body.NewPassword)
	if err != nil {
		d.writeAuthError(w, err)
		return
	}
	d.setSession(w, r, token)
	w.WriteHeader(http.StatusNoContent)
}

func (d Deps) writeAuthError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, auth.ErrNotInitialized):
		writeError(w, http.StatusConflict, "not_initialized", "请先设置访问密码")
	case errors.Is(err, auth.ErrAlreadySetup):
		writeError(w, http.StatusConflict, "already_initialized", "访问密码已经设置")
	case errors.Is(err, auth.ErrInvalidPassword):
		writeError(w, http.StatusUnauthorized, "invalid_credentials", "密码错误")
	case errors.Is(err, auth.ErrWeakPassword):
		writeError(w, http.StatusBadRequest, "weak_password", err.Error())
	case errors.Is(err, auth.ErrPasswordTooLong):
		writeError(w, http.StatusBadRequest, "password_too_long", err.Error())
	case errors.Is(err, auth.ErrPasswordManaged):
		writeError(w, http.StatusConflict, "password_managed", "密码由 AUTH_PASSWORD 环境变量管理")
	default:
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
	}
}

func (d Deps) requireAuth(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if d.Auth == nil || d.Auth.Disabled() {
			next.ServeHTTP(w, r)
			return
		}
		ok, err := d.Auth.Authenticate(r.Context(), d.sessionToken(r))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
			return
		}
		if !ok {
			writeError(w, http.StatusUnauthorized, "unauthorized", "请先登录")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// checkOrigin rejects unsafe API requests whose Origin does not match the
// request host. SameSite cookies already block most cross-site requests; this
// covers clients that send an explicit Origin header.
func (d Deps) checkOrigin(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet, http.MethodHead, http.MethodOptions:
			next.ServeHTTP(w, r)
			return
		}
		origin := strings.TrimSpace(r.Header.Get("Origin"))
		if origin == "" {
			next.ServeHTTP(w, r)
			return
		}
		u, err := url.Parse(origin)
		if err != nil || u.Host == "" || !strings.EqualFold(u.Host, r.Host) {
			writeError(w, http.StatusForbidden, "bad_origin", "请求来源无效")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (d Deps) sessionToken(r *http.Request) string {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil {
		return ""
	}
	return cookie.Value
}

func (d Deps) cookiePath() string {
	if d.Config.BasePath == "" {
		return "/"
	}
	return d.Config.BasePath
}

func (d Deps) setSession(w http.ResponseWriter, r *http.Request, token string) {
	if token == "" {
		return
	}
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     d.cookiePath(),
		MaxAge:   int(auth.SessionTTL / time.Second),
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isHTTPS(r),
	})
}

func (d Deps) clearSession(w http.ResponseWriter, r *http.Request) {
	http.SetCookie(w, &http.Cookie{
		Name:     sessionCookie,
		Value:    "",
		Path:     d.cookiePath(),
		MaxAge:   -1,
		HttpOnly: true,
		SameSite: http.SameSiteLaxMode,
		Secure:   isHTTPS(r),
	})
}

func isHTTPS(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	return strings.EqualFold(strings.TrimSpace(r.Header.Get("X-Forwarded-Proto")), "https")
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err == nil {
		return host
	}
	return r.RemoteAddr
}

// loginLimiter throttles failed login attempts per client address.
type loginLimiter struct {
	mu       sync.Mutex
	attempts map[string]loginAttempt
	now      func() time.Time
}

type loginAttempt struct {
	count int
	reset time.Time
}

const (
	loginLimit  = 10
	loginWindow = 15 * time.Minute
)

func newLoginLimiter() *loginLimiter {
	return &loginLimiter{attempts: make(map[string]loginAttempt), now: time.Now}
}

func (l *loginLimiter) Allow(key string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	if len(l.attempts) > 1024 {
		for k, v := range l.attempts {
			if now.After(v.reset) {
				delete(l.attempts, k)
			}
		}
	}
	a, ok := l.attempts[key]
	if !ok || now.After(a.reset) {
		l.attempts[key] = loginAttempt{count: 1, reset: now.Add(loginWindow)}
		return true
	}
	if a.count >= loginLimit {
		return false
	}
	a.count++
	l.attempts[key] = a
	return true
}

func (l *loginLimiter) Reset(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.attempts, key)
}
