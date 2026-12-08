package archive

import (
	"archive/zip"
	"errors"
	"io"
	"path"
	"sort"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"

	"paper-pavilion/internal/model"
)

// ErrEncrypted is returned when an archive uses ZIP encryption.
var ErrEncrypted = errors.New("encrypted zip is not supported")

var imageExtensions = map[string]bool{
	".jpg":  true,
	".jpeg": true,
	".png":  true,
	".webp": true,
	".gif":  true,
	".bmp":  true,
}

// IsImageEntry reports whether name has a supported image extension.
func IsImageEntry(name string) bool {
	return imageExtensions[strings.ToLower(path.Ext(name))]
}

// DecodeEntryName returns the display name for a ZIP entry, decoding GBK when
// the entry is not flagged as UTF-8. Undecodable names fall back to raw bytes.
func DecodeEntryName(f *zip.File) string {
	if !f.NonUTF8 || utf8.ValidString(f.Name) {
		return f.Name
	}
	decoded, err := simplifiedchinese.GBK.NewDecoder().Bytes([]byte(f.Name))
	if err != nil || strings.ContainsRune(string(decoded), '�') {
		return f.Name
	}
	return string(decoded)
}

// ListPages returns the image entries of a ZIP archive, naturally sorted.
func ListPages(p string) ([]model.Page, error) {
	r, err := zip.OpenReader(p)
	if err != nil {
		return nil, err
	}
	defer r.Close()

	pages := make([]model.Page, 0)
	for _, f := range r.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if f.Flags&0x1 != 0 {
			return nil, ErrEncrypted
		}
		if !IsImageEntry(f.Name) || isJunkEntry(f.Name) {
			continue
		}
		pages = append(pages, model.Page{Name: DecodeEntryName(f), RawName: f.Name, Size: f.UncompressedSize64})
	}

	sort.SliceStable(pages, func(i, j int) bool {
		return NaturalLess(pages[i].Name, pages[j].Name)
	})
	for i := range pages {
		pages[i].Index = i
	}
	return pages, nil
}

func isJunkEntry(name string) bool {
	if strings.Contains(name, "__MACOSX/") {
		return true
	}
	for _, segment := range strings.Split(name, "/") {
		if strings.HasPrefix(segment, ".") {
			return true
		}
	}
	return false
}

// ErrPageNotFound is returned when the requested entry is not in the archive.
var ErrPageNotFound = errors.New("page not found")

type entryReadCloser struct {
	io.ReadCloser
	zip *zip.ReadCloser
}

func (e *entryReadCloser) Close() error {
	err := e.ReadCloser.Close()
	if cerr := e.zip.Close(); err == nil {
		err = cerr
	}
	return err
}

// OpenEntry opens one archive entry by its raw ZIP name. The returned reader
// keeps the archive open until Close.
func OpenEntry(p, rawName string) (io.ReadCloser, error) {
	zr, err := zip.OpenReader(p)
	if err != nil {
		return nil, err
	}
	for _, f := range zr.File {
		if f.Name != rawName || f.FileInfo().IsDir() {
			continue
		}
		if f.Flags&0x1 != 0 {
			_ = zr.Close()
			return nil, ErrEncrypted
		}
		rc, err := f.Open()
		if err != nil {
			_ = zr.Close()
			return nil, err
		}
		return &entryReadCloser{ReadCloser: rc, zip: zr}, nil
	}
	_ = zr.Close()
	return nil, ErrPageNotFound
}
