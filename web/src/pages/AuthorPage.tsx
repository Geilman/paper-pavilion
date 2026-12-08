import { useQuery } from "@tanstack/react-query"
import { Link, useParams } from "react-router-dom"
import { ApiError, fetchBooks } from "../api/client"
import BookCard from "../components/BookCard"
import { initialOf } from "../lib/utils"

export default function AuthorPage() {
  const { name = "" } = useParams<{ name: string }>()
  const booksQuery = useQuery({ queryKey: ["books"], queryFn: fetchBooks })
  const works = (booksQuery.data ?? []).filter((book) => !book.missing && book.author === name)

  return (
    <div className="space-y-6">
      <div>
        <Link to="/" className="text-sm text-ink-soft transition hover:text-ink">
          ← 回到书架
        </Link>
      </div>

      <header className="flex items-center gap-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-paper-deep font-serif text-xl">
          {initialOf(name || "作")}
        </span>
        <div className="min-w-0">
          <h1 className="truncate font-serif text-2xl font-semibold tracking-wide">
            {name || "未知作者"}
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {booksQuery.isLoading ? "正在读取作品…" : `${works.length} 部作品`}
          </p>
        </div>
      </header>

      {booksQuery.isError ? (
        <div className="rounded-2xl border border-ink/15 bg-paper-deep/40 px-6 py-12 text-center">
          <p className="text-sm text-ink-soft">
            {booksQuery.error instanceof ApiError ? booksQuery.error.message : "作品加载失败"}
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
        <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="space-y-2">
              <div className="aspect-[3/4] animate-pulse rounded-xl bg-paper-deep/70" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-paper-deep/70" />
            </div>
          ))}
        </div>
      ) : works.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/20 bg-paper-deep/40 px-6 py-16 text-center text-sm text-ink-soft">
          这位作者名下暂无作品。
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {works.map((book) => (
            <BookCard key={book.id} book={book} />
          ))}
        </div>
      )}
    </div>
  )
}
