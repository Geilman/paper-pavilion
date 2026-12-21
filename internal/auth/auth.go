// Package auth implements the single-account username/password and session model.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"paper-pavilion/internal/store"
)

const (
	// UsernameSetting stores the single local account name.
	UsernameSetting = "auth.username"
	// PasswordSetting stores the bcrypt hash of the local password.
	PasswordSetting = "auth.password_hash"
	// DefaultUsername is the initial account name.
	DefaultUsername = "root"
	// DefaultPassword is the initial password seeded on first run.
	DefaultPassword = "123456"
	// SessionTTL is how long a login stays valid.
	SessionTTL = 30 * 24 * time.Hour
	// MinPasswordLength is the minimum accepted password length in runes
	// when changing the password from the settings page.
	MinPasswordLength = 8
	// MaxPasswordBytes keeps bcrypt from truncating passwords.
	MaxPasswordBytes = 72
)

var (
	ErrInvalidCredentials = errors.New("用户名或密码错误")
	ErrInvalidPassword    = errors.New("密码错误")
	ErrWeakPassword       = fmt.Errorf("密码至少需要 %d 个字符", MinPasswordLength)
	ErrPasswordTooLong    = fmt.Errorf("密码不能超过 %d 字节", MaxPasswordBytes)
	ErrPasswordManaged    = errors.New("密码由 AUTH_PASSWORD 环境变量管理")
)

// Store is the persistence subset the manager needs.
type Store interface {
	GetSetting(ctx context.Context, key string) (string, error)
	SetSetting(ctx context.Context, key, value string) error
	CreateSession(ctx context.Context, token string, createdAt time.Time) error
	SessionValid(ctx context.Context, token string, since time.Time) (bool, error)
	DeleteSession(ctx context.Context, token string) error
	DeleteExpiredSessions(ctx context.Context, cutoff time.Time) error
	DeleteAllSessions(ctx context.Context) error
}

// Manager handles login and sessions for the single account.
type Manager struct {
	store       Store
	envUsername string
	envPassword string
	disabled    bool
	now         func() time.Time
	seedMu      sync.Mutex
}

// New returns an auth manager. envUsername and envPassword, when non-empty,
// take precedence over the account stored in the database.
func New(st Store, envUsername, envPassword string, disabled bool) *Manager {
	return &Manager{
		store:       st,
		envUsername: strings.TrimSpace(envUsername),
		envPassword: envPassword,
		disabled:    disabled,
		now:         time.Now,
	}
}

// Disabled reports whether authentication is bypassed.
func (m *Manager) Disabled() bool { return m.disabled }

// EnvManaged reports whether the password comes from AUTH_PASSWORD.
func (m *Manager) EnvManaged() bool { return m.envPassword != "" }

func (m *Manager) defaultUsername() string {
	if m.envUsername != "" {
		return m.envUsername
	}
	return DefaultUsername
}

// ensureAccount seeds the default single account on first run.
func (m *Manager) ensureAccount(ctx context.Context) error {
	if m.disabled || m.envPassword != "" {
		return nil
	}
	m.seedMu.Lock()
	defer m.seedMu.Unlock()

	username := m.defaultUsername()
	if _, err := m.store.GetSetting(ctx, UsernameSetting); errors.Is(err, store.ErrNotFound) {
		if err := m.store.SetSetting(ctx, UsernameSetting, username); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}

	if _, err := m.store.GetSetting(ctx, PasswordSetting); errors.Is(err, store.ErrNotFound) {
		hash, err := bcrypt.GenerateFromPassword([]byte(DefaultPassword), bcrypt.DefaultCost)
		if err != nil {
			return fmt.Errorf("hash default password: %w", err)
		}
		if err := m.store.SetSetting(ctx, PasswordSetting, string(hash)); err != nil {
			return err
		}
	} else if err != nil {
		return err
	}
	return nil
}

// Username returns the account name shown to the login screen.
func (m *Manager) Username(ctx context.Context) (string, error) {
	if m.disabled {
		return m.defaultUsername(), nil
	}
	if m.envUsername != "" {
		return m.envUsername, nil
	}
	if err := m.ensureAccount(ctx); err != nil {
		return "", err
	}
	name, err := m.store.GetSetting(ctx, UsernameSetting)
	if errors.Is(err, store.ErrNotFound) || strings.TrimSpace(name) == "" {
		return DefaultUsername, nil
	}
	if err != nil {
		return "", err
	}
	return name, nil
}

