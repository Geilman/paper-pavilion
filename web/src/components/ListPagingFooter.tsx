import { useCallback, useEffect, useRef, useState } from "react"
import { chunkSlice } from "../lib/listPaging"
import { readLibraryPaging, type LibraryPaging } from "../lib/prefs"

export function useListPaging(total: number, pageSize: number) {
  const [paging] = useState<LibraryPaging>(readLibraryPaging)
  const [page, setPageState] = useState(1)
  const slice = chunkSlice(total, pageSize, page, paging)

  useEffect(() => {
    if (page !== slice.safePage) setPageState(slice.safePage)
  }, [page, slice.safePage])

  const setPage = useCallback(
    (next: number) => {
      setPageState(Math.max(1, Math.min(slice.pageCount, Math.floor(next))))
    },
    [slice.pageCount],
  )
  const loadMore = useCallback(() => {
    setPageState((current) => Math.min(slice.pageCount, current + 1))
  }, [slice.pageCount])

  return {
    paging,
    page: slice.safePage,
    pageCount: slice.pageCount,
    start: slice.start,
    end: slice.end,
    hasMore: slice.hasMore,
    setPage,
    loadMore,
  }
}

export default function ListPagingFooter({
  paging,
  page,
  pageCount,
  hasMore,
  onLoadMore,
  onPageChange,
  rangeLabel,
}: {
  paging: LibraryPaging
  page: number
  pageCount: number
  hasMore: boolean
  onLoadMore: () => void
  onPageChange: (page: number) => void
  rangeLabel: string
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (paging !== "infinite" || !hasMore) return
    const node = sentinelRef.current
    if (!node || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore()
      },
      { rootMargin: "300px 0px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [paging, hasMore, onLoadMore])

  if (paging === "infinite") {
    if (!hasMore) return null
    return (
      <div ref={sentinelRef} className="flex justify-center py-4">
        <button
          type="button"
          onClick={onLoadMore}
          className="rounded-full border border-ink/15 px-4 py-1.5 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink"
        >
          加载更多
        </button>
      </div>
    )
  }

  if (pageCount <= 1) return null

  return (
    <nav
      aria-label="分页"
      className="mt-5 flex flex-wrap items-center justify-center gap-3 text-sm"
    >
      <button
        type="button"
        onClick={() => onPageChange(page - 1)}
        disabled={page <= 1}
        className="rounded-full border border-ink/15 px-4 py-1.5 transition hover:bg-ink/5 disabled:cursor-default disabled:opacity-35"
      >
        上一页
      </button>
      <span className="tabular-nums text-ink-soft">{rangeLabel}</span>
      <button
        type="button"
        onClick={() => onPageChange(page + 1)}
        disabled={page >= pageCount}
        className="rounded-full border border-ink/15 px-4 py-1.5 transition hover:bg-ink/5 disabled:cursor-default disabled:opacity-35"
      >
        下一页
      </button>
    </nav>
  )
}
