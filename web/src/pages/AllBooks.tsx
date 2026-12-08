import { useQuery } from "@tanstack/react-query"
import { ApiError, fetchBooks } from "../api/client"
import BookCard from "../components/BookCard"

export default function AllBooks() {
  const booksQuery = useQuery({ queryKey: ["books"], queryFn: fetchBooks })
  const books = (booksQuery.data ?? []).filter((book) => !book.missing)

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-serif text-2xl font-semibold tracking-wide">全部漫画</h1>
        <p className="mt-1 text-sm text-ink-soft">
          {booksQuery.isLoading ? "正在读取书库…" : `共 ${books.length} 部漫画`}
        </p>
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
        <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }, (_, index) => (
            <div key={index} className="space-y-2">
              <div className="aspect-[3/4] animate-pulse rounded-xl bg-paper-deep/70" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-paper-deep/70" />
              <div className="h-3 w-1/2 animate-pulse rounded bg-paper-deep/50" />
            </div>
          ))}
        </div>
      ) : books.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-ink/20 bg-paper-deep/40 px-6 py-16 text-center text-sm text-ink-soft">
          书库还没有漫画，先去书架扫描吧。
        </p>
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
