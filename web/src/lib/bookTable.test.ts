import { describe, expect, it } from "vitest"
import type { Book } from "../api/client"
import {
  ALL_FILTER,
  DEFAULT_BOOK_SORT,
  EMPTY_BOOK_FILTERS,
  authorOptions,
  filterAndSortBooks,
  filterBooks,
  hasActiveFilters,
  matchesBookQuery,
  nextSort,
  sortBooks,
  tagOptions,
  topAuthorOptions,
} from "./bookTable"

function book(overrides: Partial<Book>): Book {
  return {
    id: 1,
    filename: "book.zip",
    title: "标题",
    englishTitle: "",
    titleOverride: "",
    language: "",
    author: "",
    authorOverride: "",
    tags: [],
    rating: 0,
    series: "",
    volume: "",
    summary: "",
    uncensored: false,
    note: "",
    pageCount: 10,
    direction: "rtl",
    directionOverride: "",
    doublePageCoverSingle: false,
    size: 1024,
    mtime: 0,
    addedAt: "2026-01-01T00:00:00Z",
    missing: false,
    ...overrides,
  }
}

const books = [
  book({
    id: 1,
    title: "同名",
    author: "六角康",
    tags: ["科幻", "机甲"],
    rating: 5,
    language: "zh",
    series: "星际系列",
    pageCount: 120,
    size: 900,
    addedAt: "2026-01-02T00:00:00Z",
  }),
  book({
    id: 2,
    title: "同名",
    author: "空山",
    tags: ["治愈"],
    rating: 0,
    language: "ja",
    pageCount: 50,
    size: 300,
    addedAt: "2026-01-03T00:00:00Z",
  }),
  book({
    id: 3,
    title: "另一本",
    author: "六角康",
    tags: ["科幻", "短篇"],
    rating: 3,
    series: "星际系列",
    pageCount: 80,
    size: 600,
    addedAt: "2026-01-01T00:00:00Z",
  }),
]

describe("sortBooks", () => {
  it("sorts by added date descending and ascending", () => {
    expect(sortBooks(books, { key: "addedAt", direction: "desc" }).map((b) => b.id)).toEqual([
      2, 1, 3,
    ])
    expect(sortBooks(books, { key: "addedAt", direction: "asc" }).map((b) => b.id)).toEqual([
      3, 1, 2,
    ])
  })

  it("sorts ratings and page counts numerically", () => {
    expect(sortBooks(books, { key: "rating", direction: "desc" }).map((b) => b.id)).toEqual([
      1, 3, 2,
    ])
    expect(sortBooks(books, { key: "pageCount", direction: "asc" }).map((b) => b.id)).toEqual([
      2, 3, 1,
    ])
  })

  it("keeps equal rows in original order in both directions", () => {
    const equalTitles = [
      book({ id: 1, title: "同名" }),
      book({ id: 2, title: "同名" }),
      book({ id: 3, title: "同名" }),
    ]
    expect(sortBooks(equalTitles, { key: "title", direction: "asc" }).map((b) => b.id)).toEqual([
      1, 2, 3,
    ])
    expect(sortBooks(equalTitles, { key: "title", direction: "desc" }).map((b) => b.id)).toEqual([
      1, 2, 3,
    ])
  })

  it("falls back to original order for invalid dates", () => {
    const invalid = [
      book({ id: 1, addedAt: "not-a-date" }),
      book({ id: 2, addedAt: "not-a-date" }),
    ]
    expect(sortBooks(invalid, { key: "addedAt", direction: "desc" }).map((b) => b.id)).toEqual([
      1, 2,
    ])
  })
})

