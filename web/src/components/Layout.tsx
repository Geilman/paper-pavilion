import { useState } from "react"
import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom"
import { fetchAuthor, fetchAuthors, fetchBook, fetchLibraryStats } from "../api/client"
import {
  readAllBooksView,
  saveAllBooksView,
  type AllBooksView,
} from "../lib/prefs"
import type { BooksOutletContext } from "../lib/layout"
import { authorPath, formatAuthorName } from "../lib/authors"

const VIEW_BUTTON =
  "inline-flex items-center gap-[3px] rounded-full px-[6px] py-[3px] text-[9.375px] transition sm:gap-1.5 sm:px-3 sm:py-1.5 sm:text-[18.75px]"
const VIEW_BUTTON_ACTIVE = "bg-white text-ink shadow-sm dark:bg-white/10"
const VIEW_BUTTON_IDLE = "text-ink-soft hover:text-ink"

const ICON_BUTTON =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full border border-ink/15 bg-paper-deep text-ink-soft transition hover:border-ink/20 hover:bg-white hover:text-ink dark:hover:bg-white/10 sm:h-12 sm:w-12"

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [view, setView] = useState<AllBooksView>(readAllBooksView)
  const statsQuery = useQuery({
    queryKey: ["books", "stats"],
    queryFn: fetchLibraryStats,
  })
  const isHome = location.pathname === "/"
  const isSettings =
    location.pathname === "/settings" || location.pathname === "/settings/"
  const authorsQuery = useQuery({
    queryKey: ["authors"],
    queryFn: fetchAuthors,
    enabled: isHome && view === "group",
  })
  const detailMatch = location.pathname.match(/^\/books\/(\d+)\/?$/)
  const isBookDetail = detailMatch !== null
  const detailBookId = detailMatch ? Number(detailMatch[1]) : 0
  const detailBookQuery = useQuery({
    queryKey: ["book", detailBookId],
    queryFn: () => fetchBook(detailBookId),
    enabled: detailBookId > 0,
  })
  const detailBook = detailBookQuery.data
  const authorMatch = location.pathname.match(/^\/authors\/([^/]+)\/?$/)
  const isAuthorPage = authorMatch !== null
  const authorParam = authorMatch ? safeDecode(authorMatch[1]) : ""
  const authorPageQuery = useQuery({
    queryKey: ["author", authorParam],
    queryFn: () => fetchAuthor(authorParam),
    enabled: authorParam.length > 0,
    retry: false,
  })
  const authorDisplayName = authorPageQuery.data?.name || authorParam

  const goBack = () => {
    const from = (location.state as { from?: unknown } | null)?.from
    const target = typeof from === "string" ? from : ""
    if (target && target !== location.pathname && !target.startsWith("/books/")) {
      navigate(target)
      return
    }
    navigate("/")
  }

  const leaveSettings = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx
    if (typeof idx === "number" && idx > 0) {
      navigate(-1)
      return
    }
    navigate("/")
  }

  const changeView = (next: AllBooksView) => {
    setView(next)
    saveAllBooksView(next)
    if (!isHome) navigate("/")
  }

  const outletContext: BooksOutletContext = { view }

  return (
    <div className="relative min-h-dvh overflow-x-clip text-ink">
      <div
        aria-hidden="true"
        className={`pointer-events-none ${isHome ? "fixed" : "absolute"} inset-x-0 top-0 z-0 h-32 bg-gradient-to-b from-paper via-paper/70 to-transparent backdrop-blur-2xl sm:h-40`}
        style={{
          WebkitMaskImage:
            "linear-gradient(to bottom, black 0%, black 38%, transparent 100%)",
          maskImage: "linear-gradient(to bottom, black 0%, black 38%, transparent 100%)",
        }}
      />
      <div className="relative z-10 mx-auto w-full max-w-[1380px] px-4 pb-14 pt-5 sm:px-8 sm:pb-[72px] sm:pt-11">
        <header
          className={`relative z-20 mb-5 ${
            isHome
              ? "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:justify-between"
              : "flex flex-nowrap items-center justify-between gap-2"
          } sm:mb-6 sm:flex-wrap sm:gap-x-6 sm:gap-y-4`}
        >
          {isBookDetail || isAuthorPage ? (
            <nav
              aria-label="面包屑"
              className="flex min-w-0 flex-1 items-center gap-2 text-[20.25px] text-ink-soft"
            >
              <button
                type="button"
                onClick={goBack}
                className="shrink-0 transition hover:text-ink hover:underline"
              >
                漫画库
              </button>
              <span className="shrink-0 text-ink/30" aria-hidden="true">
                /
              </span>
              {isBookDetail ? (
                <>
                  {detailBook ? (
                    <Link
                      to={authorPath(detailBook.author)}
                      className="max-w-[42vw] truncate transition hover:text-ink hover:underline sm:max-w-[220px]"
                    >
                      {formatAuthorName(detailBook.author || "未知作者")}
                    </Link>
                  ) : (
                    <span className="shrink-0 text-ink/40">…</span>
                  )}
                  <span className="shrink-0 text-ink/30" aria-hidden="true">
                    /
                  </span>
                  <span
                    className="hidden min-w-0 truncate font-semibold text-ink sm:inline"
                    aria-current="page"
                  >
                    {detailBook ? detailBook.title : "…"}
                  </span>
                </>
              ) : (
                <span
                  className="min-w-0 truncate font-semibold text-ink"
                  aria-current="page"
                >
                  {authorDisplayName ? formatAuthorName(authorDisplayName) : "…"}
                </span>
              )}
            </nav>
          ) : (
            <div className="col-start-1 row-start-1 flex min-w-0 items-baseline gap-3 sm:col-auto sm:row-auto">
              <Link
                to="/"
                className="shrink-0 font-display text-2xl tracking-[0.06em] text-ink"
              >
                纸间阁
              </Link>
              <span className="h-3.5 w-px shrink-0 bg-ink/15" aria-hidden="true" />
              <span className="truncate text-[19.5px] tabular-nums text-ink-soft">
                {isHome && view === "group"
                  ? authorsQuery.isPending
                    ? "正在读取作者…"
                    : authorsQuery.isError
                      ? "作者读取失败"
                      : `共 ${authorsQuery.data?.length ?? 0} 位作者`
                  : statsQuery.isPending
                    ? "正在读取书库…"
                    : statsQuery.isError
                      ? "书库读取失败"
                      : `共 ${statsQuery.data ?? 0} 部漫画`}
              </span>
            </div>
          )}

          <div
            className={
              isHome
                ? "contents sm:flex sm:items-center sm:justify-end sm:gap-2.5"
                : "flex shrink-0 items-center justify-end gap-2.5"
            }
          >
            {isHome && (
              <div
                className="col-span-2 row-start-2 inline-flex w-fit items-center justify-self-center rounded-full border border-ink/15 bg-paper-deep p-[1.5px] sm:col-auto sm:row-auto sm:p-[3px]"
                role="group"
                aria-label="视图切换"
              >
                <ViewButton
                  active={view === "grid"}
                  label="封面"
                  onClick={() => changeView("grid")}
                  icon={
                    <>
                      <rect x="3" y="3" width="7" height="7" rx="1" />
                      <rect x="14" y="3" width="7" height="7" rx="1" />
                      <rect x="3" y="14" width="7" height="7" rx="1" />
                      <rect x="14" y="14" width="7" height="7" rx="1" />
                    </>
                  }
                />
                <ViewButton
                  active={view === "group"}
                  label="分组"
                  onClick={() => changeView("group")}
                  icon={
                    <>
                      <rect x="3" y="4" width="7" height="6" rx="1" />
                      <rect x="3" y="14" width="7" height="6" rx="1" />
                      <path d="M14 7h7M14 17h7" />
                    </>
                  }
                />
                <ViewButton
                  active={view === "list"}
                  label="列表"
                  onClick={() => changeView("list")}
                  icon={
                    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                  }
                />
              </div>
            )}

            {isSettings ? (
              <button
                type="button"
                onClick={leaveSettings}
                className={`${ICON_BUTTON} col-start-2 row-start-1 justify-self-end sm:col-auto sm:row-auto sm:justify-self-auto`}
                aria-label="返回"
                title="返回"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-[18px] w-[18px] sm:h-5 sm:w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
              </button>
            ) : (
              <Link
                to="/settings"
                className={`${ICON_BUTTON} col-start-2 row-start-1 justify-self-end sm:col-auto sm:row-auto sm:justify-self-auto`}
                aria-label="设置"
                title="设置"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-[18px] w-[18px] sm:h-5 sm:w-5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
                </svg>
              </Link>
            )}
          </div>
        </header>

        <main>
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  )
}

function ViewButton({
  active,
  label,
  onClick,
  icon,
}: {
  active: boolean
  label: string
  onClick: () => void
  icon: ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`${VIEW_BUTTON} ${active ? VIEW_BUTTON_ACTIVE : VIEW_BUTTON_IDLE}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-[7px] w-[7px] sm:h-3.5 sm:w-3.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        {icon}
      </svg>
      {label}
    </button>
  )
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
