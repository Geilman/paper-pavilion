// The server rewrites <base href> in index.html so one build can run at / or
// under BASE_PATH. Everything the app requests is derived from that base.
export function appBasePath(): string {
  const path = new URL(document.baseURI).pathname.replace(/\/+$/, "")
  return path || "/"
}

export function apiBase(): string {
  const base = appBasePath()
  return base === "/" ? "/api" : `${base}/api`
}
