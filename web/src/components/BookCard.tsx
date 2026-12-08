import { Link } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { gradientFor, initialOf } from "../lib/utils"

export function RatingStars({ rating }: { rating: number }) {
  const value = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <span
      className="whitespace-nowrap text-[10px] tracking-[0.1em] text-amber-700/80 sm:text-xs dark:text-amber-400/80"
      aria-label={`评分 ${value} 星`}
      title={`评分 ${value} 星`}
    >
      {"★".repeat(value)}
      <span className="text-ink-soft/30">{"★".repeat(5 - value)}</span>
    </span>
  )
}

export default function BookCard({ book }: { book: Book }) {
  const label = book.title || book.filename
  const { from, to } = gradientFor(label)

  return (
    <Link to={`/books/${book.id}`} className="group block" aria-label={`查看 ${label}`}>
      <div
        className="relative aspect-[3/4] overflow-hidden rounded-xl shadow-sm ring-1 ring-ink/10 transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-md"
        style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
      >
        <span className="absolute inset-0 flex items-center justify-center font-serif text-4xl text-white/85 drop-shadow-sm">
          {initialOf(label)}
        </span>
        <img
          src={coverUrl(book.id, 480, book.mtime)}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover"
          onError={(event) => {
            event.currentTarget.style.display = "none"
          }}
        />
        <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/25 to-transparent" />
        <span className="absolute inset-x-0 bottom-0 flex translate-y-1 items-center justify-center bg-black/45 py-1.5 text-xs text-white/90 opacity-0 backdrop-blur-sm transition group-hover:translate-y-0 group-hover:opacity-100">
          查看详情
        </span>
      </div>

      <h3 className="mt-2 line-clamp-2 text-sm font-medium leading-snug" title={book.title}>
        {book.title || "未命名"}
      </h3>
      <p className="mt-0.5 truncate text-xs text-ink-soft">{book.author || "未知作者"}</p>
      <div className="mt-1 flex items-center justify-between gap-2 text-xs text-ink-soft">
        <span className="whitespace-nowrap">{book.pageCount} 页</span>
        <RatingStars rating={book.rating} />
      </div>
    </Link>
  )
}
