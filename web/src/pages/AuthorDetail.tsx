import { useQuery } from "@tanstack/react-query"
import { Link, useParams } from "react-router-dom"
import { ApiError, fetchAuthor } from "../api/client"
import BookCard from "../components/BookCard"

export default function AuthorDetail() {
  const { name = "" } = useParams()
  const authorQuery = useQuery({
    queryKey: ["author", name],
    queryFn: () => fetchAuthor(name),
    enabled: Boolean(name),
    retry: false,
  })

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
          className="mt-6 inline-block rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#12110f] transition hover:opacity-90"
        >
          回到书库
        </Link>
      </div>
    )
  }

  const author = authorQuery.data
  return (
    <div className="space-y-9">
      <header className="border-b border-ink/10 pb-6 sm:pb-8">
        <p className="text-xs uppercase tracking-[0.24em] text-ink-soft/70">作者</p>
        <h1 className="mt-2 break-words font-serif text-3xl font-semibold leading-tight sm:text-4xl">
          {author.name}
        </h1>
        <dl className="mt-5 grid gap-x-10 gap-y-2 text-sm sm:grid-cols-3">
          <div className="flex min-w-0 items-baseline gap-3">
            <dt className="shrink-0 text-ink-soft">英文名</dt>
            <dd className={author.englishName ? "break-words" : "text-ink-soft/55"}>
              {author.englishName || "未填写"}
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
                className="rounded-full border border-ink/10 bg-paper-deep/60 px-2 py-0.5"
              >
                {alias}
              </span>
            ))}
          </div>
        )}
      </header>

      <section>
        <h2 className="mb-4 font-serif text-xl font-semibold">全部作品</h2>
        {author.books.length > 0 ? (
          <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px] sm:grid-cols-3 sm:gap-x-[22px] sm:gap-y-[30px] md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {author.books.map((book, index) => (
              <BookCard key={book.id} book={book} index={index + 1} />
            ))}
          </div>
        ) : (
          <p className="rounded-xl border border-ink/10 bg-paper-deep/40 px-5 py-10 text-center text-sm text-ink-soft">
            暂无作品
          </p>
        )}
      </section>
    </div>
  )
}

function AuthorLoading() {
  return (
    <div className="space-y-8">
      <div className="space-y-3 border-b border-ink/10 pb-8">
        <div className="h-3 w-14 animate-pulse rounded bg-paper-deep/70" />
        <div className="h-9 w-48 animate-pulse rounded bg-paper-deep/70" />
        <div className="h-4 w-80 max-w-full animate-pulse rounded bg-paper-deep/60" />
      </div>
      <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px] sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="aspect-[3/4.2] animate-pulse rounded-[10px] bg-paper-deep" />
        ))}
      </div>
    </div>
  )
}
