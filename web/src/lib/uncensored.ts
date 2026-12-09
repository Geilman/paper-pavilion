export function hasUncensoredMark(title: string): boolean {
  return title.includes("无修正") || title.includes("無修正")
}
