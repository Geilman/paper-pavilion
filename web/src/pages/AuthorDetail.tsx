import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useRef, useState } from "react"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ApiError, fetchAuthor, trashBook, type Book } from "../api/client"
import { formatAuthorName } from "../lib/authors"
import BookCard from "../components/BookCard"
import ListPagingFooter, { useListPaging } from "../components/ListPagingFooter"
import BookContextMenu from "../components/BookContextMenu"
import AuthorMetadataDialog from "../components/AuthorMetadataDialog"
import BookMetadataDialog from "../components/BookMetadataDialog"
import { Dialog } from "../components/Dialog"

const BOOKS_PER_PAGE = 24

export default function AuthorDetail() {
  const { name = "" } = useParams()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [menu, setMenu] = useState<{ book: Book; x: number; y: number } | null>(null)
  const [editingBook, setEditingBook] = useState<Book | null>(null)
  const [deletingBook, setDeletingBook] = useState<Book | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingAuthor, setEditingAuthor] = useState(false)
  const authorQuery = useQuery({
    queryKey: ["author", name],
    queryFn: () => fetchAuthor(name),
    enabled: Boolean(name),
    retry: false,
  })

  const bookPaging = useListPaging(authorQuery.data?.books.length ?? 0, BOOKS_PER_PAGE)
  const worksRef = useRef<HTMLElement | null>(null)

  const trashMutation = useMutation({
    mutationFn: (book: Book) => trashBook(book.id),
    onSuccess: (_, book) => {
      queryClient.removeQueries({ queryKey: ["book", book.id] })
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["tags"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
      setDeletingBook(null)
      setDeleteError(null)
      if (authorQuery.data && authorQuery.data.books.length <= 1) {
        navigate("/")
        return
      }
      void queryClient.invalidateQueries({ queryKey: ["author", name] })
      setNotice(`已移入回收站：${book.title || book.filename}`)
      window.setTimeout(() => setNotice(null), 4000)
    },
    onError: (error) => {
      setDeleteError(error instanceof ApiError ? error.message : "删除失败，请稍后重试")
    },
  })

  const openBookMenu = (book: Book, x: number, y: number) => {
    setMenu({ book, x, y })
  }

  if (authorQuery.isPending) return <AuthorLoading />

  if (authorQuery.isError) {
    const message =
      authorQuery.error instanceof ApiError && authorQuery.error.code === "author_not_found"
        ? "找不到这位作者"
        : "作者资料加载失败"
    return (
      <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-20 text-center">
        <p className="font-serif text-xl">{message}</p>
        <Link
          to="/"
          className="mt-6 inline-block rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90"
        >
          回到书库
        </Link>
      </div>
    )
  }

  const author = authorQuery.data
  const visibleBooks = author.books.slice(bookPaging.start, bookPaging.end)
  const goToBookPage = (next: number) => {
    bookPaging.setPage(next)
    window.setTimeout(() => worksRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 0)
  }
  return (
    <div className="space-y-9">
      <header className="border-b border-ink/15 pb-6 sm:pb-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-[0.24em] text-ink-soft/70">作者</p>
            <h1 className="mt-2 break-words font-display text-3xl leading-tight sm:text-4xl">
              {formatAuthorName(author.name)}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setEditingAuthor(true)}
            className="shrink-0 rounded-full bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90"
          >
            编辑信息
          </button>
        </div>
        <dl className="mt-5 grid gap-x-10 gap-y-2 text-sm sm:grid-cols-3">
          <div className="flex min-w-0 items-baseline gap-3">
            <dt className="shrink-0 text-ink-soft">英文名</dt>
            <dd className={author.englishName ? "break-words" : "text-ink-soft/55"}>
              {author.englishName ? formatAuthorName(author.englishName) : "未填写"}
            </dd>
          </div>
          <div className="flex min-w-0 items-baseline gap-3">
            <dt className="shrink-0 text-ink-soft">日文名</dt>
            <dd className={author.japaneseName ? "break-words" : "text-ink-soft/55"}>
              {author.japaneseName || "未填写"}
            </dd>
          </div>
          <div className="flex min-w-0 items-baseline gap-3">
            <dt className="shrink-0 text-ink-soft">作品</dt>
            <dd className="tabular-nums">{author.count} 部</dd>
          </div>
        </dl>
        {author.aliases.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-1.5 text-xs text-ink-soft">
            <span>别名</span>
            {author.aliases.map((alias) => (
              <span
                key={alias}
                className="rounded-full border border-ink/15 bg-paper-deep/60 px-2 py-0.5"
              >
                {alias}
              </span>
            ))}
          </div>
        )}
      </header>

      <section ref={worksRef} className="scroll-mt-20">
        <h2 className="mb-4 font-serif text-xl font-semibold">全部作品</h2>
        {author.books.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px] sm:grid-cols-3 sm:gap-x-[22px] sm:gap-y-[30px] md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {visibleBooks.map((book) => (
                <BookCard key={book.id} book={book} onMenu={openBookMenu} />
              ))}
            </div>
            <ListPagingFooter
              paging={bookPaging.paging}
              page={bookPaging.page}
              pageCount={bookPaging.pageCount}
              hasMore={bookPaging.hasMore}
              onLoadMore={bookPaging.loadMore}
              onPageChange={goToBookPage}
              rangeLabel={`第 ${bookPaging.page} / ${bookPaging.pageCount} 页 · 共 ${author.books.length} 部`}
            />
          </>
        ) : (
          <p className="rounded-xl border border-ink/15 bg-paper-deep/40 px-5 py-10 text-center text-sm text-ink-soft">
            暂无作品
          </p>
        )}
      </section>

      {notice && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-ink/15 bg-paper-deep px-4 py-2 text-sm text-ink shadow-xl"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="ml-3 text-ink-soft hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      {menu && (
        <BookContextMenu
          book={menu.book}
          x={menu.x}
          y={menu.y}
          onEdit={() => {
            setEditingBook(menu.book)
            setMenu(null)
          }}
          onDelete={() => {
            setDeleteError(null)
            setDeletingBook(menu.book)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
        />
      )}

      {deletingBook && (
        <Dialog
          title="移入回收站"
          onClose={() => {
            if (!trashMutation.isPending) setDeletingBook(null)
          }}
          dismissable={!trashMutation.isPending}
          footer={
            <>
              <button
                type="button"
                onClick={() => setDeletingBook(null)}
                disabled={trashMutation.isPending}
                className="rounded-full px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => trashMutation.mutate(deletingBook)}
                disabled={trashMutation.isPending}
                className="rounded-full bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:opacity-50"
              >
                {trashMutation.isPending ? "正在移动…" : "移入回收站"}
              </button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink">
            确定删除《{deletingBook.title || deletingBook.filename}》？
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">
            文件会移到书库回收站，可稍后在设置页恢复。
          </p>
          {deleteError && (
            <p role="alert" className="mt-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
              {deleteError}
            </p>
          )}
        </Dialog>
      )}

      {editingAuthor && (
        <AuthorMetadataDialog
          key={author.name}
          author={author}
          onClose={() => setEditingAuthor(false)}
        />
      )}

      {editingBook && (
        <BookMetadataDialog
          key={editingBook.id}
          book={editingBook}
          onClose={() => setEditingBook(null)}
          onSaved={() => {
            void queryClient.invalidateQueries({ queryKey: ["author", name] })
          }}
        />
      )}
    </div>
  )
}

function AuthorLoading() {
  return (
    <div className="space-y-8">
      <div className="space-y-3 border-b border-ink/15 pb-8">
        <div className="h-3 w-14 animate-pulse rounded bg-paper-deep/70" />
        <div className="h-9 w-48 animate-pulse rounded bg-paper-deep/70" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-paper-deep/60" />
      </div>
      <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="aspect-[182/257] animate-pulse rounded-[10px] bg-paper-deep" />
        ))}
      </div>
    </div>
  )
}
