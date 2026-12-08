import { useState, type ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import { ApiError, coverUrl, fetchBooks, type Book } from "../api/client"
import BookCard, { RatingStars } from "../components/BookCard"
import {
  readAllBooksView,
  saveAllBooksView,
  type AllBooksView,
} from "../lib/prefs"
import { formatBytes, formatDate, gradientFor, initialOf } from "../lib/utils"

const GRID_SKELETON_COUNT = 12
const LIST_SKELETON_COUNT = 8

export default function AllBooks() {
  const booksQuery = useQuery({ queryKey: ["books"], queryFn: fetchBooks })
  const books = (booksQuery.data ?? []).filter((book) => !book.missing)
  const [view, setView] = useState<AllBooksView>(readAllBooksView)

  const changeView = (next: AllBooksView) => {
    setView(next)
    saveAllBooksView(next)
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-wide">全部漫画</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {booksQuery.isLoading ? "正在读取书库…" : `共 ${books.length} 部漫画`}
          </p>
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
        <BookList books={books} />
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

function BookList({ books }: { books: Book[] }) {
  return (
    <ul className="divide-y divide-ink/10 overflow-hidden rounded-xl border border-ink/10 bg-white/30 dark:divide-white/10 dark:bg-white/5">
      {books.map((book) => (
        <BookListRow key={book.id} book={book} />
      ))}
    </ul>
  )
}

function BookListRow({ book }: { book: Book }) {
  const label = book.title || book.filename
  const extraTags = book.tags.length - 3

  return (
    <li>
      <Link
        to={`/books/${book.id}`}
        aria-label={`查看 ${label}`}
        className="group flex items-center gap-3 px-3 py-3 transition hover:bg-ink/5 sm:gap-4 sm:px-4"
      >
        <ListCover book={book} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-medium" title={label}>
            {book.title || "未命名"}
          </h2>
          <p className="mt-0.5 truncate text-xs text-ink-soft">{book.author || "未知作者"}</p>
          <div className="mt-1.5 hidden flex-wrap items-center gap-1.5 sm:flex">
            {book.tags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] text-ink-soft ring-1 ring-ink/10"
              >
                {tag}
              </span>
            ))}
            {extraTags > 0 && (
              <span className="text-[10px] text-ink-soft/70">+{extraTags}</span>
            )}
            {book.tags.length === 0 && (
              <span className="text-[10px] text-ink-soft/60">暂无标签</span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-0.5 text-right text-xs text-ink-soft">
          <RatingStars rating={book.rating} />
          <span className="whitespace-nowrap tabular-nums">{book.pageCount} 页</span>
          <span className="whitespace-nowrap tabular-nums">{formatBytes(book.size)}</span>
          <span className="hidden whitespace-nowrap tabular-nums sm:inline">
            {formatDate(book.addedAt)} 收录
          </span>
        </div>
      </Link>
    </li>
  )
}

function ListCover({ book }: { book: Book }) {
  const label = book.title || book.filename
  const { from, to } = gradientFor(label)

  return (
    <span
      className="relative h-16 w-12 shrink-0 overflow-hidden rounded-md ring-1 ring-ink/10"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      <span className="absolute inset-0 flex items-center justify-center font-serif text-lg text-white/85">
        {initialOf(label)}
      </span>
      <img
        src={coverUrl(book.id, 160, book.mtime)}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
        onError={(event) => {
          event.currentTarget.style.display = "none"
        }}
      />
    </span>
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
    <div className="divide-y divide-ink/10 overflow-hidden rounded-xl border border-ink/10 bg-white/30 dark:divide-white/10 dark:bg-white/5">
      {Array.from({ length: LIST_SKELETON_COUNT }, (_, index) => (
        <div key={index} className="flex animate-pulse items-center gap-3 px-3 py-3 sm:gap-4 sm:px-4">
          <div className="h-16 w-12 shrink-0 rounded-md bg-paper-deep/70" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-1/2 rounded bg-paper-deep/70" />
            <div className="h-3 w-1/4 rounded bg-paper-deep/50" />
            <div className="hidden h-3 w-2/5 rounded bg-paper-deep/40 sm:block" />
          </div>
          <div className="hidden shrink-0 space-y-2 sm:block">
            <div className="h-3 w-16 rounded bg-paper-deep/50" />
            <div className="h-3 w-12 rounded bg-paper-deep/40" />
          </div>
        </div>
      ))}
    </div>
  )
}
