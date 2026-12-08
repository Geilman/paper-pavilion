import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { useQuery } from "@tanstack/react-query"
import {
  Link,
  Outlet,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom"
import { fetchLibraryStats } from "../api/client"
import {
  readAllBooksView,
  saveAllBooksView,
  type AllBooksView,
} from "../lib/prefs"
import type { BooksOutletContext } from "../lib/layout"
import ThemeToggle from "./ThemeToggle"

const VIEW_BUTTON =
  "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] transition"
const VIEW_BUTTON_ACTIVE = "bg-white text-ink shadow-sm dark:bg-white/10"
const VIEW_BUTTON_IDLE = "text-ink-soft hover:text-ink"

const ICON_BUTTON =
  "grid h-9 w-9 shrink-0 place-items-center rounded-full border border-ink/10 bg-paper-deep text-ink-soft transition hover:border-ink/20 hover:bg-white hover:text-ink dark:hover:bg-white/10"

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [view, setView] = useState<AllBooksView>(readAllBooksView)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const statsQuery = useQuery({
    queryKey: ["books", "stats"],
    queryFn: fetchLibraryStats,
  })
  const isHome = location.pathname === "/"
  const query = searchParams.get("q") ?? ""

  const changeView = (next: AllBooksView) => {
    setView(next)
    saveAllBooksView(next)
    if (!isHome) navigate("/")
  }

  const setQuery = (next: string) => {
    const params = new URLSearchParams(searchParams)
    if (next) params.set("q", next)
    else params.delete("q")
    if (isHome) setSearchParams(params, { replace: true })
    else navigate({ pathname: "/", search: params.toString() })
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  const outletContext: BooksOutletContext = { view, query, setQuery }

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto w-full max-w-[1380px] px-4 pb-16 pt-6 sm:px-8 sm:pb-[72px] sm:pt-11">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <div className="flex min-w-0 items-center gap-3.5">
            <Link
              to="/"
              className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-lg bg-seal font-serif text-[17px] font-bold text-[#12110f] shadow-[0_4px_12px_rgba(217,155,82,0.25)]"
              aria-label="纸间阁首页"
            >
              纸
            </Link>
            <div className="flex min-w-0 items-baseline gap-3">
              <Link
                to="/"
                className="shrink-0 font-serif text-2xl font-semibold tracking-[0.06em] text-ink"
              >
                纸间阁
              </Link>
              <span className="h-3.5 w-px shrink-0 bg-ink/15" aria-hidden="true" />
              <span className="truncate text-[13px] tabular-nums text-ink-soft">
                {statsQuery.isPending
                  ? "正在读取书库…"
                  : statsQuery.isError
                    ? "书库读取失败"
                    : `共 ${statsQuery.data ?? 0} 部漫画`}
              </span>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center justify-end gap-2.5 sm:w-auto">
            <div className="relative order-last flex w-full items-center transition-[width] sm:order-none sm:w-[240px] sm:focus-within:w-[295px]">
              <svg
                viewBox="0 0 24 24"
                className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-ink-soft/70"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onFocus={() => {
                  if (!isHome) navigate("/")
                }}
                aria-label="搜索书名、作者或标签"
                placeholder="搜索书名或作者…"
                className="h-9 w-full rounded-full border border-ink/10 bg-paper-deep pl-8 pr-9 text-[13px] text-ink outline-none transition placeholder:text-ink-soft/60 focus:border-seal focus:bg-white focus:shadow-[0_0_0_3px_rgba(184,115,36,0.12)] dark:focus:bg-white/5 dark:focus:shadow-[0_0_0_3px_rgba(217,155,82,0.14)]"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-2 grid h-6 w-6 place-items-center rounded-full text-ink-soft transition hover:bg-ink/5 hover:text-ink"
                  aria-label="清除搜索"
                  title="清除搜索"
                >
                  ×
                </button>
              ) : (
                <span className="pointer-events-none absolute right-2.5 hidden rounded border border-ink/10 bg-paper px-1.5 text-[11px] text-ink-soft/70 sm:block">
                  /
                </span>
              )}
            </div>

            {isHome && (
              <div
                className="inline-flex items-center rounded-full border border-ink/10 bg-paper-deep p-[3px]"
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
                  active={view === "list"}
                  label="列表"
                  onClick={() => changeView("list")}
                  icon={
                    <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                  }
                />
              </div>
            )}

            <ThemeToggle />
            <Link to="/settings" className={ICON_BUTTON} aria-label="设置" title="设置">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
              </svg>
            </Link>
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
        className="h-3.5 w-3.5"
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
