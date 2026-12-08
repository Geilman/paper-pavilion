import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "react-router-dom"
import {
  ApiError,
  coverUrl,
  deletePage,
  downloadUrl,
  fetchBook,
  fetchBookmarks,
  fetchPages,
  fetchProgress,
  pageImageUrl,
  renameBook,
  renamePage,
  trashBook,
  updateBookMetadata,
  type Book,
  type BookMetadataPatch,
  type Page,
  type PagesWriteResult,
  type ReadingDirection,
} from "../api/client"
import { ConfirmDialog, Dialog, TextFieldDialog } from "../components/Dialog"
import {
  THUMB_COL_OPTIONS,
  readThumbCols,
  saveThumbCols,
  type ThumbCols,
} from "../lib/prefs"
import { authorPath } from "../lib/authors"
import { formatBytes, formatDate, initialOf } from "../lib/utils"
import {
  pageBaseName,
  validateBookFilename,
  validatePageName,
} from "../lib/validation"

const THUMBS_PER_PAGE = 48

// Static class strings keep Tailwind's source scan happy.
const THUMB_GRID: Record<ThumbCols, string> = {
  6: "grid-cols-3 sm:grid-cols-6",
  8: "grid-cols-3 sm:grid-cols-8",
  10: "grid-cols-3 sm:grid-cols-10",
}

