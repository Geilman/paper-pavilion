// Package booklock provides non-blocking per-book write locks.
package booklock

import "sync"

// Keyed hands out one mutex per book id. Locks are kept for the lifetime of the
// process; the map grows only with the number of books ever written.
type Keyed struct {
	mu    sync.Mutex
	locks map[int64]*sync.Mutex
}

// New creates an empty keyed lock set.
func New() *Keyed { return &Keyed{locks: make(map[int64]*sync.Mutex)} }

// TryLock acquires the lock for id without blocking. The returned unlock must
// be called exactly once when it returns true.
func (k *Keyed) TryLock(id int64) (func(), bool) {
	k.mu.Lock()
	l, ok := k.locks[id]
	if !ok {
		l = &sync.Mutex{}
		k.locks[id] = l
	}
	k.mu.Unlock()
	if !l.TryLock() {
		return nil, false
	}
	return l.Unlock, true
}
