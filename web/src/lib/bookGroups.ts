import type { Book } from "../api/client"
import type { RatingFilter, SortDirection } from "./bookTable"

export type PreferenceLevel = "favorite" | "good" | "average" | "unrated"

export type AuthorGroup = {
  name: string
  books: Book[]
  count: number
  ratedCount: number
  average: number | null
  previews: Book[]
  preference: PreferenceLevel
}

export type SeriesGroup = AuthorGroup

export type GroupSortKey = "average" | "count"
export type GroupSort = {
  key: GroupSortKey
  direction: SortDirection
}

export const DEFAULT_GROUP_SORT: GroupSort = { key: "average", direction: "desc" }
export const GROUP_PREVIEW_LIMIT = 4

function authorName(book: Book): string {
  return book.author.trim() || "未知作者"
}

export function preferenceFor(average: number | null): PreferenceLevel {
  if (average === null) return "unrated"
  if (average >= 4) return "favorite"
  if (average >= 3) return "good"
  return "average"
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, "zh-CN", {
    numeric: true,
    sensitivity: "base",
  })
}

function addedAtValue(book: Book): number {
  const value = Date.parse(book.addedAt)
  return Number.isNaN(value) ? 0 : value
}

// Within a group, show the best-liked works first; unrated works fall back to recency.
function compareGroupBooks(left: Book, right: Book): number {
  const rating = (Number(right.rating) || 0) - (Number(left.rating) || 0)
  if (rating !== 0) return rating
  const added = addedAtValue(right) - addedAtValue(left)
  if (added !== 0) return added
  return left.id - right.id
}

function buildGroup(name: string, books: Book[]): AuthorGroup {
  const sorted = [...books].sort(compareGroupBooks)
  const rated = sorted.filter((book) => Number(book.rating) > 0)
  const average =
    rated.length > 0
      ? rated.reduce((sum, book) => sum + Number(book.rating), 0) / rated.length
      : null
  return {
    name,
    books: sorted,
    count: sorted.length,
    ratedCount: rated.length,
    average,
    previews: sorted.slice(0, GROUP_PREVIEW_LIMIT),
    preference: preferenceFor(average),
  }
}

function compareGroups(left: AuthorGroup, right: AuthorGroup, sort: GroupSort): number {
  const direction = sort.direction === "asc" ? 1 : -1
  if (sort.key === "count") {
    if (left.count !== right.count) return (left.count - right.count) * direction
  } else {
    // Unrated authors always sink, even when the rating direction flips.
    if (left.average === null && right.average !== null) return 1
    if (left.average !== null && right.average === null) return -1
    if (left.average !== null && right.average !== null && left.average !== right.average) {
      return (left.average - right.average) * direction
    }
  }

  if (left.count !== right.count) return right.count - left.count
  if (left.average !== null && right.average !== null && left.average !== right.average) {
    return right.average - left.average
  }
  if (left.average === null && right.average !== null) return 1
  if (left.average !== null && right.average === null) return -1
  return compareText(left.name, right.name)
}

function buildGroups(
  books: readonly Book[],
  nameOf: (book: Book) => string,
  sort: GroupSort,
): AuthorGroup[] {
  const grouped = new Map<string, Book[]>()
  for (const book of books) {
    const name = nameOf(book)
    const group = grouped.get(name)
    if (group) group.push(book)
    else grouped.set(name, [book])
  }
  return [...grouped.entries()]
    .map(([name, groupBooks]) => buildGroup(name, groupBooks))
    .sort((left, right) => compareGroups(left, right, sort))
}

export function buildAuthorGroups(
  books: readonly Book[],
  sort: GroupSort = DEFAULT_GROUP_SORT,
): AuthorGroup[] {
  return buildGroups(books, authorName, sort)
}

export function matchesAverageRating(average: number | null, filter: RatingFilter): boolean {
  if (filter === "all") return true
  if (filter === "unrated") return average === null
  return average !== null && average >= filter
}

export function buildSeriesGroups(
  books: readonly Book[],
  sort: GroupSort = DEFAULT_GROUP_SORT,
): SeriesGroup[] {
  return buildGroups(
    books,
    (book) => book.series.trim() || "未归类",
    sort,
  )
}
