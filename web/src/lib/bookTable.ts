import type { Book } from "../api/client"

export const ALL_FILTER = "__all__"

export type SortKey = "title" | "author" | "rating" | "pageCount" | "addedAt" | "size"
export type SortDirection = "asc" | "desc"

export type BookSort = {
  key: SortKey
  direction: SortDirection
}

export type RatingFilter = "all" | "unrated" | 1 | 2 | 3 | 4 | 5

export type BookFilters = {
  author: string
  tag: string
  series: string
  language: string
  rating: RatingFilter
  incomplete: boolean
}

export type BookOption = {
  value: string
  label: string
  count: number
}

export const DEFAULT_BOOK_SORT: BookSort = { key: "addedAt", direction: "desc" }

export const EMPTY_BOOK_FILTERS: BookFilters = {
  author: ALL_FILTER,
  tag: ALL_FILTER,
  series: ALL_FILTER,
  language: ALL_FILTER,
  rating: "all",
  incomplete: false,
}

export function defaultSortDirection(key: SortKey): SortDirection {
  return key === "title" || key === "author" ? "asc" : "desc"
}

export function nextSort(current: BookSort, key: SortKey): BookSort {
  if (current.key === key) {
    return { key, direction: current.direction === "asc" ? "desc" : "asc" }
  }
  return { key, direction: defaultSortDirection(key) }
}

export function hasActiveFilters(filters: BookFilters): boolean {
  return (
    filters.author !== ALL_FILTER ||
    filters.tag !== ALL_FILTER ||
    filters.series !== ALL_FILTER ||
    filters.language !== ALL_FILTER ||
    filters.rating !== "all" ||
    filters.incomplete
  )
}

export function matchesBookQuery(book: Book, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return true
  return [
    bookTitle(book),
    book.filename,
    book.author,
    book.englishTitle,
    book.series,
    book.volume,
    book.summary,
    ...book.tags,
  ]
    .join("\n")
    .toLocaleLowerCase()
    .includes(needle)
}

export function bookTitle(book: Book): string {
  return (book.title || book.filename || "").trim()
}

function compareText(left: string, right: string): number {
  return left.localeCompare(right, "zh-CN", {
    numeric: true,
    sensitivity: "base",
  })
}

function compareNumber(left: number, right: number): number {
  return left - right
}

function sortValue(book: Book, key: SortKey): string | number {
  switch (key) {
    case "title":
      return bookTitle(book)
    case "author":
      return book.author || ""
    case "rating":
      return Number(book.rating) || 0
    case "pageCount":
      return Number(book.pageCount) || 0
    case "addedAt": {
      const timestamp = Date.parse(book.addedAt)
      return Number.isNaN(timestamp) ? 0 : timestamp
    }
    case "size":
      return Number(book.size) || 0
  }
}

export function sortBooks(books: readonly Book[], sort: BookSort): Book[] {
  return books
    .map((book, index) => ({ book, index }))
    .sort((left, right) => {
      const leftValue = sortValue(left.book, sort.key)
      const rightValue = sortValue(right.book, sort.key)
      const primary =
        typeof leftValue === "string" && typeof rightValue === "string"
          ? compareText(leftValue, rightValue)
          : compareNumber(Number(leftValue), Number(rightValue))

      if (primary !== 0) {
        return sort.direction === "asc" ? primary : -primary
      }
      // Keep equal rows in their original order regardless of direction.
      return left.index - right.index
    })
    .map(({ book }) => book)
}

function matchesRating(rating: number, filter: RatingFilter): boolean {
  if (filter === "all") return true
  if (filter === "unrated") return rating <= 0
  return rating >= filter
}

export function metadataIncomplete(book: Book): boolean {
  return !book.author || book.author === "未知作者" || book.tags.length === 0 || book.rating <= 0
}

export function filterBooks(books: readonly Book[], filters: BookFilters): Book[] {
  return books.filter((book) => {
    const authorMatches =
      filters.author === ALL_FILTER || book.author === filters.author
    const tagMatches = filters.tag === ALL_FILTER || book.tags.includes(filters.tag)
    const seriesMatches =
      filters.series === ALL_FILTER || book.series === filters.series
    const languageMatches =
      filters.language === ALL_FILTER ||
      (filters.language === "unset" ? !book.language : book.language === filters.language)
    return (
      authorMatches &&
      tagMatches &&
      seriesMatches &&
      languageMatches &&
      (!filters.incomplete || metadataIncomplete(book)) &&
      matchesRating(book.rating, filters.rating)
    )
  })
}

export function filterAndSortBooks(
  books: readonly Book[],
  filters: BookFilters,
  sort: BookSort,
): Book[] {
  return sortBooks(filterBooks(books, filters), sort)
}

function optionsFromCounts(counts: Map<string, number>): BookOption[] {
  return [...counts.entries()]
    .map(([value, count]) => ({
      value,
      label: value || "未知作者",
      count,
    }))
    .sort((left, right) => compareText(left.label, right.label))
}

export function authorOptions(books: readonly Book[]): BookOption[] {
  const counts = new Map<string, number>()
  for (const book of books) {
    counts.set(book.author, (counts.get(book.author) ?? 0) + 1)
  }
  return optionsFromCounts(counts)
}

export function topAuthorOptionsFromOptions(
  authors: readonly BookOption[],
  limit = 4,
): BookOption[] {
  return [...authors]
    .sort(
      (left, right) =>
        right.count - left.count || compareText(left.label, right.label),
    )
    .slice(0, Math.max(0, limit))
}

export function topAuthorOptions(books: readonly Book[], limit = 4): BookOption[] {
  return topAuthorOptionsFromOptions(authorOptions(books), limit)
}

export function tagOptions(books: readonly Book[]): BookOption[] {
  const counts = new Map<string, number>()
  for (const book of books) {
    for (const tag of book.tags) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()]
    .map(([value, count]) => ({ value, label: value, count }))
    .sort((left, right) => compareText(left.label, right.label))
}
