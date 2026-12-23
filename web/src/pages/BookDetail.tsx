import { useEffect, useRef, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "react-router-dom"
import {
  ApiError,
  deletePage,
  downloadUrl,
  fetchBook,
  fetchPages,
  fetchProgress,
  pageImageUrl,
  renamePage,
  trashBook,
  updateBookMetadata,
  type BookMetadataPatch,
  type Page,
  type PagesWriteResult,
} from "../api/client"
import BookMetadataDialog from "../components/BookMetadataDialog"
import ListPagingFooter, { useListPaging } from "../components/ListPagingFooter"
import { ConfirmDialog, TextFieldDialog } from "../components/Dialog"
import {
  THUMB_COL_OPTIONS,
  readThumbCols,
  saveThumbCols,
  type ThumbCols,
} from "../lib/prefs"
import { authorPath, formatAuthorName } from "../lib/authors"
import { languageLabel } from "../lib/languages"
import { formatBytes, formatDate } from "../lib/utils"
import { pageBaseName, validatePageName } from "../lib/validation"

const THUMBS_PER_PAGE = 48

// Static class strings keep Tailwind's source scan happy.
const THUMB_GRID: Record<ThumbCols, string> = {
  6: "grid-cols-3 sm:grid-cols-6",
  8: "grid-cols-3 sm:grid-cols-8",
  10: "grid-cols-3 sm:grid-cols-10",
}

const THUMB_IMAGE_WIDTH: Record<ThumbCols, number> = {
  6: 720,
  8: 540,
  10: 360,
}


function messageOf(error: unknown): string {
  return error instanceof ApiError ? error.message : "保存失败，请稍后重试"
}

export default function BookDetail() {
  const params = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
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

  const invalidateBookLists = () => {
    void queryClient.invalidateQueries({ queryKey: ["books"] })
    void queryClient.invalidateQueries({ queryKey: ["authors"] })
    void queryClient.invalidateQueries({ queryKey: ["continue"] })
  }

  const applyPagesResult = (result: PagesWriteResult) => {
    queryClient.setQueryData(["book", bookId], result.book)
    queryClient.setQueryData(["pages", bookId], result.pages)
    invalidateBookLists()
    void queryClient.invalidateQueries({ queryKey: ["progress", bookId] })
  }

  const metadataMutation = useMutation({
    mutationFn: (patch: BookMetadataPatch) => updateBookMetadata(bookId, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(["book", bookId], updated)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
    },
  })
  const pageRenameMutation = useMutation({
    mutationFn: ({ index, name }: { index: number; name: string }) =>
      renamePage(bookId, index, name),
    onSuccess: applyPagesResult,
  })
  const pageDeleteMutation = useMutation({
    mutationFn: (index: number) => deletePage(bookId, index),
    onSuccess: applyPagesResult,
  })
  const trashMutation = useMutation({
    mutationFn: () => trashBook(bookId),
  })

  const [thumbCols, setThumbCols] = useState<ThumbCols>(readThumbCols)
  const [editing, setEditing] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pageRenameTarget, setPageRenameTarget] = useState<Page | null>(null)
  const [pageNameInput, setPageNameInput] = useState("")
  const [pageRenameError, setPageRenameError] = useState<string | null>(null)
  const [pageDeleteTarget, setPageDeleteTarget] = useState<Page | null>(null)
  const [pageDeleteError, setPageDeleteError] = useState<string | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashError, setTrashError] = useState<string | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  const book = bookQuery.data
  const pages = pagesQuery.data ?? []
  const progress = progressQuery.data
  const currentPage = progress?.page ?? 0
  const thumbPaging = useListPaging(pages.length, THUMBS_PER_PAGE)
  const visiblePages = pages.slice(thumbPaging.start, thumbPaging.end)

  const rate = async (value: number) => {
    if (!book) return
    setActionError(null)
    try {
      await metadataMutation.mutateAsync({ rating: book.rating === value ? 0 : value })
    } catch (error) {
      setActionError(messageOf(error))
    }
  }

  const openPageRename = (page: Page) => {
    setPageRenameTarget(page)
    setPageNameInput(pageBaseName(page.name))
    setPageRenameError(null)
  }

  const submitPageRename = async () => {
    if (!pageRenameTarget) return
    const name = pageNameInput.trim()
    const invalid = validatePageName(name)
    if (invalid) {
      setPageRenameError(invalid)
      return
    }
    setPageRenameError(null)
    try {
      await pageRenameMutation.mutateAsync({ index: pageRenameTarget.index, name })
      setPageRenameTarget(null)
    } catch (error) {
      setPageRenameError(messageOf(error))
    }
  }

  const confirmPageDelete = async () => {
    if (!pageDeleteTarget) return
    setPageDeleteError(null)
    try {
      await pageDeleteMutation.mutateAsync(pageDeleteTarget.index)
      setPageDeleteTarget(null)
    } catch (error) {
      setPageDeleteError(messageOf(error))
    }
  }

  const confirmTrash = async () => {
    setTrashError(null)
    try {
      await trashMutation.mutateAsync()
      invalidateBookLists()
      void queryClient.invalidateQueries({ queryKey: ["trash"] })
      setTrashOpen(false)
      navigate("/")
    } catch (error) {
      setTrashError(messageOf(error))
    }
  }

  const writePending =
    pageRenameMutation.isPending ||
    pageDeleteMutation.isPending ||
    trashMutation.isPending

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
  const pinnedTags = [
    ...(book.uncensored
      ? [{ label: "无修正", className: "bg-red-800 text-red-50" }]
      : []),
    ...(book.language
      ? [{ label: languageLabel(book.language), className: "bg-seal text-[#0e0e10]" }]
      : []),
  ]
  const pinnedLabels = new Set(pinnedTags.map((tag) => tag.label))
  const regularTags = book.tags.filter((tag) => !pinnedLabels.has(tag))
  const hasDisplayTags = pinnedTags.length > 0 || regularTags.length > 0

  const goToThumbPage = (next: number) => {
    thumbPaging.setPage(next)
    window.setTimeout(() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0)
  }

  const changeThumbCols = (next: ThumbCols) => {
    setThumbCols(next)
    saveThumbCols(next)
  }

  return (
    <div className="space-y-4 sm:space-y-5">
      <section className="min-w-0">
        <div className="min-w-0">
          <h1 className="break-words font-display text-2xl leading-tight sm:text-3xl">
            {title}
          </h1>
        </div>

        <div className="mt-4 overflow-hidden rounded-lg border border-ink/10 bg-paper-deep font-sans shadow-[0_18px_40px_-32px_rgba(0,0,0,0.8)] sm:mt-5 sm:rounded-xl">
        <dl className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-px bg-ink/10 text-xs sm:grid-cols-[6rem_minmax(0,1fr)_6rem_minmax(0,1fr)]">
          <InfoRow
            label="作者"
            value={
              <Link
                to={authorPath(book.author)}
                className="transition hover:text-seal hover:underline"
              >
                {formatAuthorName(book.author || "未知作者")}
              </Link>
            }
          />
          <InfoRow
            label="评分"
            value={
              <span className="inline-flex flex-wrap items-center gap-2">
                <RatingInput
                  value={book.rating}
                  disabled={metadataMutation.isPending}
                  onRate={(value) => void rate(value)}
                />
                <span className="text-xs text-ink-soft">
                  {book.rating > 0 ? `${book.rating} / 5` : "未评分"}
                </span>
              </span>
            }
          />
          <InfoRow label="英文标题" value={book.englishTitle || "未填写"} stacked />
          <InfoRow label="收录时间" value={formatDate(book.addedAt)} />
          <InfoRow
            label="文件名称"
            wide
            stacked
            value={
              <span>
                <a
                  href={downloadUrl(bookId)}
                  download
                  title="下载原始文件"
                  className="underline decoration-ink/25 underline-offset-2 transition hover:text-seal hover:decoration-seal/50"
                >
                  {book.filename}
                </a>
                <span className="ml-2 whitespace-nowrap text-ink-soft">
                  {formatBytes(book.size)}
                </span>
              </span>
            }
          />
          <InfoRow
            label="标签"
            wide
            stacked
            value={
              hasDisplayTags ? (
                <span className="flex flex-wrap gap-1.5">
                  {pinnedTags.map((tag) => (
                    <span
                      key={`pinned-${tag.label}`}
                      className={`rounded-full px-2 py-0.5 text-xs font-medium leading-5 ${tag.className}`}
                    >
                      {tag.label}
                    </span>
                  ))}
                  {regularTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full bg-ink/5 px-2 py-0.5 text-xs leading-5 text-ink-soft ring-1 ring-ink/15"
                    >
                      {tag}
                    </span>
                  ))}
                </span>
              ) : (
                <span className="text-ink-soft/70">暂无标签</span>
              )
            }
          />
          {book.series && book.volume ? (
            <>
              <InfoRow label="系列" value={book.series} />
              <InfoRow label="卷号" value={book.volume} />
            </>
          ) : book.series || book.volume ? (
            <InfoRow
              label={book.series ? "系列" : "卷号"}
              value={book.series || book.volume}
              wide
            />
          ) : null}
          {book.note && <InfoRow label="备注" value={book.note} wide stacked />}
        </dl>
        </div>
        {actionError && <p className="mt-2 text-xs text-seal">{actionError}</p>}

      </section>

      <section ref={gridRef} aria-label="页面缩略图" className="scroll-mt-20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* Narrow screens keep the 3-column grid: 6/8/10 columns would shrink
                each thumbnail below a comfortable tap target, so hide the control. */}
            <div
              role="group"
              aria-label="每行缩略图数量"
              className="hidden items-center gap-0.5 rounded-full border border-ink/15 bg-paper-deep/40 p-0.5 sm:flex"
            >
              {THUMB_COL_OPTIONS.map((cols) => (
                <button
                  key={cols}
                  type="button"
                  onClick={() => changeThumbCols(cols)}
                  aria-pressed={thumbCols === cols}
                  title={`每行 ${cols} 张`}
                  className={`rounded-full px-2.5 py-1 text-xs tabular-nums transition ${
                    thumbCols === cols
                      ? "bg-white text-ink shadow-sm dark:bg-white/10"
                      : "text-ink-soft hover:bg-ink/5 hover:text-ink"
                  }`}
                >
                  {cols}
                </button>
              ))}
            </div>
            <span className="text-xs tabular-nums text-ink-soft">共 {book.pageCount} 页</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setEditing(true)}
              disabled={writePending}
              className="rounded-full border border-seal/30 px-3 py-1 text-xs text-seal transition hover:bg-seal/10 disabled:opacity-50"
            >
              编辑元数据
            </button>
            <button
              type="button"
              onClick={() => {
                setTrashError(null)
                setTrashOpen(true)
              }}
              disabled={writePending}
              className="rounded-full border border-red-700/25 px-3 py-1 text-xs text-red-700 transition hover:bg-red-700/10 disabled:opacity-50 dark:border-red-300/25 dark:text-red-300 dark:hover:bg-red-300/10"
            >
              移入回收站
            </button>
          </div>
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
            <div className={`mt-4 grid gap-2 sm:gap-3 ${THUMB_GRID[thumbCols]}`}>
              {visiblePages.map((item) => (
                <PageThumb
                  key={item.index}
                  bookId={bookId}
                  mtime={book.mtime}
                  page={item}
                  imageWidth={THUMB_IMAGE_WIDTH[thumbCols]}
                  active={item.index === currentPage}
                  canDelete={pages.length > 1}
                  disabled={writePending}
                  onRename={openPageRename}
                  onDelete={(page) => {
                    setPageDeleteTarget(page)
                    setPageDeleteError(null)
                  }}
                />
              ))}
            </div>

            <ListPagingFooter
              paging={thumbPaging.paging}
              page={thumbPaging.page}
              pageCount={thumbPaging.pageCount}
              hasMore={thumbPaging.hasMore}
              onLoadMore={thumbPaging.loadMore}
              onPageChange={goToThumbPage}
              rangeLabel={`${thumbPaging.start + 1}–${thumbPaging.end} / ${pages.length}`}
            />
          </>
        )}
      </section>

      {editing && book && (
        <BookMetadataDialog
          key={book.id}
          book={book}
          onClose={() => setEditing(false)}
        />
      )}

      {pageRenameTarget && (
        <TextFieldDialog
          title="重命名页"
          label="页码文件名"
          value={pageNameInput}
          placeholder="例如 01.png"
          hint="只能填写文件名，可省略扩展名；重名会被拒绝。"
          pending={pageRenameMutation.isPending}
          error={pageRenameError}
          onChange={setPageNameInput}
          onSubmit={() => void submitPageRename()}
          onClose={() => setPageRenameTarget(null)}
        />
      )}

      {pageDeleteTarget && (
        <ConfirmDialog
          title="删除页"
          description={
            <>
              确定删除第 {pageDeleteTarget.index + 1} 页「{pageDeleteTarget.name}」？
              删除会改写压缩包，无法撤销。
            </>
          }
          confirmLabel="删除"
          pendingLabel="删除中…"
          destructive
          pending={pageDeleteMutation.isPending}
          error={pageDeleteError}
          onConfirm={() => void confirmPageDelete()}
          onClose={() => setPageDeleteTarget(null)}
        />
      )}

      {trashOpen && (
        <ConfirmDialog
          title="移入回收站"
          description={
            <>
              将「{title}」移入回收站？文件会从书库目录移走，可稍后在设置页恢复。
            </>
          }
          confirmLabel="移入回收站"
          pendingLabel="正在移动…"
          destructive
          pending={trashMutation.isPending}
          error={trashError}
          onConfirm={() => void confirmTrash()}
          onClose={() => setTrashOpen(false)}
        />
      )}
    </div>
  )
}

