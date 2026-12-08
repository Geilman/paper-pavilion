package library

import (
	"path/filepath"
	"strings"
)

const (
	// ParseVersion is bumped whenever filename parsing rules change.
	ParseVersion = 1
	// UnknownAuthor is used when no author group is present.
	UnknownAuthor = "未知作者"
)

// ParsedName is the author/title extracted from an archive filename.
type ParsedName struct {
	Author string
	Title  string
}

// ParseFilename extracts author and title from a comic archive filename.
// Leading [...] or 【...】 groups are consumed; the first is the author and
// later groups are discarded. The remaining text is the title.
func ParseFilename(filename string) ParsedName {
	base := strings.TrimSuffix(filename, filepath.Ext(filename))
	rest := strings.TrimSpace(base)

	author := ""
	seenAuthor := false
	for {
		if strings.HasPrefix(rest, "[") {
			end := strings.Index(rest, "]")
			if end < 0 {
				break
			}
			if !seenAuthor {
				author = strings.TrimSpace(rest[1:end])
				seenAuthor = true
			}
			rest = strings.TrimSpace(rest[end+1:])
			continue
		}
		if strings.HasPrefix(rest, "【") {
			end := strings.Index(rest, "】")
			if end < 0 {
				break
			}
			if !seenAuthor {
				author = strings.TrimSpace(strings.TrimPrefix(rest[:end], "【"))
				seenAuthor = true
			}
			rest = strings.TrimSpace(rest[end+len("】"):])
			continue
		}
		break
	}

	title := strings.TrimSpace(rest)
	if title == "" && strings.TrimSpace(base) != "" {
		title = strings.TrimSpace(base)
	}
	if author == "" {
		author = UnknownAuthor
	}
	return ParsedName{Author: author, Title: title}
}
