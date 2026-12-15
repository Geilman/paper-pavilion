import type { LibraryPaging } from "./prefs"

export type ListSlice = {
  pageCount: number
  safePage: number
  start: number
  end: number
  hasMore: boolean
}

export function chunkSlice(
  total: number,
  pageSize: number,
  requestedPage: number,
  paging: LibraryPaging,
): ListSlice {
  const count = Math.max(0, Math.floor(total))
  const size = Math.max(1, Math.floor(pageSize))
  const pageCount = Math.max(1, Math.ceil(count / size))
  const safePage = Math.max(1, Math.min(pageCount, Math.floor(requestedPage) || 1))
  const end = Math.min(count, safePage * size)
  const start = paging === "infinite" ? 0 : (safePage - 1) * size
  return { pageCount, safePage, start, end, hasMore: safePage < pageCount }
}
