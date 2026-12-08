package archive

import (
	"strings"
)

// NaturalLess reports whether a sorts before b using natural number ordering.
// Runs of ASCII digits compare by numeric value; other text compares
// case-insensitively.
func NaturalLess(a, b string) bool {
	ra, rb := []rune(a), []rune(b)
	i, j := 0, 0

	for i < len(ra) && j < len(rb) {
		if isASCIIDigit(ra[i]) && isASCIIDigit(rb[j]) {
			si, sj := i, j
			for i < len(ra) && isASCIIDigit(ra[i]) {
				i++
			}
			for j < len(rb) && isASCIIDigit(rb[j]) {
				j++
			}
			if c := compareNumeric(string(ra[si:i]), string(rb[sj:j])); c != 0 {
				return c < 0
			}
			continue
		}

		ca, cb := toLowerRune(ra[i]), toLowerRune(rb[j])
		if ca != cb {
			return ca < cb
		}
		i++
		j++
	}

	if i == len(ra) && j == len(rb) {
		return false
	}
	return i == len(ra)
}

func isASCIIDigit(r rune) bool { return r >= '0' && r <= '9' }

func toLowerRune(r rune) rune {
	if r >= 'A' && r <= 'Z' {
		return r + ('a' - 'A')
	}
	return r
}

func compareNumeric(a, b string) int {
	a = strings.TrimLeft(a, "0")
	b = strings.TrimLeft(b, "0")
	if len(a) != len(b) {
		if len(a) < len(b) {
			return -1
		}
		return 1
	}
	return strings.Compare(a, b)
}