type EditForm = {
  title: string
  englishTitle: string
  author: string
  tags: string
  rating: number
  direction: ReadingDirection | ""
  note: string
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
  const bookmarksQuery = useQuery({
    queryKey: ["bookmarks", bookId],
    queryFn: () => fetchBookmarks(bookId),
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
    void queryClient.invalidateQueries({ queryKey: ["bookmarks", bookId] })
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
  const bookRenameMutation = useMutation({
    mutationFn: (filename: string) => renameBook(bookId, filename),
    onSuccess: (updated) => {
      queryClient.setQueryData(["book", bookId], updated)
      invalidateBookLists()
    },
  })
  const trashMutation = useMutation({
    mutationFn: () => trashBook(bookId),
  })

  const [thumbPage, setThumbPage] = useState(0)
  const [thumbCols, setThumbCols] = useState<ThumbCols>(readThumbCols)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<EditForm>({
    title: "",
    englishTitle: "",
    author: "",
    tags: "",
    rating: 0,
    direction: "",
    note: "",
  })
  const [formError, setFormError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [pageRenameTarget, setPageRenameTarget] = useState<Page | null>(null)
  const [pageNameInput, setPageNameInput] = useState("")
  const [pageRenameError, setPageRenameError] = useState<string | null>(null)
  const [pageDeleteTarget, setPageDeleteTarget] = useState<Page | null>(null)
  const [pageDeleteError, setPageDeleteError] = useState<string | null>(null)
  const [bookRenameOpen, setBookRenameOpen] = useState(false)
  const [filenameInput, setFilenameInput] = useState("")
  const [bookRenameError, setBookRenameError] = useState<string | null>(null)
  const [trashOpen, setTrashOpen] = useState(false)
  const [trashError, setTrashError] = useState<string | null>(null)
  const [coverLoaded, setCoverLoaded] = useState(false)
  const [coverFailed, setCoverFailed] = useState(false)
  const gridRef = useRef<HTMLDivElement | null>(null)
  const editFormId = useId()

  useEffect(() => {
    setCoverLoaded(false)
    setCoverFailed(false)
  }, [bookId])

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

  const beginEdit = (source: Book) => {
    setForm({
      title: source.titleOverride,
      englishTitle: source.englishTitle,
      author: source.authorOverride,
      tags: source.tags.join(", "),
      rating: source.rating,
      direction: source.directionOverride,
      note: source.note,
    })
    setFormError(null)
    setEditing(true)
  }

  const saveMetadata = async () => {
    const tags = form.tags
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
    try {
      await metadataMutation.mutateAsync({
        title: form.title.trim(),
        englishTitle: form.englishTitle.trim(),
        author: form.author.trim(),
        tags,
        rating: form.rating,
        direction: form.direction,
        note: form.note.trim(),
      })
      setEditing(false)
    } catch (error) {
      setFormError(messageOf(error))
    }
  }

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

  const openBookRename = () => {
    if (!book) return
    setFilenameInput(book.filename)
    setBookRenameError(null)
    setBookRenameOpen(true)
  }

  const submitBookRename = async () => {
    if (!book) return
    const filename = filenameInput.trim()
    if (filename === book.filename) {
      setBookRenameOpen(false)
      return
    }
    const invalid = validateBookFilename(filename)
    if (invalid) {
      setBookRenameError(invalid)
      return
    }
    setBookRenameError(null)
    try {
      await bookRenameMutation.mutateAsync(filename)
      setBookRenameOpen(false)
    } catch (error) {
      setBookRenameError(messageOf(error))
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
    bookRenameMutation.isPending ||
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
  const finished = progress?.finished ?? false
  const readTarget =
    progress && !finished ? `/books/${bookId}/read?page=${progress.page + 1}` : `/books/${bookId}/read`
  const primaryLabel = finished
    ? "重新阅读"
    : progress
      ? `继续阅读 · 第 ${progress.page + 1} 页`
      : "开始阅读"
  const coverVisible = coverLoaded && !coverFailed

  const goToThumbPage = (next: number) => {
    setThumbPage(Math.max(0, Math.min(chunkCount - 1, next)))
    window.setTimeout(() => gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0)
  }

  const changeThumbCols = (next: ThumbCols) => {
    setThumbCols(next)
    saveThumbCols(next)
  }

  return (
    <div className="space-y-8">
      <section className="grid gap-6 sm:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
        <div className="space-y-3">
          <div
            className={`relative aspect-[3/4] overflow-hidden rounded-xl shadow-lg ring-1 ring-ink/10 ${
              coverVisible ? "bg-transparent" : "bg-paper-deep/40"
            }`}
          >
            {!coverVisible && (
              <span className="absolute inset-0 flex items-center justify-center font-serif text-6xl text-ink-soft/60">
                {initialOf(title)}
              </span>
            )}
            {!coverFailed && (
              <img
                src={coverUrl(bookId, 480, book.mtime)}
                alt={`${title} 封面`}
                className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${
                  coverLoaded ? "opacity-100" : "opacity-0"
                }`}
                onLoad={() => setCoverLoaded(true)}
                onError={() => setCoverFailed(true)}
              />
            )}
          </div>
          <div className="grid gap-2">
            <Link
              to={readTarget}
              className="rounded-lg bg-seal px-4 py-2.5 text-center text-sm font-medium text-[#12110f] shadow-[0_6px_18px_-10px_rgba(217,155,82,0.8)] transition hover:opacity-90"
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
          </div>
        </div>

        <div className="min-w-0">
          <h1 className="break-words font-serif text-2xl font-semibold leading-tight sm:text-3xl">
            {title}
          </h1>
          {book.englishTitle && (
            <p className="mt-1 font-serif text-base italic text-ink-soft">{book.englishTitle}</p>
          )}
          <p className="mt-2 text-sm text-ink-soft">
            <Link
              to={authorPath(book.author)}
              className="transition hover:text-seal hover:underline"
            >
              {book.author || "未知作者"}
            </Link>
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <RatingInput
              value={book.rating}
              disabled={metadataMutation.isPending}
              onRate={(value) => void rate(value)}
            />
            <span className="text-xs text-ink-soft">
              {book.rating > 0 ? `${book.rating} / 5` : "未评分"}
            </span>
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
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => beginEdit(book)}
                disabled={writePending}
                className="rounded-full border border-ink/15 px-3 py-1 text-xs text-ink-soft transition hover:border-ink/30 hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                编辑信息
              </button>
              <button
                type="button"
                onClick={openBookRename}
                disabled={writePending}
                className="rounded-full border border-ink/15 px-3 py-1 text-xs text-ink-soft transition hover:border-ink/30 hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                重命名漫画
              </button>
              <button
                type="button"
                onClick={() => {
                  setTrashError(null)
                  setTrashOpen(true)
                }}
                disabled={writePending}
                className="rounded-full border border-seal/30 px-3 py-1 text-xs text-seal transition hover:bg-seal/10 disabled:opacity-50"
              >
                移入回收站
              </button>
            </div>
          </div>
          {actionError && <p className="mt-2 text-xs text-seal">{actionError}</p>}
          <p className="mt-1.5 text-[11px] text-ink-soft/65">点击星星评分，再点一次可取消。</p>

          <dl className="mt-6 grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
            <InfoRow label="英文标题" value={book.englishTitle || "未填写"} />
            <InfoRow label="页数" value={`${book.pageCount} 页`} />
            <InfoRow label="文件大小" value={formatBytes(book.size)} />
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
            <InfoRow
              label="文件名"
              value={
                <a
                  href={downloadUrl(bookId)}
                  download
                  title="下载原始文件"
                  className="underline decoration-ink/25 underline-offset-2 transition hover:text-seal hover:decoration-seal/50"
                >
                  {book.filename}
                </a>
              }
              mono
            />
            {book.note && <InfoRow label="备注" value={book.note} />}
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
                  active={item.index === currentPage}
                  bookmarked={bookmarked.has(item.index)}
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

      {editing && (
        <Dialog
          title="编辑信息"
          onClose={() => setEditing(false)}
          dismissable={!metadataMutation.isPending}
          wide
          footer={
            <>
              <button
                type="button"
                onClick={() => setEditing(false)}
                disabled={metadataMutation.isPending}
                className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                form={editFormId}
                disabled={metadataMutation.isPending}
                className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#12110f] transition hover:opacity-90 disabled:opacity-50"
              >
                {metadataMutation.isPending ? "保存中…" : "保存"}
              </button>
            </>
          }
        >
          <form
            id={editFormId}
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void saveMetadata()
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="text-ink-soft">标题</span>
                <input
                  value={form.title}
                  onChange={(event) => setForm({ ...form, title: event.target.value })}
                  placeholder={book.title || "留空则使用解析标题"}
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                />
              </label>
              <label className="block text-sm">
                <span className="text-ink-soft">作者</span>
                <input
                  value={form.author}
                  onChange={(event) => setForm({ ...form, author: event.target.value })}
                  placeholder="留空则从文件名解析"
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="text-ink-soft">英文标题</span>
                <input
                  value={form.englishTitle}
                  onChange={(event) => setForm({ ...form, englishTitle: event.target.value })}
                  placeholder="可选，例如：A Silent Voice"
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                />
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="text-ink-soft">标签</span>
                <input
                  value={form.tags}
                  onChange={(event) => setForm({ ...form, tags: event.target.value })}
                  placeholder="用逗号分隔，例如：科幻, 冒险"
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                />
              </label>
              <label className="block text-sm">
                <span className="text-ink-soft">评分</span>
                <select
                  value={form.rating}
                  onChange={(event) => setForm({ ...form, rating: Number(event.target.value) })}
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                >
                  <option value={0}>未评分</option>
                  {[1, 2, 3, 4, 5].map((value) => (
                    <option key={value} value={value}>
                      {"★".repeat(value)} {value} 星
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-sm">
                <span className="text-ink-soft">阅读方向</span>
                <select
                  value={form.direction}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      direction: event.target.value as ReadingDirection | "",
                    })
                  }
                  className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                >
                  <option value="">跟随书库默认</option>
                  <option value="rtl">从右向左</option>
                  <option value="ltr">从左向右</option>
                </select>
              </label>
              <label className="block text-sm sm:col-span-2">
                <span className="text-ink-soft">备注</span>
                <textarea
                  value={form.note}
                  onChange={(event) => setForm({ ...form, note: event.target.value })}
                  rows={2}
                  className="mt-1 w-full resize-y rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
                />
              </label>
            </div>
            {formError && (
              <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
                {formError}
              </p>
            )}
          </form>
        </Dialog>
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

      {bookRenameOpen && (
        <TextFieldDialog
          title="重命名漫画"
          label="文件名"
          value={filenameInput}
          placeholder="新文件名.zip"
          hint="只支持 .zip 或 .cbz；阅读进度与书签会保留。"
          pending={bookRenameMutation.isPending}
          error={bookRenameError}
          onChange={setFilenameInput}
          onSubmit={() => void submitBookRename()}
          onClose={() => setBookRenameOpen(false)}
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
          className={`text-lg leading-none transition disabled:cursor-wait ${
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
  active,
  bookmarked,
  canDelete,
  disabled,
  onRename,
  onDelete,
}: {
  bookId: number
  mtime: number
  page: Page
  active: boolean
  bookmarked: boolean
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
      className={`group relative rounded-lg bg-transparent ring-1 transition ${
        active
          ? "ring-2 ring-amber-500"
          : "ring-ink/10 hover:-translate-y-0.5 hover:ring-ink/30"
      }`}
    >
      <Link
        to={`/books/${bookId}/read?page=${page.index + 1}`}
        className="block overflow-hidden rounded-lg"
        aria-label={`从第 ${page.index + 1} 页开始阅读`}
      >
        <span className="block aspect-square">
          <img
            src={pageImageUrl(bookId, page.index, 240, mtime)}
            alt={`第 ${page.index + 1} 页缩略图`}
            loading="lazy"
            className="h-full w-full object-contain"
          />
        </span>
        <span className="absolute bottom-1 right-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] tabular-nums text-white/90">
          {page.index + 1}
        </span>
        {bookmarked && (
          <span
            className="absolute left-1 top-1 rounded bg-amber-400/90 px-1 py-0.5 text-[9px] text-black/80"
            title="已加书签"
          >
            书签
          </span>
        )}
      </Link>

      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        disabled={disabled}
        aria-label={`第 ${page.index + 1} 页操作`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className="absolute right-1 top-1 z-10 flex h-7 w-7 items-center justify-center rounded-md bg-black/65 text-base leading-none text-white/90 transition hover:bg-black/80 disabled:cursor-wait disabled:opacity-50"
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
            className="block w-full rounded px-2 py-1.5 text-left text-xs text-seal transition hover:bg-seal/10 disabled:cursor-not-allowed disabled:text-ink-soft/40 disabled:hover:bg-transparent"
          >
            删除页
          </button>
        </div>
      )}
    </div>
  )
}

function InfoRow({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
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
        to="/"
        className="mt-6 inline-block rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#12110f] transition hover:opacity-90"
      >
        回到全部漫画
      </Link>
    </div>
  )
}
