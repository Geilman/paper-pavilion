import { useMemo, useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { ApiError, fetchBooks, type Book } from "../api/client"
import BookCard, { RatingStars } from "../components/BookCard"
import {
  ALL_FILTER,
  EMPTY_BOOK_FILTERS,
  DEFAULT_BOOK_SORT,
  authorOptions,
  filterAndSortBooks,
  hasActiveFilters,
  nextSort,
  tagOptions,
  type BookFilters,
  type BookSort,
  type SortKey,
  type RatingFilter,
} from "../lib/bookTable"
import {
  readAllBooksView,
  saveAllBooksView,
  type AllBooksView,
} from "../lib/prefs"
import { formatBytes, formatDate } from "../lib/utils"

const GRID_SKELETON_COUNT = 12
const LIST_SKELETON_COUNT = 8

const FILTER_CLASS =
  "max-w-[7.5rem] rounded border border-ink/15 bg-paper/70 px-1 py-0.5 text-[10px] text-ink-soft outline-none transition focus:border-ink/40 dark:bg-paper-deep/70"

const RATING_FILTERS: { value: RatingFilter; label: string }[] = [
  { value: "all", label: "全部评分" },
  { value: "unrated", label: "未评分" },
  { value: 5, label: "≥5 星" },
  { value: 4, label: "≥4 星" },
  { value: 3, label: "≥3 星" },
  { value: 2, label: "≥2 星" },
  { value: 1, label: "≥1 星" },
]

export default function AllBooks() {
  const booksQuery = useQuery({ queryKey: ["books"], queryFn: fetchBooks })
  const books = useMemo(
    () => (booksQuery.data ?? []).filter((book) => !book.missing),
    [booksQuery.data],
  )
  const [view, setView] = useState<AllBooksView>(readAllBooksView)
  const [sort, setSort] = useState<BookSort>(DEFAULT_BOOK_SORT)
  const [filters, setFilters] = useState<BookFilters>(EMPTY_BOOK_FILTERS)

  const filteredBooks = useMemo(
    () => filterAndSortBooks(books, filters, sort),
    [books, filters, sort],
  )
  const authors = useMemo(() => authorOptions(books), [books])
  const tags = useMemo(() => tagOptions(books), [books])
  const filtersActive = hasActiveFilters(filters)

  const changeView = (next: AllBooksView) => {
    setView(next)
    saveAllBooksView(next)
    if (next === "grid") setFilters(EMPTY_BOOK_FILTERS)
  }

  const changeSort = (key: SortKey) => setSort((current) => nextSort(current, key))

  const clearFilters = () => setFilters(EMPTY_BOOK_FILTERS)

  const countLabel = booksQuery.isLoading
    ? "正在读取书库…"
    : filtersActive
      ? `共 ${filteredBooks.length} / ${books.length} 部漫画`
      : `共 ${books.length} 部漫画`

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-wide">全部漫画</h1>
          <p className="mt-1 text-sm text-ink-soft">{countLabel}</p>
        </div>
        <ViewToggle value={view} onChange={changeView} />
      </header>

      {booksQuery.isError ? (
        <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-12 text-center">
          <p className="text-sm text-ink-soft">
            {booksQuery.error instanceof ApiError ? booksQuery.error.message : "书库加载失败"}
          </p>
          <button
            type="button"
            onClick={() => void booksQuery.refetch()}
            className="mt-4 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
          >
            重试
          </button>
        </div>
      ) : booksQuery.isLoading ? (
        view === "list" ? (
          <ListSkeleton />
        ) : (
          <GridSkeleton />
        )
      ) : books.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/20 bg-paper-deep/40 px-6 py-16 text-center text-sm text-ink-soft">
          书库还没有漫画，先去书架扫描吧。
        </p>
      ) : view === "list" ? (
        <BookTable
          books={filteredBooks}
          authors={authors}
          tags={tags}
          filters={filters}
          sort={sort}
          onFilterChange={setFilters}
          onSort={changeSort}
          onClearFilters={clearFilters}
        />
      ) : (
        <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {books.map((book) => (
            <BookCard key={book.id} book={book} />
          ))}
        </div>
      )}
    </div>
  )
}

