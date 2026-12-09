import { Link } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { formatCompactDate, gradientFor, initialOf } from "../lib/utils"

export function RatingStars({ rating }: { rating: number }) {
  const value = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <span
      className="whitespace-nowrap text-[11px] tracking-[0.08em] text-[#D4882A] dark:text-[#E0A458]"
      aria-label={`评分 ${value} 星`}
      title={`评分 ${value} 星`}
    >
      {"★".repeat(value)}
      <span className="text-ink/15">{"★".repeat(5 - value)}</span>
    </span>
  )
}

export default function BookCard({ book }: { book: Book }) {
  const label = book.title || book.filename
  const { from, to } = gradientFor(label)

  return (
    <Link
      to={`/books/${book.id}`}
      className="group block min-w-0 outline-none"
      aria-label={`查看 ${label}`}
    >
      <div
        className="relative aspect-[182/257] overflow-hidden rounded-[10px] bg-paper-deep shadow-[0_1px_2px_rgba(0,0,0,0.06)] ring-1 ring-ink/15 transition duration-300 ease-out group-hover:-translate-y-[5px] group-hover:shadow-[0_18px_32px_-16px_rgba(0,0,0,0.35)] group-focus-visible:ring-2 group-focus-visible:ring-seal"
        style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
      >
        <span className="absolute inset-0 flex items-center justify-center font-serif text-4xl text-white/85 drop-shadow-sm">
          {initialOf(label)}
        </span>
        <img
          src={coverUrl(book.id, 480, book.mtime)}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full object-cover transition duration-500 ease-out group-hover:scale-[1.035]"
          onError={(event) => {
            event.currentTarget.style.display = "none"
          }}
        />

        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] tabular-nums text-white/85 opacity-0 backdrop-blur-sm transition duration-300 group-hover:opacity-100">
          {formatCompactDate(book.addedAt)}
        </span>
        <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] tabular-nums text-white/85 opacity-0 backdrop-blur-sm transition duration-300 group-hover:opacity-100">
          {book.pageCount} 页
        </span>

        <span className="pointer-events-none absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-black/65 via-black/10 to-transparent opacity-0 transition duration-300 group-hover:opacity-100" />
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex translate-y-1.5 justify-center pb-3 opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100">
          <span className="rounded-full bg-seal px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-[#12110f] shadow-lg">
            开始阅读
          </span>
        </span>
      </div>

      <h3
        className="mt-2.5 line-clamp-2 text-[14px] font-medium leading-snug text-ink"
        title={book.title}
      >
        {book.title || "未命名"}
      </h3>
      <div className="mt-1 flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[12px] text-ink-soft">
          {book.author || "未知作者"}
        </p>
        <RatingStars rating={book.rating} />
      </div>
    </Link>
  )
}
