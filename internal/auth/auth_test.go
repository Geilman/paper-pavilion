package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"paper-pavilion/internal/store"
)

func newTestManager(t *testing.T, envPassword string, disabled bool) (*Manager, *store.Store) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return New(st, envPassword, disabled), st
}

func TestSetupThenLogin(t *testing.T) {
	ctx := context.Background()
	m, _ := newTestManager(t, "", false)

	initialized, err := m.Initialized(ctx)
	if err != nil || initialized {
		t.Fatalf("initialized=%v err=%v", initialized, err)
	}
	if _, err := m.Login(ctx, "whatever"); !errors.Is(err, ErrNotInitialized) {
		t.Fatalf("login before setup: %v", err)
	}

	token, err := m.Setup(ctx, "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := m.Authenticate(ctx, token); err != nil || !ok {
		t.Fatalf("authenticate setup token: %v %v", ok, err)
	}
	if _, err := m.Setup(ctx, "another password"); !errors.Is(err, ErrAlreadySetup) {
		t.Fatalf("second setup: %v", err)
	}
	if _, err := m.Login(ctx, "wrong password"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("wrong login: %v", err)
	}
	token2, err := m.Login(ctx, "correct horse")
	if err != nil {
		t.Fatal(err)
	}
	if token == token2 {
		t.Fatal("expected a fresh session token")
	}
	if err := m.Logout(ctx, token2); err != nil {
		t.Fatal(err)
	}
	if ok, err := m.Authenticate(ctx, token2); err != nil || ok {
		t.Fatalf("logged-out token still valid: %v %v", ok, err)
	}
}

func TestSetupRejectsWeakAndLongPasswords(t *testing.T) {
	m, _ := newTestManager(t, "", false)
	if _, err := m.Setup(context.Background(), "short"); !errors.Is(err, ErrWeakPassword) {
		t.Fatalf("weak password: %v", err)
	}
	long := make([]byte, MaxPasswordBytes+1)
	for i := range long {
		long[i] = 'a'
	}
	if _, err := m.Setup(context.Background(), string(long)); !errors.Is(err, ErrPasswordTooLong) {
		t.Fatalf("long password: %v", err)
	}
}

func TestEnvPasswordOverridesStoredPassword(t *testing.T) {
	m, _ := newTestManager(t, "env-password", false)
	ctx := context.Background()
	if ok, _ := m.Initialized(ctx); !ok {
		t.Fatal("env password should count as initialized")
	}
	if _, err := m.Setup(ctx, "stored password"); !errors.Is(err, ErrAlreadySetup) {
		t.Fatalf("setup with env password: %v", err)
	}
	if _, err := m.Login(ctx, "stored password"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("stored password should not work: %v", err)
	}
	if _, err := m.Login(ctx, "env-password"); err != nil {
		t.Fatalf("env login: %v", err)
	}
	if _, err := m.ChangePassword(ctx, "env-password", "new-password"); !errors.Is(err, ErrPasswordManaged) {
		t.Fatalf("change env password: %v", err)
	}
}

func TestChangePasswordInvalidatesOldSessions(t *testing.T) {
	m, _ := newTestManager(t, "", false)
	ctx := context.Background()
	old, err := m.Setup(ctx, "old-password")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.ChangePassword(ctx, "wrong", "new-password"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("wrong current password: %v", err)
	}
	fresh, err := m.ChangePassword(ctx, "old-password", "new-password")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := m.Authenticate(ctx, old); ok {
		t.Fatal("old session should be invalid after password change")
	}
	if ok, _ := m.Authenticate(ctx, fresh); !ok {
		t.Fatal("fresh session should be valid")
	}
	if _, err := m.Login(ctx, "new-password"); err != nil {
		t.Fatal(err)
	}
}

func TestSessionsExpire(t *testing.T) {
	m, _ := newTestManager(t, "", false)
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	m.now = func() time.Time { return now }
	ctx := context.Background()
	token, err := m.Setup(ctx, "long-enough")
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(SessionTTL + time.Minute)
	if ok, _ := m.Authenticate(ctx, token); ok {
		t.Fatal("session should have expired")
	}
}

func TestDisabledBypassesAuth(t *testing.T) {
	m, _ := newTestManager(t, "", true)
	ok, err := m.Authenticate(context.Background(), "")
	if err != nil || !ok {
		t.Fatalf("disabled auth: %v %v", ok, err)
	}
}
