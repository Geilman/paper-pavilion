import { useMemo, useRef, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "react-router-dom"
import {
  ApiError,
  coverUrl,
  downloadUrl,
  fetchBook,
  fetchBookmarks,
  fetchPages,
  fetchProgress,
  pageImageUrl,
} from "../api/client"
import { RatingStars } from "../components/BookCard"
import { formatBytes, formatDate, gradientFor, initialOf } from "../lib/utils"

const THUMBS_PER_PAGE = 48

export default function BookDetail() {
  const params = useParams()
  const navigate = useNavigate()
  const bookId = Number(params.id)
  const validId = Number.isInteger(bookId) && bookId > 0

  const bookQuery = useQuery({
    queryKey: ["book", bookId],
    queryFn: () => fetchBook(bookId),
    enabled: validId,
  })
  const pagesQuery = useQuery({
    queryKey: ["pages", bookId],
    queryFn: () => fetchPages(bookId),
    enabled: validId,
  })
  const progressQuery = useQuery({
    queryKey: ["progress", bookId],
    queryFn: () => fetchProgress(bookId),
    enabled: validId,
  })
  const bookmarksQuery = useQuery({
    queryKey: ["bookmarks", bookId],
    queryFn: () => fetchBookmarks(bookId),
    enabled: validId,
  })

  const [thumbPage, setThumbPage] = useState(0)
  const gridRef = useRef<HTMLDivElement | null>(null)

  const book = bookQuery.data
  const pages = pagesQuery.data ?? []
  const progress = progressQuery.data
  const bookmarked = useMemo(
    () => new Set((bookmarksQuery.data ?? []).map((bookmark) => bookmark.page)),
    [bookmarksQuery.data],
  )
  const currentPage = progress?.page ?? 0
  const chunkCount = Math.max(1, Math.ceil(pages.length / THUMBS_PER_PAGE))
  const safeThumbPage = Math.min(thumbPage, chunkCount - 1)
  const visiblePages = pages.slice(
    safeThumbPage * THUMBS_PER_PAGE,
    (safeThumbPage + 1) * THUMBS_PER_PAGE,
  )

  if (!validId) return <DetailError message="漫画编号无效" />
  if (bookQuery.isLoading || pagesQuery.isLoading) return <DetailLoading />
  if (bookQuery.isError) {
    const message =
      bookQuery.error instanceof ApiError && bookQuery.error.status === 404
        ? "这本漫画不存在，或已被移除"
        : "漫画详情加载失败"
    return <DetailError message={message} />
  }
  if (!book) return <DetailError message="漫画详情加载失败" />

  const title = book.title || book.filename
  const finished = progress?.finished ?? false
  const readTarget =
    progress && !finished ? `/books/${bookId}/read?page=${progress.page + 1}` : `/books/${bookId}/read`
  const primaryLabel = finished
    ? "重新阅读"
    : progress
      ? `继续阅读 · 第 ${progress.page + 1} 页`
      : "开始阅读"
  const { from, to } = gradientFor(title)

  const goToThumbPage = (next: number) => {
    setThumbPage(Math.max(0, Math.min(chunkCount - 1, next)))
    window.setTimeout(() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0)
  }

  return (
    <div className="space-y-8">
      <Link to="/books" className="text-sm text-ink-soft transition hover:text-ink">
        ← 全部漫画
      </Link>

      <section className="grid gap-6 sm:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="space-y-3">
          <div
            className="relative aspect-[3/4] overflow-hidden rounded-xl shadow-lg ring-1 ring-ink/10"
            style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
          >
            <span className="absolute inset-0 flex items-center justify-center font-serif text-6xl text-white/80">
              {initialOf(title)}
            </span>
            <img
              src={coverUrl(bookId, 480)}
              alt={`${title} 封面`}
              className="absolute inset-0 h-full w-full object-cover"
              onError={(event) => {
                event.currentTarget.style.display = "none"
              }}
            />
          </div>
          <div className="grid gap-2">
            <Link
              to={readTarget}
              className="rounded-lg bg-ink px-4 py-2.5 text-center text-sm font-medium text-paper transition hover:opacity-85"
            >
              {primaryLabel}
            </Link>
            {progress && (
              <Link
                to={`/books/${bookId}/read?page=1`}
                className="rounded-lg border border-ink/15 px-4 py-2 text-center text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink"
              >
                从头阅读
              </Link>
            )}
            <a
              href={downloadUrl(bookId)}
              download
              className="rounded-lg border border-ink/15 px-4 py-2 text-center text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink"
            >
              下载原始文件
            </a>
          </div>
        </div>

        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.24em] text-ink-soft/70">漫画详情</p>
          <h1 className="mt-2 break-words font-serif text-2xl font-semibold leading-tight sm:text-3xl">
            {title}
          </h1>
          <p className="mt-2 text-sm text-ink-soft">{book.author || "未知作者"}</p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <RatingStars rating={book.rating} />
            {book.tags.length > 0 ? (
              book.tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full bg-ink/5 px-2.5 py-1 text-xs text-ink-soft ring-1 ring-ink/10"
                >
                  {tag}
                </span>
              ))
            ) : (
              <span className="rounded-full bg-ink/5 px-2.5 py-1 text-xs text-ink-soft/70">
                暂无标签
              </span>
            )}
          </div>

          <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <InfoRow label="页数" value={`${book.pageCount} 页`} />
            <InfoRow label="文件大小" value={formatBytes(book.size)} />
            <InfoRow
              label="阅读方向"
              value={book.direction === "rtl" ? "从右向左" : "从左向右"}
            />
            <InfoRow label="评分" value={book.rating > 0 ? `${book.rating} / 5` : "未评分"} />
            <InfoRow
              label="阅读进度"
              value={
                progress
                  ? `${progress.page + 1} / ${book.pageCount}${finished ? " · 已读完" : ""}`
                  : `0 / ${book.pageCount}`
              }
            />
            <InfoRow label="文件更新" value={formatDate(book.mtime)} />
            <InfoRow label="收录时间" value={formatDate(book.addedAt)} />
            <InfoRow label="文件名" value={book.filename} mono />
          </dl>
        </div>
      </section>

      <section ref={gridRef} aria-labelledby="pages-heading" className="scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="pages-heading" className="font-serif text-lg font-semibold">
              页面缩略图
            </h2>
            <p className="mt-1 text-xs text-ink-soft">点任意一页，从该页开始阅读。</p>
          </div>
          <span className="text-xs tabular-nums text-ink-soft">共 {book.pageCount} 页</span>
        </div>

        {pagesQuery.isError ? (
          <p className="mt-4 rounded-xl border border-dashed border-ink/20 px-5 py-10 text-center text-sm text-ink-soft">
            页面列表读取失败。
          </p>
        ) : pages.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-ink/20 px-5 py-10 text-center text-sm text-ink-soft">
            这本漫画没有可显示的图片页。
          </p>
        ) : (
          <>
            <div className="mt-4 grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8">
              {visiblePages.map((item) => {
                const active = item.index === currentPage
                const hasBookmark = bookmarked.has(item.index)
                return (
                  <button
                    key={item.index}
                    type="button"
                    onClick={() => navigate(`/books/${bookId}/read?page=${item.index + 1}`)}
                    className={`group relative overflow-hidden rounded-lg bg-paper-deep/70 ring-1 transition ${
                      active
                        ? "ring-2 ring-amber-500"
                        : "ring-ink/10 hover:-translate-y-0.5 hover:ring-ink/30"
                    }`}
                    aria-label={`从第 ${item.index + 1} 页开始阅读`}
                  >
                    <span className="block aspect-[3/4]">
                      <img
                        src={pageImageUrl(bookId, item.index, 240)}
                        alt={`第 ${item.index + 1} 页缩略图`}
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                    </span>
                    <span className="absolute bottom-1 right-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] tabular-nums text-white/90">
                      {item.index + 1}
                    </span>
                    {hasBookmark && (
                      <span
                        className="absolute left-1 top-1 rounded bg-amber-400/90 px-1 py-0.5 text-[9px] text-black/80"
                        title="已加书签"
                      >
                        书签
                      </span>
                    )}
                  </button>
                )
              })}
            </div>

            {chunkCount > 1 && (
              <div className="mt-5 flex items-center justify-center gap-3 text-sm">
                <button
                  type="button"
                  onClick={() => goToThumbPage(safeThumbPage - 1)}
                  disabled={safeThumbPage === 0}
                  className="rounded-full border border-ink/15 px-4 py-1.5 transition hover:bg-ink/5 disabled:cursor-default disabled:opacity-35"
                >
                  上一组
                </button>
                <span className="tabular-nums text-ink-soft">
                  {safeThumbPage * THUMBS_PER_PAGE + 1}–
                  {Math.min(pages.length, (safeThumbPage + 1) * THUMBS_PER_PAGE)} / {pages.length}
                </span>
                <button
                  type="button"
                  onClick={() => goToThumbPage(safeThumbPage + 1)}
                  disabled={safeThumbPage >= chunkCount - 1}
                  className="rounded-full border border-ink/15 px-4 py-1.5 transition hover:bg-ink/5 disabled:cursor-default disabled:opacity-35"
                >
                  下一组
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}

function InfoRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-4 border-b border-ink/10 py-1.5 sm:justify-start">
      <dt className="w-20 shrink-0 text-ink-soft">{label}</dt>
      <dd className={`min-w-0 break-words ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  )
}

function DetailLoading() {
  return (
    <div className="space-y-6">
      <div className="h-4 w-24 animate-pulse rounded bg-paper-deep/70" />
      <div className="grid gap-6 sm:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="aspect-[3/4] animate-pulse rounded-xl bg-paper-deep/70" />
        <div className="space-y-3">
          <div className="h-8 w-2/3 animate-pulse rounded bg-paper-deep/70" />
          <div className="h-4 w-1/3 animate-pulse rounded bg-paper-deep/60" />
          <div className="h-28 w-full animate-pulse rounded bg-paper-deep/50" />
        </div>
      </div>
    </div>
  )
}

function DetailError({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-20 text-center">
      <p className="font-serif text-xl">{message}</p>
      <Link
        to="/books"
        className="mt-6 inline-block rounded-full bg-ink px-5 py-2 text-sm text-paper transition hover:opacity-85"
      >
        回到全部漫画
      </Link>
    </div>
  )
}
