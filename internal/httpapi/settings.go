package httpapi

import (
	"net/http"
	"strings"

	"paper-pavilion/internal/library"
)

type readerSettingsDTO struct {
	Direction             string `json:"direction"`
	DoublePageCoverSingle bool   `json:"doublePageCoverSingle"`
}

func readerSettingsFrom(d library.Data) readerSettingsDTO {
	dir := d.Defaults.ReadingDirection
	if dir != "rtl" && dir != "ltr" {
		dir = "ltr"
	}
	coverSingle := true
	if d.Defaults.DoublePageCoverSingle != nil {
		coverSingle = *d.Defaults.DoublePageCoverSingle
	}
	return readerSettingsDTO{
		Direction:             dir,
		DoublePageCoverSingle: coverSingle,
	}
}

func (d Deps) getReaderSettings(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, readerSettingsFrom(d.Library.Snapshot()))
}

func (d Deps) putReaderSettings(w http.ResponseWriter, r *http.Request) {
	var patch struct {
		Direction             *string `json:"direction"`
		DoublePageCoverSingle *bool   `json:"doublePageCoverSingle"`
	}
	if !decodeJSON(w, r, &patch) {
		return
	}
	if patch.Direction != nil {
		dir := strings.TrimSpace(*patch.Direction)
		if dir != "rtl" && dir != "ltr" {
			writeError(w, http.StatusBadRequest, "bad_request", "阅读方向必须是 rtl 或 ltr")
			return
		}
	}
	if patch.Direction == nil && patch.DoublePageCoverSingle == nil {
		writeError(w, http.StatusBadRequest, "bad_request", "没有需要更新的阅读设置")
		return
	}
	if err := d.Library.UpdateDefaults(func(defaults *library.Defaults) {
		if patch.Direction != nil {
			defaults.ReadingDirection = strings.TrimSpace(*patch.Direction)
		}
		if patch.DoublePageCoverSingle != nil {
			v := *patch.DoublePageCoverSingle
			defaults.DoublePageCoverSingle = &v
		}
	}); err != nil {
		d.writeLibraryError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, readerSettingsFrom(d.Library.Snapshot()))
}
