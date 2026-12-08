import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link } from "react-router-dom"
import {
  ApiError,
  coverUrl,
  fetchAuthors,
  fetchBooks,
  fetchContinue,
  fetchScanStatus,
  triggerScan,
  type AuthorCount,
  type ContinueItem,
  type ScanStatus,
} from "../api/client"
import BookCard from "../components/BookCard"
import { initialOf } from "../lib/utils"

const RECENT_LIMIT = 12
const POLL_INTERVAL_MS = 1000
const IDLE_POLL_LIMIT = 3

export default function Bookshelf() {
  const queryClient = useQueryClient()

  const booksQuery = useQuery({ queryKey: ["books"], queryFn: fetchBooks })
  const authorsQuery = useQuery({ queryKey: ["authors"], queryFn: fetchAuthors })
  const continueQuery = useQuery({
    queryKey: ["continue"],
    queryFn: () => fetchContinue(8),
    refetchOnMount: "always",
  })

  const [scanning, setScanning] = useState(false)
  const [scanStatus, setScanStatus] = useState<ScanStatus | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const pollToken = useRef(0)
  const pollTimer = useRef<number | null>(null)

  const startPolling = useCallback(() => {
    setScanning(true)
    setScanStatus(null)
    const token = ++pollToken.current
    let idlePolls = 0

    const tick = async () => {
      if (pollToken.current !== token) return
      try {
        const status = await fetchScanStatus()
        if (pollToken.current !== token) return
        setScanStatus(status)

        if (status.state === "running") {
          idlePolls = 0
        } else if (status.state === "idle" && idlePolls < IDLE_POLL_LIMIT) {
          idlePolls += 1
        } else {
          pollToken.current += 1
          setScanning(false)
          if (status.state === "error") {
            setScanError(status.error || "扫描失败")
          }
          void queryClient.invalidateQueries({ queryKey: ["books"] })
          void queryClient.invalidateQueries({ queryKey: ["authors"] })
          return
        }
      } catch (error) {
        if (pollToken.current !== token) return
        pollToken.current += 1
        setScanning(false)
        setScanError(error instanceof ApiError ? error.message : "扫描状态查询失败")
        return
      }

      if (pollToken.current === token) {
        pollTimer.current = window.setTimeout(() => void tick(), POLL_INTERVAL_MS)
      }
    }

    void tick()
  }, [queryClient])

  useEffect(() => {
    return () => {
      pollToken.current += 1
      if (pollTimer.current !== null) window.clearTimeout(pollTimer.current)
    }
  }, [])

  // A scan started by SCAN_ON_START runs before the page opens; resume
  // polling so the shelf refreshes without a manual reload.
  useEffect(() => {
    let active = true
    void fetchScanStatus()
      .then((status) => {
        if (active && status.state === "running") startPolling()
      })
      .catch(() => {
        // The shelf still works without scan status.
      })
    return () => {
      active = false
    }
  }, [startPolling])

  const handleScan = async () => {
    if (scanning) return
    setScanError(null)
    try {
      await triggerScan()
    } catch (error) {
      const inProgress = error instanceof ApiError && error.code === "scan_in_progress"
      if (!inProgress) {
        setScanError(error instanceof ApiError ? error.message : "扫描请求失败")
        return
      }
    }
    startPolling()
  }

  const books = useMemo(() => (booksQuery.data ?? []).filter((book) => !book.missing), [booksQuery.data])
  const recent = books.slice(0, RECENT_LIMIT)
  const busyLabel =
    scanStatus && scanStatus.total > 0 ? `扫描中 ${scanStatus.done}/${scanStatus.total}` : "扫描中…"

  return (
    <div className="space-y-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif text-2xl font-semibold tracking-wide">书架</h1>
          <p className="mt-1 text-sm text-ink-soft">
            {booksQuery.isLoading
              ? "正在读取书库…"
              : books.length > 0
                ? `共 ${books.length} 部漫画`
                : "书库尚未收录漫画"}
          </p>
        </div>

        {books.length > 0 && (
          <ScanButton
            scanning={scanning}
            label="重新扫描"
            busyLabel={busyLabel}
            error={scanError}
            onClick={() => void handleScan()}
          />
        )}
      </header>

      {(continueQuery.data ?? []).length > 0 && <ContinueShelf items={continueQuery.data ?? []} />}

      {booksQuery.isError ? (
        <ErrorPanel
          message={booksQuery.error instanceof ApiError ? booksQuery.error.message : "书库加载失败"}
          onRetry={() => void booksQuery.refetch()}
        />
      ) : booksQuery.isLoading ? (
        <GridSkeleton />
      ) : books.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-ink/20 bg-paper-deep/40 px-6 py-16 text-center">
          <p className="font-serif text-lg">书库还是空的</p>
          <p className="mt-2 text-sm text-ink-soft">把 ZIP / CBZ 放进漫画目录，然后点击扫描。</p>
          <div className="mt-6 flex justify-center">
            <ScanButton
              scanning={scanning}
              label="扫描书库"
              busyLabel={busyLabel}
              error={scanError}
              onClick={() => void handleScan()}
            />
          </div>
        </section>
      ) : (
        <section aria-labelledby="recent-heading">
          <div className="flex items-end justify-between gap-3">
            <h2 id="recent-heading" className="font-serif text-lg font-semibold">
              最近添加
            </h2>
            <Link to="/books" className="text-sm text-ink-soft transition hover:text-ink">
              全部漫画 →
            </Link>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
            {recent.map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          </div>
        </section>
      )}

      {books.length > 0 && (
        <section aria-labelledby="authors-heading">
          <h2 id="authors-heading" className="font-serif text-lg font-semibold">
            作者索引
          </h2>
          {authorsQuery.isError ? (
            <p className="mt-3 text-sm text-ink-soft">作者列表加载失败，稍后重试。</p>
          ) : authorsQuery.isLoading ? (
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div key={index} className="h-14 animate-pulse rounded-xl bg-paper-deep/60" />
              ))}
            </div>
          ) : (
            <AuthorGrid authors={authorsQuery.data ?? []} />
          )}
        </section>
      )}
    </div>
  )
}

