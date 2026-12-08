export type FitMode = "page" | "width" | "height" | "original"

export function clampPage(page: number, total: number): number {
  if (total <= 0) return 0
  if (!Number.isFinite(page)) return 0
  return Math.max(0, Math.min(total - 1, Math.trunc(page)))
}

/** First page shown in the spread containing page. */
export function spreadStart(page: number, total: number, double: boolean, coverSingle: boolean): number {
  const p = clampPage(page, total)
  if (!double) return p
  if (coverSingle) {
    if (p === 0) return 0
    return p % 2 === 1 ? p : p - 1
  }
  return p % 2 === 0 ? p : p - 1
}

/** Pages visible together for the spread containing page. */
export function spreadPages(page: number, total: number, double: boolean, coverSingle: boolean): number[] {
  const start = spreadStart(page, total, double, coverSingle)
  if (!double || start + 1 >= total) return [start]
  if (coverSingle && start === 0) return [0]
  return [start, start + 1]
}

export function nextPage(page: number, total: number, double: boolean, coverSingle: boolean): number {
  if (total <= 0) return 0
  const spread = spreadPages(page, total, double, coverSingle)
  const last = spread[spread.length - 1]
  if (last >= total - 1) return last
  return spreadStart(last + 1, total, double, coverSingle)
}

export function prevPage(page: number, total: number, double: boolean, coverSingle: boolean): number {
  const spread = spreadPages(page, total, double, coverSingle)
  const first = spread[0]
  if (first <= 0) return 0
  return spreadStart(first - 1, total, double, coverSingle)
}

export function pageLabel(page: number, total: number, double: boolean, coverSingle: boolean): string {
  const spread = spreadPages(page, total, double, coverSingle)
  if (spread.length === 1) return `${spread[0] + 1}`
  return `${spread[0] + 1}–${spread[spread.length - 1] + 1}`
}

export function pageFromName(
  pages: { index: number; name: string }[],
  name: string | undefined,
): number | null {
  if (!name) return null
  const found = pages.find((page) => page.name === name)
  return found ? found.index : null
}

export const FIT_LABELS: Record<FitMode, string> = {
  page: "整页",
  width: "适宽",
  height: "适高",
  original: "原始",
}

export const FIT_ORDER: FitMode[] = ["page", "width", "height", "original"]

export function nextFit(fit: FitMode): FitMode {
  const i = FIT_ORDER.indexOf(fit)
  return FIT_ORDER[(i + 1) % FIT_ORDER.length]
}