// Authenticate checks a session token.
func (m *Manager) Authenticate(ctx context.Context, token string) (bool, error) {
	if m.disabled {
		return true, nil
	}
	if token == "" {
		return false, nil
	}
	return m.store.SessionValid(ctx, tokenHash(token), m.now().Add(-SessionTTL))
}

// Login verifies the single account's username and password and returns a session token.
func (m *Manager) Login(ctx context.Context, username, password string) (string, error) {
	if m.disabled {
		return "", nil
	}
	username = strings.TrimSpace(username)
	if m.envPassword != "" {
		userOK := subtle.ConstantTimeCompare([]byte(username), []byte(m.defaultUsername())) == 1
		passOK := subtle.ConstantTimeCompare([]byte(password), []byte(m.envPassword)) == 1
		if !userOK || !passOK {
			return "", ErrInvalidCredentials
		}
		return m.newSession(ctx)
	}
	if err := m.ensureAccount(ctx); err != nil {
		return "", err
	}
	storedUser, err := m.store.GetSetting(ctx, UsernameSetting)
	if errors.Is(err, store.ErrNotFound) || strings.TrimSpace(storedUser) == "" {
		storedUser = DefaultUsername
	} else if err != nil {
		return "", err
	}
	hash, err := m.store.GetSetting(ctx, PasswordSetting)
	if err != nil {
		return "", err
	}
	userOK := subtle.ConstantTimeCompare([]byte(username), []byte(storedUser)) == 1
	passOK := bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) == nil
	if !userOK || !passOK {
		return "", ErrInvalidCredentials
	}
	return m.newSession(ctx)
}

// ChangePassword verifies the current password, stores a new one, invalidates
// all existing sessions, and returns a fresh session token.
func (m *Manager) ChangePassword(ctx context.Context, current, next string) (string, error) {
	if m.disabled {
		return "", nil
	}
	if m.envPassword != "" {
		return "", ErrPasswordManaged
	}
	if err := m.ensureAccount(ctx); err != nil {
		return "", err
	}
	if err := m.verifyPassword(ctx, current); err != nil {
		return "", err
	}
	hash, err := hashPassword(next)
	if err != nil {
		return "", err
	}
	if err := m.store.SetSetting(ctx, PasswordSetting, string(hash)); err != nil {
		return "", err
	}
	if err := m.store.DeleteAllSessions(ctx); err != nil {
		return "", err
	}
	return m.newSession(ctx)
}

// Logout removes one session token.
func (m *Manager) Logout(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	return m.store.DeleteSession(ctx, tokenHash(token))
}

func (m *Manager) verifyPassword(ctx context.Context, password string) error {
	hash, err := m.store.GetSetting(ctx, PasswordSetting)
	if err != nil {
		return ErrInvalidPassword
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return ErrInvalidPassword
	}
	return nil
}

func (m *Manager) newSession(ctx context.Context) (string, error) {
	if err := m.store.DeleteExpiredSessions(ctx, m.now().Add(-SessionTTL)); err != nil {
		return "", err
	}
	token, err := newToken()
	if err != nil {
		return "", err
	}
	if err := m.store.CreateSession(ctx, tokenHash(token), m.now()); err != nil {
		return "", err
	}
	return token, nil
}

func hashPassword(password string) ([]byte, error) {
	if utf8.RuneCountInString(strings.TrimSpace(password)) < MinPasswordLength {
		return nil, ErrWeakPassword
	}
	if len(password) > MaxPasswordBytes {
		return nil, ErrPasswordTooLong
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(password), bcrypt.DefaultCost)
	if err != nil {
		return nil, fmt.Errorf("hash password: %w", err)
	}
	return hash, nil
}

// tokenHash stores only a digest of the bearer token. A leaked database row
// cannot be replayed as a session cookie.
func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}

func newToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("generate session token: %w", err)
	}
	return base64.RawURLEncoding.EncodeToString(buf), nil
}