function RatingInput({
  value,
  onRate,
  disabled,
}: {
  value: number
  onRate: (value: number) => void
  disabled?: boolean
}) {
  return (
    <span className="flex items-center gap-0.5" role="group" aria-label="评分">
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={disabled}
          onClick={() => onRate(star)}
          className={`text-base leading-none transition disabled:cursor-wait ${
            star <= value ? "text-amber-500" : "text-ink-soft/30 hover:text-amber-500/70"
          }`}
          aria-label={`${star} 星`}
          aria-pressed={star <= value}
        >
          ★
        </button>
      ))}
    </span>
  )
}

function PageThumb({
  bookId,
  mtime,
  page,
  imageWidth,
  active,
  canDelete,
  disabled,
  onRename,
  onDelete,
}: {
  bookId: number
  mtime: number
  page: Page
  imageWidth: number
  active: boolean
  canDelete: boolean
  disabled: boolean
  onRename: (page: Page) => void
  onDelete: (page: Page) => void
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false)
    }
    document.addEventListener("pointerdown", onPointer)
    document.addEventListener("keydown", onKey)
    return () => {
      document.removeEventListener("pointerdown", onPointer)
      document.removeEventListener("keydown", onKey)
    }
  }, [menuOpen])

  return (
    <div
      ref={rootRef}
      onContextMenu={(event) => {
        event.preventDefault()
        if (!disabled) setMenuOpen(true)
      }}
      className={`group relative rounded-lg bg-transparent ring-1 transition ${
        active
          ? "ring-2 ring-seal"
          : "ring-ink/15 hover:-translate-y-0.5 hover:ring-ink/30"
      }`}
    >
      <Link
        to={`/books/${bookId}/read?page=${page.index + 1}`}
        className="block overflow-hidden rounded-lg"
        aria-label={`从第 ${page.index + 1} 页开始阅读`}
      >
        <span className="block aspect-[182/257]">
          <img
            src={pageImageUrl(bookId, page.index, imageWidth, mtime)}
            alt={`第 ${page.index + 1} 页缩略图`}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        </span>
        <span className="absolute bottom-1 right-1 rounded bg-black/65 px-1.5 py-0.5 text-[15px] tabular-nums text-white/90">
          {page.index + 1}
        </span>
      </Link>

      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        disabled={disabled}
        aria-label={`第 ${page.index + 1} 页操作`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className={`absolute right-1 top-1 z-10 flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-base leading-none text-white/90 transition hover:bg-black/80 disabled:cursor-wait disabled:opacity-50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100 ${
          menuOpen ? "sm:opacity-100" : ""
        }`}
      >
        ⋯
      </button>

      {menuOpen && (
        <div
          role="menu"
          aria-label={`第 ${page.index + 1} 页操作`}
          className="absolute right-1 top-9 z-20 w-28 rounded-lg border border-ink/15 bg-paper p-1 shadow-xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              onRename(page)
            }}
            className="block w-full rounded px-2 py-1.5 text-left text-xs text-ink transition hover:bg-ink/5"
          >
            重命名页
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!canDelete}
            title={canDelete ? undefined : "不能删除最后一页"}
            onClick={() => {
              setMenuOpen(false)
              onDelete(page)
            }}
            className="block w-full rounded px-2 py-1.5 text-left text-xs text-red-700 transition hover:bg-red-700/10 disabled:cursor-not-allowed disabled:text-ink-soft/40 disabled:hover:bg-transparent dark:text-red-300 dark:hover:bg-red-300/10"
          >
            删除页
          </button>
        </div>
      )}
    </div>
  )
}

