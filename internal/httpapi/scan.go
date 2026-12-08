package httpapi

import "net/http"

func (d Deps) startScan(w http.ResponseWriter, r *http.Request) {
	if !d.Scanner.Start(r.Context()) {
		writeError(w, http.StatusConflict, "scan_in_progress", "扫描正在进行")
		return
	}
	writeJSON(w, http.StatusAccepted, map[string]string{"state": "running"})
}

func (d Deps) scanStatus(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, d.Scanner.Status())
}