function ContinueShelf({ items }: { items: ContinueItem[] }) {
  return (
    <section aria-labelledby="continue-heading">
      <div className="flex items-end justify-between gap-3">
        <h2 id="continue-heading" className="font-serif text-lg font-semibold">
          继续阅读
        </h2>
        <span className="text-xs text-ink-soft">接着上次的进度</span>
      </div>
      <div className="-mx-4 mt-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:px-0">
        {items.map(({ book, progress }) => {
          const percent =
            book.pageCount > 0
              ? Math.min(100, Math.round(((progress.page + 1) / book.pageCount) * 100))
              : 0
          return (
            <Link
              key={book.id}
              to={`/books/${book.id}/read?page=${progress.page + 1}`}
              className="flex w-64 shrink-0 snap-start gap-3 rounded-xl border border-ink/10 bg-white/40 p-2.5 transition hover:border-ink/25 hover:bg-white/70 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <span className="relative h-24 w-16 shrink-0 overflow-hidden rounded-md bg-paper-deep">
                <img
                  src={coverUrl(book.id, 160, book.mtime)}
                  alt=""
                  loading="lazy"
                  className="h-full w-full object-cover"
                  onError={(event) => {
                    event.currentTarget.style.display = "none"
                  }}
                />
              </span>
              <span className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                <span className="min-w-0">
                  <span className="line-clamp-2 text-sm font-medium leading-snug">
                    {book.title || book.filename}
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-ink-soft">{book.author}</span>
                </span>
                <span>
                  <span className="flex items-baseline justify-between text-xs text-ink-soft">
                    <span>
                      第 {progress.page + 1} / {book.pageCount} 页
                    </span>
                    <span className="tabular-nums">{percent}%</span>
                  </span>
                  <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-ink/10">
                    <span
                      className="block h-full rounded-full bg-seal/75"
                      style={{ width: `${percent}%` }}
                    />
                  </span>
                </span>
              </span>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function AuthorGrid({ authors }: { authors: AuthorCount[] }) {
  if (authors.length === 0) {
    return <p className="mt-3 text-sm text-ink-soft">暂无作者记录。</p>
  }

  return (
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {authors.map((author) => (
        <Link
          key={author.name}
          to={`/authors/${encodeURIComponent(author.name)}`}
          className="flex items-center gap-3 rounded-xl border border-ink/10 bg-white/40 px-3 py-2.5 transition hover:border-ink/25 hover:bg-white/70 dark:bg-white/5 dark:hover:bg-white/10"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-deep font-serif text-sm">
            {initialOf(author.name)}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-medium">{author.name}</span>
            <span className="block text-xs text-ink-soft">{author.count} 部作品</span>
          </span>
        </Link>
      ))}
    </div>
  )
}

function ScanButton({
  scanning,
  label,
  busyLabel,
  error,
  onClick,
}: {
  scanning: boolean
  label: string
  busyLabel: string
  error?: string | null
  onClick: () => void
}) {
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <button
        type="button"
        onClick={onClick}
        disabled={scanning}
        className="rounded-full bg-ink px-5 py-2 text-sm text-paper transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60"
      >
        {scanning ? busyLabel : label}
      </button>
      {error && <p className="text-xs text-seal">{error}</p>}
    </div>
  )
}

function ErrorPanel({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-12 text-center">
      <p className="text-sm text-ink-soft">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
      >
        重试
      </button>
    </div>
  )
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
      {Array.from({ length: 12 }, (_, index) => (
        <div key={index} className="space-y-2">
          <div className="aspect-[3/4] animate-pulse rounded-xl bg-paper-deep/70" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-paper-deep/70" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-paper-deep/50" />
        </div>
      ))}
    </div>
  )
}
