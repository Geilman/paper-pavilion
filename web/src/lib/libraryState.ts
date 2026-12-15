import {
  ALL_FILTER,
  DEFAULT_BOOK_SORT,
  EMPTY_BOOK_FILTERS,
  type BookFilters,
  type BookSort,
  type RatingFilter,
  type SortKey,
} from "./bookTable"
import { DEFAULT_GROUP_SORT, type GroupSort, type GroupSortKey } from "./bookGroups"
import type { AllBooksView, LibraryPaging } from "./prefs"

export const LIBRARY_SNAPSHOT_KEY = "paper-pavilion:library-snapshot"

export type LibrarySnapshot = {
  query: string
  view: AllBooksView
  paging: LibraryPaging
  filters: BookFilters
  sort: BookSort
  groupSort: GroupSort
  page: number
  scrollY: number
}

const SORT_KEYS: readonly SortKey[] = [
  "title",
  "author",
  "rating",
  "pageCount",
  "addedAt",
  "size",
]
const RATING_FILTERS: readonly RatingFilter[] = ["all", "unrated", 1, 2, 3, 4, 5]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function parseFilters(value: unknown): BookFilters | null {
  if (!isRecord(value)) return null
  const { author, tag, series, language, rating, incomplete } = value
  if (
    typeof author !== "string" ||
    typeof tag !== "string" ||
    typeof series !== "string" ||
    typeof language !== "string" ||
    !RATING_FILTERS.includes(rating as RatingFilter) ||
    typeof incomplete !== "boolean"
  ) {
    return null
  }
  return {
    author: author || ALL_FILTER,
    tag: tag || ALL_FILTER,
    series: series || ALL_FILTER,
    language: language || ALL_FILTER,
    rating: rating as RatingFilter,
    incomplete,
  }
}

function parseSort(value: unknown): BookSort | null {
  if (!isRecord(value)) return null
  const { key, direction } = value
  if (!SORT_KEYS.includes(key as SortKey)) return null
  if (direction !== "asc" && direction !== "desc") return null
  return { key: key as SortKey, direction }
}

function parseGroupSort(value: unknown): GroupSort | null {
  if (!isRecord(value)) return null
  const { key, direction } = value
  if (key !== "average" && key !== "count") return null
  if (direction !== "asc" && direction !== "desc") return null
  return { key: key as GroupSortKey, direction }
}

export function parseLibrarySnapshot(raw: string | null | undefined): LibrarySnapshot | null {
  if (!raw) return null
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(data)) return null
  const { query, view, paging, page, scrollY } = data
  if (typeof query !== "string") return null
  if (view !== "grid" && view !== "group" && view !== "list") return null
  if (paging !== "infinite" && paging !== "paged") return null
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1) return null
  if (typeof scrollY !== "number" || !Number.isFinite(scrollY) || scrollY < 0) return null
  const filters = parseFilters(data.filters)
  const sort = parseSort(data.sort)
  const groupSort = parseGroupSort(data.groupSort)
  if (!filters || !sort || !groupSort) return null
  return { query, view, paging, filters, sort, groupSort, page, scrollY }
}

export function defaultLibrarySnapshot(
  query: string,
  view: AllBooksView,
  paging: LibraryPaging,
): LibrarySnapshot {
  return {
    query,
    view,
    paging,
    filters: EMPTY_BOOK_FILTERS,
    sort: DEFAULT_BOOK_SORT,
    groupSort: DEFAULT_GROUP_SORT,
    page: 1,
    scrollY: 0,
  }
}

export function readLibrarySnapshot(): LibrarySnapshot | null {
  try {
    return parseLibrarySnapshot(window.sessionStorage.getItem(LIBRARY_SNAPSHOT_KEY))
  } catch {
    return null
  }
}

export function saveLibrarySnapshot(snapshot: LibrarySnapshot) {
  try {
    window.sessionStorage.setItem(LIBRARY_SNAPSHOT_KEY, JSON.stringify(snapshot))
  } catch {
    // Persisting is best-effort; navigation still works without scroll restore.
  }
}
