import { Fragment } from "react"
import { Link, useLocation } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { authorPath } from "../lib/authors"
import type { AuthorGroup, PreferenceLevel } from "../lib/bookGroups"
import { groupGridClass, libraryGridClass } from "../lib/libraryGrid"
import type { GroupCardCols, ThumbCols } from "../lib/prefs"
import { formatSizeMB, gradientFor, initialOf } from "../lib/utils"
import BookCard from "./BookCard"

const PREFERENCE: Record<
  PreferenceLevel,
  { label: string; className: string }
> = {
  favorite: {
    label: "偏爱",
    className: "border-seal/40 bg-seal/10 text-seal",
  },
  good: {
    label: "尚可",
    className: "border-ink/15 bg-ink/5 text-ink-soft",
  },
  average: {
    label: "一般",
    className: "border-ink/10 text-ink-soft/75",
  },
  unrated: {
    label: "未评定",
    className: "border-dashed border-ink/20 text-ink-soft/55",
  },
}

type AuthorGroupsProps = {
  groups: AuthorGroup[]
  expanded: Set<string>
  columns: ThumbCols
  groupCols: GroupCardCols
  kind?: "author" | "series"
  onToggle: (name: string) => void
  onToggleAll: () => void
  onMenu?: (book: Book, x: number, y: number) => void
}

export default function AuthorGroups({
  groups,
  expanded,
  columns,
  groupCols,
  kind = "author",
  onToggle,
  onToggleAll,
  onMenu,
}: AuthorGroupsProps) {
  const allExpanded = groups.length > 0 && groups.every((group) => expanded.has(group.name))
  const totalBooks = groups.reduce((sum, group) => sum + group.count, 0)
  const rows: AuthorGroup[][] = []
  for (let index = 0; index < groups.length; index += groupCols) {
    rows.push(groups.slice(index, index + groupCols))
  }

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-1.5 pb-3 text-[18px] text-ink-soft">
        <span className="tabular-nums">
          {groups.length} {kind === "series" ? "个系列" : "位作者"} · {totalBooks} 部作品
        </span>
        <button
          type="button"
          onClick={onToggleAll}
          className="rounded-full border border-ink/15 px-2.5 py-1 text-[17.25px] transition hover:border-ink/25 hover:bg-ink/5 hover:text-ink"
        >
          {allExpanded ? "全部折叠" : "全部展开"}
        </button>
      </div>

      <div className="space-y-4">
        {rows.map((row, rowIndex) => {
          const startIndex = rowIndex * groupCols
          return (
            <Fragment key={`${kind}-row-${rowIndex}`}>
              <div className={`grid ${groupGridClass(groupCols)} gap-4`}>
                {row.map((group, index) => (
                  <AuthorGroupCard
                    key={group.name}
                    group={group}
                    index={startIndex + index}
                    expanded={expanded.has(group.name)}
                    kind={kind}
                    onToggle={() => onToggle(group.name)}
                    onMenu={onMenu}
                  />
                ))}
              </div>
              {row
                .filter((group) => expanded.has(group.name))
                .map((group) => {
                  const index = groups.indexOf(group)
                  const contentId = `${kind}-group-${index}`
                  return (
                    <div
                      key={`${kind}-expanded-${group.name}`}
                      id={contentId}
                      className="rounded-2xl border border-ink/10 bg-paper-deep/40 p-3 sm:p-4"
                    >
                      <div className="mb-3 flex items-center justify-between gap-2 text-[17.25px] text-ink-soft">
                        <span className="truncate">{group.name} · 全部作品</span>
                        <span className="shrink-0 tabular-nums">{group.count} 部</span>
                      </div>
                      <div
                        className={`grid ${libraryGridClass(columns)} gap-x-3.5 gap-y-[18px] sm:gap-x-5`}
                      >
                        {group.books.map((book) => (
                          <BookCard key={book.id} book={book} onMenu={onMenu} />
                        ))}
                      </div>
                    </div>
                  )
                })}
            </Fragment>
          )
        })}
      </div>
    </div>
  )
}

function AuthorGroupCard({
  group,
  index,
  expanded,
  kind,
  onToggle,
  onMenu,
}: {
  group: AuthorGroup
  index: number
  expanded: boolean
  kind: "author" | "series"
  onToggle: () => void
  onMenu?: (book: Book, x: number, y: number) => void
}) {
  const location = useLocation()
  const preference = PREFERENCE[group.preference]
  const contentId = `${kind}-group-${index}`

  return (
    <article
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("a,button")) return
        onToggle()
      }}
      className={`group/card cursor-pointer rounded-2xl border bg-paper-deep/70 p-4 transition duration-200 hover:border-ink/25 hover:bg-paper-deep ${
        expanded ? "border-seal/40" : "border-ink/15"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {kind === "author" ? (
            <Link
              to={authorPath(group.name)}
              onClick={(event) => event.stopPropagation()}
              className="block truncate font-serif text-[22.5px] font-medium text-ink transition hover:text-seal hover:underline"
              title={`查看 ${group.name} 的作者页`}
            >
              {group.name}
            </Link>
          ) : (
            <span className="block truncate font-serif text-[22.5px] font-medium text-ink">
              {group.name}
            </span>
          )}

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[17.25px] text-ink-soft">
            <span className="tabular-nums">{group.count} 部作品</span>
            <span
              className="inline-flex items-center gap-1 tabular-nums"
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
            <span
              className={`rounded-full border px-2 py-0.5 text-[16.5px] ${preference.className}`}
            >
              {preference.label}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation()
            onToggle()
          }}
          aria-expanded={expanded}
          aria-controls={contentId}
          aria-label={`${expanded ? "收起" : "展开"} ${group.name}`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-ink/5 hover:text-ink"
        >
          <svg
            viewBox="0 0 24 24"
            className={`h-4 w-4 transition-transform duration-200 ${expanded ? "rotate-90" : ""}`}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>

      {group.previews.length > 0 && (
        <div className="mt-3 grid grid-cols-4 gap-2">
          {group.previews.map((book) => (
            <PreviewCover
              key={book.id}
              book={book}
              from={`${location.pathname}${location.search}`}
              onMenu={onMenu}
            />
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
