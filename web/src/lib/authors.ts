export function authorPath(name: string): string {
  return `/authors/${encodeURIComponent(name || "未知作者")}`
}
