import { Link, useLocation } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { formatCompactDate, formatSizeMB, gradientFor, initialOf } from "../lib/utils"

export function RatingStars({ rating }: { rating: number }) {
  const value = Math.max(0, Math.min(5, Math.round(rating)))
  return (
    <span
      className="whitespace-nowrap text-[16.5px] tracking-[0.08em] text-[#D4882A] dark:text-[#E0A458]"
      aria-label={`评分 ${value} 星`}
      title={`评分 ${value} 星`}
    >
      {"★".repeat(value)}
      <span className="text-ink/15">{"★".repeat(5 - value)}</span>
    </span>
  )
}

function CardRating({ rating }: { rating: number }) {
  const value = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)))
  if (value === 0) return null
  return (
    <span
      className="whitespace-nowrap text-[13.5px] tracking-[0.06em] text-[#D4882A] dark:text-[#E0A458]"
      aria-label={`评分 ${value} 星`}
      title={`评分 ${value} 星`}
    >
      {"★".repeat(value)}
    </span>
  )
}

export default function BookCard({
  book,
  onMenu,
}: {
  book: Book
  onMenu?: (book: Book, x: number, y: number) => void
}) {
  const location = useLocation()
  const label = book.title || book.filename
  const { from, to } = gradientFor(label)

  return (
    <Link
      to={`/books/${book.id}`}
      state={{ from: `${location.pathname}${location.search}` }}
      className="group block min-w-0 outline-none"
      aria-label={`查看 ${label}`}
      onContextMenu={(event) => {
        if (!onMenu) return
        event.preventDefault()
        onMenu(book, event.clientX, event.clientY)
      }}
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

        <span className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[15px] tabular-nums text-white/85 opacity-0 backdrop-blur-sm transition duration-300 group-hover:opacity-100">
          {formatCompactDate(book.addedAt)}
        </span>
        {book.uncensored && (
          <span className="pointer-events-none absolute right-2 top-2 rounded-md bg-red-600/75 px-1.5 py-0.5 text-[15px] font-medium text-white backdrop-blur-sm">
            无修正
          </span>
        )}
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[15px] tabular-nums text-white/90 opacity-0 backdrop-blur-sm transition duration-300 group-hover:opacity-100">
          {formatSizeMB(book.size)}
        </span>
        <span className="pointer-events-none absolute bottom-2 right-2 rounded-md bg-black/60 px-1.5 py-0.5 text-[15px] tabular-nums text-white/90 opacity-0 backdrop-blur-sm transition duration-300 group-hover:opacity-100">
          {book.pageCount}P
        </span>
      </div>

      <div className="mt-2.5 flex min-h-[1.15em] items-center justify-center">
        <CardRating rating={book.rating} />
      </div>
      <h3
        className="mt-1 line-clamp-2 min-h-[2.75em] text-[18px] font-medium leading-snug text-ink"
        title={book.title}
      >
        {book.title || "未命名"}
      </h3>
    </Link>
  )
}
