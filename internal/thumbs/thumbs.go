package thumbs

import (
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/hex"
	"fmt"
	"image"
	"image/jpeg"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	_ "image/gif"
	_ "image/png"

	_ "golang.org/x/image/bmp"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

const (
	defaultMaxBytes = 500 << 20
	jpegQuality     = 82
	renderSlots     = 4
)

// Cache stores derived JPEGs on disk with a byte budget.
type Cache struct {
	dir      string
	maxBytes int64
	sem      chan struct{}

	mu    sync.Mutex
	locks map[string]*sync.Mutex
	bytes int64
}

// New prepares a thumbnail cache under dir.
func New(dir string) (*Cache, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create thumbnail dir: %w", err)
	}
	c := &Cache{
		dir:      dir,
		maxBytes: defaultMaxBytes,
		sem:      make(chan struct{}, renderSlots),
		locks:    make(map[string]*sync.Mutex),
	}
	c.bytes = dirSize(dir)
	return c, nil
}

// Key builds a stable cache key for one derived image.
func Key(parts ...any) string {
	h := sha1.New()
	for _, p := range parts {
		_, _ = fmt.Fprintf(h, "%v|", p)
	}
	return hex.EncodeToString(h.Sum(nil))
}

// Get returns a cached JPEG.
func (c *Cache) Get(key string) ([]byte, bool) {
	data, err := os.ReadFile(c.path(key))
	if err != nil {
		return nil, false
	}
	return data, true
}

// GetOrCreate returns a cached JPEG, rendering and storing it on a miss.
// Rendering is limited to two concurrent images; identical keys render once.
func (c *Cache) GetOrCreate(ctx context.Context, key string, render func() ([]byte, error)) ([]byte, error) {
	if data, ok := c.Get(key); ok {
		return data, nil
	}

	lock := c.keyLock(key)
	lock.Lock()
	defer lock.Unlock()

	if data, ok := c.Get(key); ok {
		return data, nil
	}

	select {
	case c.sem <- struct{}{}:
		defer func() { <-c.sem }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	data, err := render()
	if err != nil {
		return nil, err
	}
	if err := c.put(key, data); err != nil {
		return nil, err
	}
	return data, nil
}

func (c *Cache) keyLock(key string) *sync.Mutex {
	c.mu.Lock()
	defer c.mu.Unlock()
	l, ok := c.locks[key]
	if !ok {
		l = &sync.Mutex{}
		c.locks[key] = l
	}
	return l
}

func (c *Cache) path(key string) string {
	return filepath.Join(c.dir, key+".jpg")
}

func (c *Cache) put(key string, data []byte) error {
	path := c.path(key)
	tmp, err := os.CreateTemp(c.dir, ".thumb-*.jpg")
	if err != nil {
		return fmt.Errorf("create thumbnail: %w", err)
	}
	tmpName := tmp.Name()
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		return fmt.Errorf("write thumbnail: %w", err)
	}
	if err := tmp.Chmod(0o644); err != nil {
		return fmt.Errorf("chmod thumbnail: %w", err)
	}
	if err := tmp.Close(); err != nil {
		return fmt.Errorf("close thumbnail: %w", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return fmt.Errorf("replace thumbnail: %w", err)
	}
	committed = true

	c.mu.Lock()
	c.bytes += int64(len(data))
	c.mu.Unlock()
	c.evict()
	return nil
}

// evict removes oldest files until the cache is back under 90% of its budget.
func (c *Cache) evict() {
	c.mu.Lock()
	over := c.bytes > c.maxBytes
	c.mu.Unlock()
	if !over {
		return
	}

	type fileInfo struct {
		path    string
		size    int64
		modTime time.Time
	}
	var files []fileInfo
	var total int64
	_ = filepath.WalkDir(c.dir, func(p string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || filepath.Ext(p) != ".jpg" {
			return nil
		}
		info, err := d.Info()
		if err != nil {
			return nil
		}
		files = append(files, fileInfo{path: p, size: info.Size(), modTime: info.ModTime()})
		total += info.Size()
		return nil
	})
	sort.Slice(files, func(i, j int) bool { return files[i].modTime.Before(files[j].modTime) })
	target := c.maxBytes * 9 / 10
	for _, f := range files {
		if total <= target {
			break
		}
		if err := os.Remove(f.path); err == nil {
			total -= f.size
		}
	}
	c.mu.Lock()
	c.bytes = total
	c.mu.Unlock()
}

func dirSize(dir string) int64 {
	var total int64
	_ = filepath.WalkDir(dir, func(_ string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return nil
		}
		if info, err := d.Info(); err == nil {
			total += info.Size()
		}
		return nil
	})
	return total
}

// ServesOriginal reports whether the source image can be sent as-is for the
// requested width. Re-encoding a page that is already at or below the target
// width only burns CPU; the browser can downscale it just as well.
func ServesOriginal(data []byte, width int) bool {
	if width <= 0 || len(data) == 0 {
		return false
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width <= 0 {
		return false
	}
	return width >= cfg.Width
}

// RenderJPEG decodes an image, scales it to width pixels, and encodes JPEG.
func RenderJPEG(r *bytes.Reader, width int) ([]byte, error) {
	if width <= 0 || width > 4096 {
		return nil, fmt.Errorf("invalid thumbnail width %d", width)
	}
	img, _, err := image.Decode(r)
	if err != nil {
		return nil, fmt.Errorf("decode image: %w", err)
	}
	src := img.Bounds()
	if src.Dx() <= 0 || src.Dy() <= 0 {
		return nil, fmt.Errorf("empty image")
	}
	if width > src.Dx() {
		width = src.Dx()
	}
	height := int(float64(src.Dy()) * float64(width) / float64(src.Dx()))
	if height < 1 {
		height = 1
	}

	dst := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.Draw(dst, dst.Bounds(), image.White, image.Point{}, draw.Src)
	var scaler draw.Interpolator = draw.CatmullRom
	if width <= 480 {
		// Grid thumbnails are small enough that the cheaper filter is
		// visually indistinguishable and considerably faster to generate.
		scaler = draw.ApproxBiLinear
	}
	scaler.Scale(dst, dst.Bounds(), img, src, draw.Over, nil)

	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, dst, &jpeg.Options{Quality: jpegQuality}); err != nil {
		return nil, fmt.Errorf("encode jpeg: %w", err)
	}
	return buf.Bytes(), nil
}
