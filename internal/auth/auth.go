// Package auth implements the single-user password and session model.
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
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"paper-pavilion/internal/store"
)

const (
	// PasswordSetting stores the bcrypt hash of the local password.
	PasswordSetting = "auth.password_hash"
	// SessionTTL is how long a login stays valid.
	SessionTTL = 30 * 24 * time.Hour
	// MinPasswordLength is the minimum accepted password length in runes.
	MinPasswordLength = 8
	// MaxPasswordBytes keeps bcrypt from truncating passwords.
	MaxPasswordBytes = 72
)

var (
	ErrNotInitialized  = errors.New("尚未设置密码")
	ErrAlreadySetup    = errors.New("密码已经设置")
	ErrInvalidPassword = errors.New("密码错误")
	ErrWeakPassword    = fmt.Errorf("密码至少需要 %d 个字符", MinPasswordLength)
	ErrPasswordTooLong = fmt.Errorf("密码不能超过 %d 字节", MaxPasswordBytes)
	ErrPasswordManaged = errors.New("密码由 AUTH_PASSWORD 环境变量管理")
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

// Manager handles password setup, login, and sessions.
type Manager struct {
	store       Store
	envPassword string
	disabled    bool
	now         func() time.Time
}

// New returns an auth manager. envPassword, when non-empty, takes precedence
// over any password stored in the database.
func New(st Store, envPassword string, disabled bool) *Manager {
	return &Manager{
		store:       st,
		envPassword: envPassword,
		disabled:    disabled,
		now:         time.Now,
	}
}

// Disabled reports whether authentication is bypassed.
func (m *Manager) Disabled() bool { return m.disabled }

// EnvManaged reports whether the password comes from AUTH_PASSWORD.
func (m *Manager) EnvManaged() bool { return m.envPassword != "" }

// Initialized reports whether a password is available.
func (m *Manager) Initialized(ctx context.Context) (bool, error) {
	if m.envPassword != "" {
		return true, nil
	}
	_, err := m.store.GetSetting(ctx, PasswordSetting)
	if errors.Is(err, store.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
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

// Setup stores the first password and returns a session token.
func (m *Manager) Setup(ctx context.Context, password string) (string, error) {
	if m.disabled {
		return "", nil
	}
	if m.envPassword != "" {
		return "", ErrAlreadySetup
	}
	initialized, err := m.Initialized(ctx)
	if err != nil {
		return "", err
	}
	if initialized {
		return "", ErrAlreadySetup
	}
	hash, err := hashPassword(password)
	if err != nil {
		return "", err
	}
	if err := m.store.SetSetting(ctx, PasswordSetting, string(hash)); err != nil {
		return "", err
	}
	return m.newSession(ctx)
}

// Login verifies a password and returns a session token.
func (m *Manager) Login(ctx context.Context, password string) (string, error) {
	if m.disabled {
		return "", nil
	}
	if m.envPassword != "" {
		if subtle.ConstantTimeCompare([]byte(password), []byte(m.envPassword)) != 1 {
			return "", ErrInvalidPassword
		}
		return m.newSession(ctx)
	}
	hash, err := m.store.GetSetting(ctx, PasswordSetting)
	if errors.Is(err, store.ErrNotFound) {
		return "", ErrNotInitialized
	}
	if err != nil {
		return "", err
	}
	if bcrypt.CompareHashAndPassword([]byte(hash), []byte(password)) != nil {
		return "", ErrInvalidPassword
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
	if err := m.verify(ctx, current); err != nil {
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

func (m *Manager) verify(ctx context.Context, password string) error {
	if m.envPassword != "" {
		if subtle.ConstantTimeCompare([]byte(password), []byte(m.envPassword)) != 1 {
			return ErrInvalidPassword
		}
		return nil
	}
	hash, err := m.store.GetSetting(ctx, PasswordSetting)
	if errors.Is(err, store.ErrNotFound) {
		return ErrNotInitialized
	}
	if err != nil {
		return err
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
