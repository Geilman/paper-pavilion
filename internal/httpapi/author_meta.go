package httpapi

import (
	"errors"
	"net/http"
	"os"
	"strings"
)

type authorPatch struct {
	EnglishName  *string   `json:"englishName"`
	JapaneseName *string   `json:"japaneseName"`
	Aliases      *[]string `json:"aliases"`
}

func (d Deps) updateAuthor(w http.ResponseWriter, r *http.Request) {
	name, err := authorNameParam(r)
	if err != nil {
		writeError(w, http.StatusBadRequest, "bad_request", "作者名称无效")
		return
	}
	if name == "" {
		writeError(w, http.StatusBadRequest, "bad_request", "作者名称不能为空")
		return
	}
	snapshot := d.Library.Snapshot()
	canonical := snapshot.CanonicalAuthor(name)
	if _, err := d.loadAuthorDetail(r.Context(), canonical); err != nil {
		if errors.Is(err, errAuthorNotFound) {
			writeError(w, http.StatusNotFound, "author_not_found", "作者不存在")
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}

	var patch authorPatch
	if !decodeJSON(w, r, &patch) {
		return
	}
	info := snapshot.Authors[canonical]
	if patch.EnglishName != nil {
		info.EnglishName = strings.TrimSpace(*patch.EnglishName)
	}
	if patch.JapaneseName != nil {
		info.JapaneseName = strings.TrimSpace(*patch.JapaneseName)
	}
	if patch.Aliases != nil {
		info.Aliases = normalizeTags(*patch.Aliases)
	}
	if err := d.Library.UpdateAuthor(canonical, info); err != nil {
		if errors.Is(err, os.ErrPermission) {
			d.writeLibraryError(w, err)
			return
		}
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	updated, err := d.loadAuthorDetail(r.Context(), canonical)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal_error", err.Error())
		return
	}
	writeJSON(w, http.StatusOK, updated)
}
