package auth

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"paper-pavilion/internal/store"
)

func newTestManager(t *testing.T, envUsername, envPassword string, disabled bool) (*Manager, *store.Store) {
	t.Helper()
	st, err := store.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return New(st, envUsername, envPassword, disabled), st
}

func TestDefaultAccountLogin(t *testing.T) {
	ctx := context.Background()
	m, st := newTestManager(t, "", "", false)

	name, err := m.Username(ctx)
	if err != nil || name != DefaultUsername {
		t.Fatalf("username=%q err=%v", name, err)
	}
	if _, err := m.Login(ctx, "root", "wrong"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("wrong password: %v", err)
	}
	if _, err := m.Login(ctx, "admin", DefaultPassword); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("wrong username: %v", err)
	}
	token, err := m.Login(ctx, DefaultUsername, DefaultPassword)
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := m.Authenticate(ctx, token); err != nil || !ok {
		t.Fatalf("authenticate token: %v %v", ok, err)
	}
	hash, err := st.GetSetting(ctx, PasswordSetting)
	if err != nil || hash == DefaultPassword || !strings.HasPrefix(hash, "$2") {
		t.Fatalf("stored password hash = %q err=%v", hash, err)
	}
	if err := m.Logout(ctx, token); err != nil {
		t.Fatal(err)
	}
	if ok, err := m.Authenticate(ctx, token); err != nil || ok {
		t.Fatalf("logged-out token still valid: %v %v", ok, err)
	}
}

func TestChangePasswordInvalidatesOldSessions(t *testing.T) {
	m, _ := newTestManager(t, "", "", false)
	ctx := context.Background()
	old, err := m.Login(ctx, DefaultUsername, DefaultPassword)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := m.ChangePassword(ctx, "wrong", "new-password"); !errors.Is(err, ErrInvalidPassword) {
		t.Fatalf("wrong current password: %v", err)
	}
	if _, err := m.ChangePassword(ctx, DefaultPassword, "short"); !errors.Is(err, ErrWeakPassword) {
		t.Fatalf("weak password: %v", err)
	}
	long := make([]byte, MaxPasswordBytes+1)
	for i := range long {
		long[i] = 'a'
	}
	if _, err := m.ChangePassword(ctx, DefaultPassword, string(long)); !errors.Is(err, ErrPasswordTooLong) {
		t.Fatalf("long password: %v", err)
	}
	fresh, err := m.ChangePassword(ctx, DefaultPassword, "new-password")
	if err != nil {
		t.Fatal(err)
	}
	if ok, _ := m.Authenticate(ctx, old); ok {
		t.Fatal("old session should be invalid after password change")
	}
	if ok, _ := m.Authenticate(ctx, fresh); !ok {
		t.Fatal("fresh session should be valid")
	}
	if _, err := m.Login(ctx, DefaultUsername, DefaultPassword); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("default password should stop working: %v", err)
	}
	if _, err := m.Login(ctx, DefaultUsername, "new-password"); err != nil {
		t.Fatal(err)
	}
}

func TestEnvAccountOverridesStoredAccount(t *testing.T) {
	m, _ := newTestManager(t, "alice", "env-password", false)
	ctx := context.Background()
	name, err := m.Username(ctx)
	if err != nil || name != "alice" {
		t.Fatalf("username=%q err=%v", name, err)
	}
	if _, err := m.Login(ctx, "alice", "stored password"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("stored password should not work: %v", err)
	}
	if _, err := m.Login(ctx, "root", "env-password"); !errors.Is(err, ErrInvalidCredentials) {
		t.Fatalf("root should not work when AUTH_USERNAME=alice: %v", err)
	}
	if _, err := m.Login(ctx, "alice", "env-password"); err != nil {
		t.Fatalf("env login: %v", err)
	}
	if _, err := m.ChangePassword(ctx, "env-password", "new-password"); !errors.Is(err, ErrPasswordManaged) {
		t.Fatalf("change env password: %v", err)
	}
}

func TestSessionsExpire(t *testing.T) {
	m, _ := newTestManager(t, "", "", false)
	now := time.Date(2026, 12, 8, 12, 0, 0, 0, time.UTC)
	m.now = func() time.Time { return now }
	ctx := context.Background()
	token, err := m.Login(ctx, DefaultUsername, DefaultPassword)
	if err != nil {
		t.Fatal(err)
	}
	now = now.Add(SessionTTL + time.Minute)
	if ok, _ := m.Authenticate(ctx, token); ok {
		t.Fatal("session should have expired")
	}
}

func TestDisabledBypassesAuth(t *testing.T) {
	m, _ := newTestManager(t, "", "", true)
	ok, err := m.Authenticate(context.Background(), "")
	if err != nil || !ok {
		t.Fatalf("disabled auth: %v %v", ok, err)
	}
}