function ViewToggle({
  value,
  onChange,
}: {
  value: AllBooksView
  onChange: (view: AllBooksView) => void
}) {
  return (
    <div
      role="group"
      aria-label="视图方式"
      className="flex items-center gap-0.5 rounded-full border border-ink/15 bg-paper-deep/40 p-0.5"
    >
      <ViewButton active={value === "grid"} label="封面" onClick={() => onChange("grid")}>
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          aria-hidden="true"
        >
          <rect x="4" y="4" width="6" height="6" rx="1" />
          <rect x="14" y="4" width="6" height="6" rx="1" />
          <rect x="4" y="14" width="6" height="6" rx="1" />
          <rect x="14" y="14" width="6" height="6" rx="1" />
        </svg>
      </ViewButton>
      <ViewButton active={value === "list"} label="列表" onClick={() => onChange("list")}>
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M4 6h.01M4 12h.01M4 18h.01M9 6h11M9 12h11M9 18h11" />
        </svg>
      </ViewButton>
    </div>
  )
}

function ViewButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean
  label: string
  onClick: () => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition ${
        active ? "bg-ink text-paper" : "text-ink-soft hover:bg-ink/5 hover:text-ink"
      }`}
    >
      {children}
      {label}
    </button>
  )
}

function BookTable({
  books,
  authors,
  tags,
  filters,
  sort,
  onFilterChange,
  onSort,
  onClearFilters,
}: {
  books: Book[]
  authors: ReturnType<typeof authorOptions>
  tags: ReturnType<typeof tagOptions>
  filters: BookFilters
  sort: BookSort
  onFilterChange: (filters: BookFilters) => void
  onSort: (key: SortKey) => void
  onClearFilters: () => void
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-ink/10 bg-white/30 dark:border-white/10 dark:bg-white/5">
      <table
        className="w-full min-w-[780px] border-collapse text-left text-sm"
        aria-label="全部漫画列表"
      >
        <thead className="bg-paper-deep/40 text-xs text-ink-soft">
          <tr>
            <SortHeader
              label="标题"
              column="title"
              sort={sort}
              onSort={onSort}
              className="w-[27%]"
            />
            <SortHeader label="作者" column="author" sort={sort} onSort={onSort} className="w-[20%]">
              <select
                aria-label="筛选作者"
                value={filters.author}
                onChange={(event) =>
                  onFilterChange({ ...filters, author: event.target.value })
                }
                className={FILTER_CLASS}
              >
                <option value={ALL_FILTER}>全部作者</option>
                {authors.map((author) => (
                  <option key={author.value} value={author.value}>
                    {author.label} ({author.count})
                  </option>
                ))}
              </select>
            </SortHeader>
            <PlainHeader label="标签" className="w-[19%]">
              <select
                aria-label="筛选标签"
                value={filters.tag}
                onChange={(event) => onFilterChange({ ...filters, tag: event.target.value })}
                className={FILTER_CLASS}
              >
                <option value={ALL_FILTER}>全部标签</option>
                {tags.map((tag) => (
                  <option key={tag.value} value={tag.value}>
                    {tag.label} ({tag.count})
                  </option>
                ))}
              </select>
            </PlainHeader>
            <SortHeader
              label="评分"
              column="rating"
              sort={sort}
              onSort={onSort}
              className="w-[13%]"
            >
              <select
                aria-label="筛选评分"
                value={filters.rating}
                onChange={(event) =>
                  onFilterChange({
                    ...filters,
                    rating: parseRatingFilter(event.target.value),
                  })
                }
                className={FILTER_CLASS}
              >
                {RATING_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </SortHeader>
            <SortHeader label="页数" column="pageCount" sort={sort} onSort={onSort} />
            <SortHeader label="收录日期" column="addedAt" sort={sort} onSort={onSort} />
            <SortHeader label="大小" column="size" sort={sort} onSort={onSort} />
          </tr>
        </thead>
        <tbody>
          {books.length === 0 ? (
            <tr className="border-t border-ink/10 dark:border-white/10">
              <td colSpan={7} className="px-4 py-14 text-center">
                <p className="text-sm text-ink-soft">没有符合条件的漫画</p>
                <button
                  type="button"
                  onClick={onClearFilters}
                  className="mt-4 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
                >
                  清除筛选
                </button>
              </td>
            </tr>
          ) : (
            books.map((book) => <BookRow key={book.id} book={book} />)
          )}
        </tbody>
      </table>
    </div>
  )
}

function parseRatingFilter(value: string): RatingFilter {
  if (value === "all" || value === "unrated") return value
  const rating = Number(value)
  return rating === 1 || rating === 2 || rating === 3 || rating === 4 || rating === 5
    ? rating
    : "all"
}

function ariaSort(column: SortKey, sort: BookSort): "ascending" | "descending" | "none" {
  if (sort.key !== column) return "none"
  return sort.direction === "asc" ? "ascending" : "descending"
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className = "",
  children,
}: {
  label: string
  column: SortKey
  sort: BookSort
  onSort: (key: SortKey) => void
  className?: string
  children?: ReactNode
}) {
  return (
    <th
      scope="col"
      aria-sort={ariaSort(column, sort)}
      className={`px-3 py-2.5 font-medium ${className}`}
    >
      <div className="flex items-center gap-1.5">
        <SortButton label={label} column={column} sort={sort} onSort={onSort} />
        {children}
      </div>
    </th>
  )
}

function PlainHeader({
  label,
  className = "",
  children,
}: {
  label: string
  className?: string
  children?: ReactNode
}) {
  return (
    <th scope="col" className={`px-3 py-2.5 font-medium ${className}`}>
      <div className="flex items-center gap-1.5">
        <span>{label}</span>
        {children}
      </div>
    </th>
  )
}

function SortButton({
  label,
  column,
  sort,
  onSort,
}: {
  label: string
  column: SortKey
  sort: BookSort
  onSort: (key: SortKey) => void
}) {
  const active = sort.key === column
  return (
    <button
      type="button"
      onClick={() => onSort(column)}
      aria-label={`按${label}排序`}
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-sm py-0.5 transition hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-ink/40"
    >
      {label}
      <span aria-hidden="true" className="text-[9px] text-ink-soft/70">
        {active ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
      </span>
    </button>
  )
}

function BookRow({ book }: { book: Book }) {
  const label = book.title || book.filename || "未命名"
  return (
    <tr className="border-t border-ink/10 transition hover:bg-ink/5 dark:border-white/10">
      <th scope="row" className="max-w-0 px-3 py-2.5 text-left font-medium">
        <Link
          to={`/books/${book.id}`}
          title={`${label} · ${book.filename}`}
          className="block truncate font-medium hover:underline"
        >
          {book.title || "未命名"}
        </Link>
      </th>
      <td className="px-3 py-2.5 text-ink-soft">
        <span className="block max-w-[10rem] truncate">{book.author || "未知作者"}</span>
      </td>
      <td className="px-3 py-2.5">
        <div
          className="flex max-w-[15rem] flex-wrap items-center gap-1"
          title={book.tags.length > 0 ? book.tags.join("、") : "暂无标签"}
        >
          {book.tags.length === 0 ? (
            <span className="text-ink-soft/60">—</span>
          ) : (
            <>
              {book.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] text-ink-soft ring-1 ring-ink/10"
                >
                  {tag}
                </span>
              ))}
              {book.tags.length > 3 && (
                <span className="text-[10px] text-ink-soft/70">+{book.tags.length - 3}</span>
              )}
            </>
          )}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5">
        <div className="flex items-center gap-1.5">
          <RatingStars rating={book.rating} />
          <span className="text-xs tabular-nums text-ink-soft">
            {book.rating > 0 ? book.rating : "—"}
          </span>
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft">
        {book.pageCount} 页
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft">
        {formatDate(book.addedAt)}
      </td>
      <td className="whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft">
        {formatBytes(book.size)}
      </td>
    </tr>
  )
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
      {Array.from({ length: GRID_SKELETON_COUNT }, (_, index) => (
        <div key={index} className="space-y-2">
          <div className="aspect-[3/4] animate-pulse rounded-xl bg-paper-deep/70" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-paper-deep/70" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-paper-deep/50" />
        </div>
      ))}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="overflow-hidden rounded-xl border border-ink/10 bg-white/30 dark:border-white/10 dark:bg-white/5">
      <div className="flex animate-pulse items-center gap-4 border-b border-ink/10 bg-paper-deep/40 px-3 py-2.5 dark:border-white/10">
        <div className="h-3 w-24 rounded bg-paper-deep/70" />
        <div className="h-3 w-20 rounded bg-paper-deep/60" />
        <div className="h-3 w-20 rounded bg-paper-deep/60" />
        <div className="h-3 w-16 rounded bg-paper-deep/50" />
      </div>
      {Array.from({ length: LIST_SKELETON_COUNT }, (_, index) => (
        <div
          key={index}
          className="flex animate-pulse items-center gap-4 border-b border-ink/10 px-3 py-3 last:border-0 dark:border-white/10"
        >
          <div className="h-3.5 w-1/4 rounded bg-paper-deep/70" />
          <div className="h-3 w-1/6 rounded bg-paper-deep/50" />
          <div className="h-3 w-1/5 rounded bg-paper-deep/40" />
          <div className="h-3 w-16 rounded bg-paper-deep/40" />
        </div>
      ))}
    </div>
  )
}
