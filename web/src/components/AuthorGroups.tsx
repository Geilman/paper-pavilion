import { Link } from "react-router-dom"
import { coverUrl, type Book } from "../api/client"
import { authorPath } from "../lib/authors"
import type { AuthorGroup, PreferenceLevel } from "../lib/bookGroups"
import { libraryGridClass } from "../lib/libraryGrid"
import type { ThumbCols } from "../lib/prefs"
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
  filteredAuthor: string
  columns: ThumbCols
  kind?: "author" | "series"
  onToggle: (name: string) => void
  onToggleAll: () => void
  onOnlyAuthor: (name: string) => void
  onMenu?: (book: Book, x: number, y: number) => void
}

export default function AuthorGroups({
  groups,
  expanded,
  filteredAuthor,
  columns,
  kind = "author",
  onToggle,
  onToggleAll,
  onOnlyAuthor,
  onMenu,
}: AuthorGroupsProps) {
  const allExpanded = groups.length > 0 && groups.every((group) => expanded.has(group.name))
  const totalBooks = groups.reduce((sum, group) => sum + group.count, 0)

  return (
    <div>
      <div className="flex items-center justify-between gap-3 px-1.5 pb-2 text-[18px] text-ink-soft">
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

      <div className="divide-y divide-ink/10">
        {groups.map((group, index) => (
          <AuthorGroupRow
            key={group.name}
            group={group}
            index={index}
            expanded={expanded.has(group.name)}
            filteredAuthor={filteredAuthor}
            columns={columns}
            kind={kind}
            onToggle={() => onToggle(group.name)}
            onOnlyAuthor={() => onOnlyAuthor(group.name)}
            onMenu={onMenu}
          />
        ))}
      </div>
    </div>
  )
}

function AuthorGroupRow({
  group,
  index,
  expanded,
  filteredAuthor,
  columns,
  kind,
  onToggle,
  onOnlyAuthor,
  onMenu,
}: {
  group: AuthorGroup
  index: number
  expanded: boolean
  filteredAuthor: string
  columns: ThumbCols
  kind: "author" | "series"
  onToggle: () => void
  onOnlyAuthor: () => void
  onMenu?: (book: Book, x: number, y: number) => void
}) {
  const preference = PREFERENCE[group.preference]
  const contentId = `${kind}-group-${index}`
  const headerTone =
    group.preference === "average" || group.preference === "unrated"
      ? "opacity-80 transition hover:opacity-100"
      : "rounded-lg transition hover:bg-ink/[0.03]"

  return (
    <section className="py-1.5">
      <div
        className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-1.5 py-1 ${headerTone}`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={contentId}
            aria-label={`${expanded ? "收起" : "展开"} ${group.name}`}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-ink-soft transition hover:bg-ink/5 hover:text-ink"
          >
            <svg
              viewBox="0 0 24 24"
              className={`h-3.5 w-3.5 transition-transform duration-200 ${expanded ? "rotate-90" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m9 6 6 6-6 6" />
            </svg>
          </button>

          <div className="min-w-0">
            {kind === "author" ? (
              <Link
                to={authorPath(group.name)}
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
            <span className="text-[17.25px] text-ink-soft">{group.count} 部</span>
          </div>

          {group.previews.length > 0 && (
            <button
              type="button"
              onClick={onToggle}
              aria-label={`${expanded ? "收起" : "展开"} ${group.name} 的封面`}
              className={`ml-1 flex shrink-0 items-center gap-1 rounded-md p-0.5 transition hover:bg-ink/5 ${
                expanded ? "opacity-35" : ""
              }`}
            >
              {group.previews.map((book, previewIndex) => (
                <MiniCover key={book.id} book={book} hideOnMobile={previewIndex >= 2} />
              ))}
            </button>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span
            className="inline-flex items-center gap-1 text-[18.75px] tabular-nums text-ink-soft"
            title={
              group.average === null
                ? "全部作品均未评分"
                : `${group.ratedCount} 部已评分`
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
          {filteredAuthor !== group.name && !(kind === "series" && group.name === "未归类") && (
            <button
              type="button"
              onClick={onOnlyAuthor}
              className="rounded-full border border-ink/15 px-2.5 py-0.5 text-[16.5px] text-ink-soft transition hover:border-seal/40 hover:bg-seal/10 hover:text-seal"
            >
              {kind === "series" ? "只看此系列" : "只看 TA"}
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <div
          id={contentId}
          className={`grid ${libraryGridClass(columns)} gap-x-3.5 gap-y-[18px] pb-5 pt-3 sm:gap-x-5 sm:pl-9`}
        >
          {group.books.map((book) => (
            <BookCard key={book.id} book={book} onMenu={onMenu} />
          ))}
        </div>
      )}
    </section>
  )
}

function MiniCover({ book, hideOnMobile = false }: { book: Book; hideOnMobile?: boolean }) {
  return (
    <img
      src={coverUrl(book.id, 160, book.mtime)}
      alt=""
      loading="lazy"
      className={`aspect-[182/257] w-7 rounded-[3px] bg-paper-deep object-cover ring-1 ring-ink/15 ${
        hideOnMobile ? "hidden sm:block" : ""
      }`}
      onError={(event) => {
        event.currentTarget.style.visibility = "hidden"
      }}
    />
  )
}