describe("filterBooks", () => {
  it("filters by author and tag", () => {
    expect(filterBooks(books, { ...EMPTY_BOOK_FILTERS, author: "六角康" }).map((b) => b.id)).toEqual([
      1, 3,
    ])
    expect(filterBooks(books, { ...EMPTY_BOOK_FILTERS, tag: "科幻" }).map((b) => b.id)).toEqual([
      1, 3,
    ])
  })

  it("filters by language and unset language", () => {
    expect(
      filterBooks(books, { ...EMPTY_BOOK_FILTERS, language: "zh" }).map((b) => b.id),
    ).toEqual([1])
    expect(
      filterBooks(books, { ...EMPTY_BOOK_FILTERS, language: "unset" }).map((b) => b.id),
    ).toEqual([3])
  })

  it("filters by unrated and minimum rating", () => {
    expect(filterBooks(books, { ...EMPTY_BOOK_FILTERS, rating: "unrated" }).map((b) => b.id)).toEqual([
      2,
    ])
    expect(filterBooks(books, { ...EMPTY_BOOK_FILTERS, rating: 3 }).map((b) => b.id)).toEqual([
      1, 3,
    ])
  })

  it("combines author, tag, and rating filters", () => {
    expect(
      filterBooks(books, {
        ...EMPTY_BOOK_FILTERS,
        author: "六角康",
        tag: "科幻",
        rating: 3,
      }).map((b) => b.id),
    ).toEqual([1, 3])
    expect(
      filterBooks(books, {
        ...EMPTY_BOOK_FILTERS,
        author: "空山",
        tag: "科幻",
        rating: "all",
      }),
    ).toEqual([])
  })

  it("filters by series and metadata completeness", () => {
    expect(
      filterBooks(books, { ...EMPTY_BOOK_FILTERS, series: "星际系列" }).map((b) => b.id),
    ).toEqual([1, 3])
    expect(
      filterBooks(books, { ...EMPTY_BOOK_FILTERS, incomplete: true }).map((b) => b.id),
    ).toEqual([2])
    expect(hasActiveFilters({ ...EMPTY_BOOK_FILTERS, incomplete: true })).toBe(true)
  })

  it("sorts after filtering", () => {
    expect(
      filterAndSortBooks(
        books,
        { ...EMPTY_BOOK_FILTERS, author: "六角康" },
        { key: "rating", direction: "asc" },
      ).map((b) => b.id),
    ).toEqual([3, 1])
  })
})

describe("header helpers", () => {
  it("builds author and tag options with counts", () => {
    expect(authorOptions(books)).toEqual([
      { value: "空山", label: "空山", count: 1 },
      { value: "六角康", label: "六角康", count: 2 },
    ])
    const tags = tagOptions(books)
    expect(tags).toHaveLength(4)
    expect(tags.find((tag) => tag.value === "科幻")?.count).toBe(2)
    expect(tags.find((tag) => tag.value === "短篇")?.count).toBe(1)
  })

  it("returns the busiest authors first for quick chips", () => {
    expect(topAuthorOptions(books, 1)).toEqual([
      { value: "六角康", label: "六角康", count: 2 },
    ])
    expect(topAuthorOptions(books).map((author) => author.value)).toEqual([
      "六角康",
      "空山",
    ])
  })

  it("matches search in title, filename, author, and tags", () => {
    expect(matchesBookQuery(books[0], "同名")).toBe(true)
    expect(matchesBookQuery(books[0], "六角")).toBe(true)
    expect(matchesBookQuery(books[0], "机甲")).toBe(true)
    expect(matchesBookQuery({ ...books[0], filename: "AnotherVol.zip" }, "another")).toBe(true)
    expect(matchesBookQuery(books[0], "空山")).toBe(false)
    expect(matchesBookQuery(books[0], "  ")).toBe(true)
    expect(
      matchesBookQuery({ ...books[0], summary: "月面列车上的悬疑故事" }, "月面列车"),
    ).toBe(true)
    expect(
      matchesBookQuery({ ...books[0], englishTitle: "Star Express" }, "star express"),
    ).toBe(true)
  })

  it("labels unknown authors", () => {
    expect(authorOptions([book({ author: "" })])).toEqual([
      { value: "", label: "未知作者", count: 1 },
    ])
  })

  it("toggles direction for the same column and uses per-column defaults", () => {
    expect(nextSort(DEFAULT_BOOK_SORT, "addedAt")).toEqual({
      key: "addedAt",
      direction: "asc",
    })
    expect(nextSort(DEFAULT_BOOK_SORT, "title")).toEqual({
      key: "title",
      direction: "asc",
    })
    expect(nextSort(DEFAULT_BOOK_SORT, "rating")).toEqual({
      key: "rating",
      direction: "desc",
    })
  })

  it("detects active filters", () => {
    expect(hasActiveFilters(EMPTY_BOOK_FILTERS)).toBe(false)
    expect(hasActiveFilters({ ...EMPTY_BOOK_FILTERS, author: "空山" })).toBe(true)
    expect(hasActiveFilters({ ...EMPTY_BOOK_FILTERS, tag: "科幻" })).toBe(true)
    expect(hasActiveFilters({ ...EMPTY_BOOK_FILTERS, rating: 1 })).toBe(true)
    expect(ALL_FILTER).toBe("__all__")
  })
})
