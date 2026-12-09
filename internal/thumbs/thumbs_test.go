package thumbs

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/jpeg"
	"image/png"
	"sync"
	"sync/atomic"
	"testing"
)

func pngBytes(t *testing.T, w, h int) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			img.Set(x, y, color.RGBA{R: 200, G: 30, B: 40, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func TestRenderJPEGScalesWidth(t *testing.T) {
	data, err := RenderJPEG(bytes.NewReader(pngBytes(t, 80, 40)), 40)
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := jpeg.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Width != 40 || cfg.Height != 20 {
		t.Fatalf("size = %dx%d, want 40x20", cfg.Width, cfg.Height)
	}
}

func TestRenderJPEGRejectsBadWidth(t *testing.T) {
	if _, err := RenderJPEG(bytes.NewReader(pngBytes(t, 10, 10)), 0); err == nil {
		t.Fatal("expected error for zero width")
	}
	if _, err := RenderJPEG(bytes.NewReader(pngBytes(t, 10, 10)), 5000); err == nil {
		t.Fatal("expected error for oversized width")
	}
}

func TestServesOriginalSkipsNeedlessResize(t *testing.T) {
	data := pngBytes(t, 800, 1200)
	if !ServesOriginal(data, 1600) {
		t.Fatal("expected original for larger requested width")
	}
	if !ServesOriginal(data, 800) {
		t.Fatal("expected original for equal requested width")
	}
	if ServesOriginal(data, 240) {
		t.Fatal("expected resize for thumbnail width")
	}
	if ServesOriginal([]byte("not an image"), 1600) {
		t.Fatal("expected false for undecodable data")
	}
}

func TestCacheRendersOncePerKey(t *testing.T) {
	c, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	key := Key("book", 1, "page.jpg", 160)
	var calls atomic.Int32
	render := func() ([]byte, error) {
		calls.Add(1)
		return RenderJPEG(bytes.NewReader(pngBytes(t, 60, 30)), 30)
	}

	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if _, err := c.GetOrCreate(context.Background(), key, render); err != nil {
				t.Errorf("GetOrCreate: %v", err)
			}
		}()
	}
	wg.Wait()
	if got := calls.Load(); got != 1 {
		t.Fatalf("render calls = %d, want 1", got)
	}
	if _, ok := c.Get(key); !ok {
		t.Fatal("cache entry missing")
	}
}
