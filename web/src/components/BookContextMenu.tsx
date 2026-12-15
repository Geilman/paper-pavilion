import { useEffect, useRef } from "react"
import type { Book } from "../api/client"

type BookContextMenuProps = {
  book: Book
  x: number
  y: number
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}

const MENU_WIDTH = 240
const MENU_HEIGHT = 150

export default function BookContextMenu({
  book,
  x,
  y,
  onEdit,
  onDelete,
  onClose,
}: BookContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null)
  const label = book.title || book.filename

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    const onScroll = () => onClose()
    document.addEventListener("pointerdown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    window.addEventListener("scroll", onScroll, true)
    window.addEventListener("resize", onScroll)
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus()
    return () => {
      document.removeEventListener("pointerdown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("scroll", onScroll, true)
      window.removeEventListener("resize", onScroll)
    }
  }, [onClose])

  const left = Math.min(x, Math.max(8, window.innerWidth - MENU_WIDTH - 8))
  const top = Math.min(y, Math.max(8, window.innerHeight - MENU_HEIGHT - 8))

  return (
    <div
      ref={ref}
      role="menu"
      aria-label={`${label} 操作`}
      className="fixed z-50 w-[240px] overflow-hidden rounded-xl border border-ink/15 bg-paper py-1.5 shadow-2xl"
      style={{ left, top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <p className="truncate px-3 pb-1.5 pt-1 text-[16.5px] text-ink-soft">{label}</p>
      <button
        type="button"
        role="menuitem"
        onClick={onEdit}
        className="flex w-full items-center px-3 py-2 text-left text-sm text-ink transition hover:bg-ink/5 focus:bg-ink/5 focus:outline-none"
      >
        编辑详情
      </button>
      <button
        type="button"
        role="menuitem"
        onClick={onDelete}
        className="flex w-full items-center px-3 py-2 text-left text-sm text-seal transition hover:bg-seal/10 focus:bg-seal/10 focus:outline-none"
      >
        删除
      </button>
    </div>
  )
}
