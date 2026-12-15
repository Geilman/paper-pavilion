import { Fragment } from "react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { authorPath } from "../lib/authors"
import type { AuthorGroup } from "../lib/bookGroups"
import { groupGridClass } from "../lib/libraryGrid"
import type { GroupCardCols } from "../lib/prefs"
import { formatSizeMB, gradientFor, initialOf } from "../lib/utils"

type AuthorGroupsProps = {
  groups: AuthorGroup[]
  groupCols: GroupCardCols
  onMenu?: (book: Book, x: number, y: number) => void
}

export default function AuthorGroups({
  groups,
  groupCols,
  onMenu,
}: AuthorGroupsProps) {
  const totalBooks = groups.reduce((sum, group) => sum + group.count, 0)
  const rows: AuthorGroup[][] = []
  for (let index = 0; index < groups.length; index += groupCols) {
    rows.push(groups.slice(index, index + groupCols))
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-1.5 pb-3 text-[18px] text-ink-soft">
        <span className="tabular-nums">
          {groups.length} 位作者 · {totalBooks} 部作品
        </span>
      </div>

      <div className="space-y-4">
        {rows.map((row, rowIndex) => (
          <Fragment key={`author-row-${rowIndex}`}>
            <div className={`grid ${groupGridClass(groupCols)} gap-4`}>
              {row.map((group) => (
                <AuthorGroupCard key={group.name} group={group} onMenu={onMenu} />
              ))}
            </div>
          </Fragment>
        ))}
      </div>
    </div>
  )
}

function AuthorGroupCard({
  group,
  onMenu,
}: {
  group: AuthorGroup
  onMenu?: (book: Book, x: number, y: number) => void
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const from = `${location.pathname}${location.search}`

  return (
    <article
      role="link"
      tabIndex={0}
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a,button")) return
        navigate(authorPath(group.name), { state: { from } })
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" || event.target !== event.currentTarget) return
        navigate(authorPath(group.name), { state: { from } })
      }}
      className="group/card cursor-pointer rounded-2xl border border-ink/15 bg-paper-deep/70 p-4 transition duration-200 hover:border-ink/25 hover:bg-paper-deep"
    >
      <div className="flex items-center justify-between gap-3">
        <Link
          to={authorPath(group.name)}
          state={{ from }}
          onClick={(event) => event.stopPropagation()}
          className="min-w-0 flex-1 truncate font-serif text-[22.5px] font-medium text-ink transition hover:text-seal hover:underline"
          title={`查看 ${group.name} 的作者页`}
        >
          {group.name}
        </Link>

        <div className="flex shrink-0 items-center gap-2.5 text-[17.25px] text-ink-soft tabular-nums">
          <span>{group.count} 部作品</span>
          <span
            className="inline-flex items-center gap-1"
            title={
              group.average === null
                ? "全部作品均未评分"
                : `${group.ratedCount} 部已评分，未评分作品不计入均分`
            }
          >
            <span className="text-[#D4882A] dark:text-[#E0A458]" aria-hidden="true">
              ★
            </span>
            {group.average === null ? "—" : group.average.toFixed(1)}
          </span>
        </div>
      </div>

      {group.previews.length > 0 && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {group.previews.map((book) => (
            <PreviewCover key={book.id} book={book} from={from} onMenu={onMenu} />
          ))}
        </div>
      )}
    </article>
  )
}

function PreviewCover({
  book,
  from,
  onMenu,
}: {
  book: Book
  from: string
  onMenu?: (book: Book, x: number, y: number) => void
}) {
  const label = book.title || book.filename
  const { from: gradientFrom, to: gradientTo } = gradientFor(label)
  const rating = Number(book.rating) || 0

  return (
    <Link
      to={`/books/${book.id}`}
      state={{ from }}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => {
        if (!onMenu) return
        event.preventDefault()
        onMenu(book, event.clientX, event.clientY)
      }}
      title={rating > 0 ? `${label} · ★ ${rating}` : label}
      className="group/thumb relative block aspect-[182/257] overflow-hidden rounded-md bg-paper ring-1 ring-ink/15 transition duration-200 hover:-translate-y-0.5 hover:ring-seal/50"
      style={{
        backgroundImage: `linear-gradient(135deg, ${gradientFrom}, ${gradientTo})`,
      }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 flex items-center justify-center font-serif text-[24px] text-white/85 drop-shadow-sm"
      >
        {initialOf(label)}
      </span>
      <img
        src={coverUrl(book.id, 320, book.mtime)}
        alt=""
        loading="lazy"
        className="absolute inset-0 h-full w-full object-cover"
        onError={(event) => {
          event.currentTarget.style.display = "none"
        }}
      />
      <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/60 px-1 py-0.5 text-[12px] tabular-nums text-white/90 opacity-0 backdrop-blur-sm transition group-hover/thumb:opacity-100">
        {formatSizeMB(book.size)}
      </span>
      <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/60 px-1 py-0.5 text-[12px] tabular-nums text-white/90 opacity-0 backdrop-blur-sm transition group-hover/thumb:opacity-100">
        {book.pageCount}P
      </span>
    </Link>
  )
}
