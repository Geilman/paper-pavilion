const GRADIENTS: ReadonlyArray<readonly [string, string]> = [
  ["#cbb692", "#a8885f"],
  ["#b9c2b4", "#8e9c8b"],
  ["#d3b2a3", "#b3836f"],
  ["#bfb7cc", "#9a90ad"],
  ["#c8b98f", "#a69363"],
  ["#a9bcc4", "#7f99a3"],
]

export function hashSeed(seed: string): number {
  let hash = 0
  for (const ch of seed) {
    hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0
  }
  return hash
}

export function gradientFor(seed: string): { from: string; to: string } {
  const [from, to] = GRADIENTS[hashSeed(seed) % GRADIENTS.length]
  return { from, to }
}

export function initialOf(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return "书"
  return Array.from(trimmed)[0].toUpperCase()
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / 1024 ** index
  const digits = index === 0 || value >= 10 ? 0 : 1
  return `${value.toFixed(digits)} ${units[index]}`
}

export function formatSizeMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB"
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB`
}

export function formatDate(value: string | number | undefined): string {
  if (value === undefined || value === "") return "—"
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date)
}

export function formatCompactDate(value: string | number | undefined): string {
  if (value === undefined || value === "") return "—"
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return `${String(date.getFullYear()).slice(-2)}-${date.getMonth() + 1}-${date.getDate()}`
}

export function formatDateTime(value: string | number | undefined): string {
  if (value === undefined || value === "") return "—"
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}
