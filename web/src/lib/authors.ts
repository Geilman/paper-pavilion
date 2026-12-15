export function formatAuthorName(name: string): string {
  return name.replace(/(^|[^A-Za-z])([a-z])/g, (_match, prefix: string, letter: string) => (
    prefix + letter.toUpperCase()
  ))
}

export function encodeAuthorName(name: string): string {
  return encodeURIComponent(name || "未知作者").replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

export function authorPath(name: string): string {
  return `/authors/${encodeAuthorName(name)}`
}
