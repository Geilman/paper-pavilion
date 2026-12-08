package library

import "testing"

func TestParseFilename(t *testing.T) {
	cases := []struct{ in, author, title string }{
		{"[rokkaku yasosuke] 我要让你彻底融化（无码）.zip", "rokkaku yasosuke", "我要让你彻底融化（无码）"},
		{"【六角八十助】测试漫画.CBZ", "六角八十助", "测试漫画"},
		{"[作者] [社团] 标题.zip", "作者", "标题"},
		{"没有作者.zip", "未知作者", "没有作者"},
		{"[作者]标题.zip", "作者", "标题"},
		{"[ 作者 ]  标题 .zip", "作者", "标题"},
		{"[作者].zip", "作者", "[作者]"},
		{"[]标题.zip", "未知作者", "标题"},
		{"[作者 标题.zip", "未知作者", "[作者 标题"},
		{"", "未知作者", ""},
	}
	for _, c := range cases {
		got := ParseFilename(c.in)
		if got.Author != c.author || got.Title != c.title {
			t.Errorf("ParseFilename(%q) = %+v, want author=%q title=%q", c.in, got, c.author, c.title)
		}
	}
}

func TestParseVersion(t *testing.T) {
	if ParseVersion != 1 {
		t.Fatalf("ParseVersion = %d, want 1", ParseVersion)
	}
}