function InfoRow({
  label,
  value,
  wide = false,
  stacked = false,
}: {
  label: string
  value: ReactNode
  wide?: boolean
  stacked?: boolean
}) {
  return (
    <>
      <dt
        className={`whitespace-nowrap bg-[#262627] text-ink-soft ${
          stacked
            ? "col-span-2 px-3 py-1 leading-5 sm:col-span-1 sm:px-4 sm:py-2 sm:leading-6"
            : "px-3 py-1.5 leading-6 sm:px-4 sm:py-2"
        }`}
      >
        {label}
      </dt>
      <dd
        className={`min-w-0 break-words bg-paper-deep px-3 py-1.5 leading-6 sm:px-4 sm:py-2 ${
          stacked ? "col-span-2 sm:col-span-1" : ""
        } ${wide ? "sm:col-span-3" : ""}`}
      >
        {value}
      </dd>
    </>
  )
}

function DetailLoading() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="h-8 w-2/3 animate-pulse rounded bg-paper-deep/70" />
        <div className="h-4 w-1/3 animate-pulse rounded bg-paper-deep/60" />
        <div className="h-28 w-full animate-pulse rounded bg-paper-deep/50" />
      </div>
    </div>
  )
}

function DetailError({ message }: { message: string }) {
  return (
    <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-20 text-center">
      <p className="font-serif text-xl">{message}</p>
      <Link
        to="/"
        className="mt-6 inline-block rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90"
      >
        回到全部漫画
      </Link>
    </div>
  )
}
