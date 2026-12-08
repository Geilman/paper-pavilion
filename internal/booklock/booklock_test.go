package booklock

import "testing"

func TestTryLockIsExclusive(t *testing.T) {
	k := New()
	unlock, ok := k.TryLock(1)
	if !ok {
		t.Fatal("first lock failed")
	}
	if _, ok := k.TryLock(1); ok {
		t.Fatal("second lock on same book succeeded")
	}
	if _, ok := k.TryLock(2); !ok {
		t.Fatal("different book should lock independently")
	}
	unlock()
	unlock2, ok := k.TryLock(1)
	if !ok {
		t.Fatal("lock did not release")
	}
	unlock2()
}
