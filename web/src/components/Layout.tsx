import { Link, NavLink, Outlet } from "react-router-dom"
import ThemeToggle from "./ThemeToggle"

const DESKTOP_LINK =
  "rounded-full px-3 py-1.5 text-sm transition hover:bg-ink/5 hover:text-ink"
const DESKTOP_LINK_ACTIVE = "bg-ink/10 font-medium text-ink"

function desktopClass({ isActive }: { isActive: boolean }) {
  return isActive ? `${DESKTOP_LINK} ${DESKTOP_LINK_ACTIVE}` : `${DESKTOP_LINK} text-ink-soft`
}

const MOBILE_LINK = "flex flex-1 flex-col items-center gap-0.5 py-2 text-xs transition"
const MOBILE_LINK_ACTIVE = "font-medium text-ink"

function mobileClass({ isActive }: { isActive: boolean }) {
  return isActive ? `${MOBILE_LINK} ${MOBILE_LINK_ACTIVE}` : `${MOBILE_LINK} text-ink-soft`
}

export default function Layout() {
  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="sticky top-0 z-20 border-b border-ink/10 bg-paper/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-5 px-4 py-3">
          <Link to="/" className="shrink-0 font-serif text-xl font-semibold tracking-[0.2em]">
            纸间阁
          </Link>

          <nav className="hidden items-center gap-1 sm:flex" aria-label="主导航">
            <NavLink to="/" end className={desktopClass}>
              书架
            </NavLink>
            <NavLink to="/books" className={desktopClass}>
              全部漫画
            </NavLink>
            <span
              className="cursor-not-allowed rounded-full px-3 py-1.5 text-sm text-ink-soft/50"
              title="设置功能即将开放"
            >
              设置
            </span>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <div className="hidden w-56 md:block">
              <input
                type="search"
                disabled
                aria-label="搜索漫画"
                placeholder="搜索漫画（即将开放）"
                className="w-full rounded-full border border-ink/10 bg-paper-deep/60 px-4 py-1.5 text-sm text-ink-soft placeholder:text-ink-soft/60"
              />
            </div>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl px-4 pb-24 pt-6 sm:pb-12">
        <Outlet />
      </main>

      <nav
        className="fixed inset-x-0 bottom-0 z-20 border-t border-ink/10 bg-paper/95 backdrop-blur sm:hidden"
        aria-label="移动端导航"
      >
        <div className="flex">
          <NavLink to="/" end className={mobileClass}>
            <span aria-hidden>📚</span>
            <span>书架</span>
          </NavLink>
          <NavLink to="/books" className={mobileClass}>
            <span aria-hidden>🗂</span>
            <span>全部漫画</span>
          </NavLink>
          <span className="flex flex-1 cursor-not-allowed flex-col items-center gap-0.5 py-2 text-xs text-ink-soft/50">
            <span aria-hidden>⚙️</span>
            <span>设置</span>
          </span>
        </div>
      </nav>
    </div>
  )
}
