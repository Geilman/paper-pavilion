import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent as ReactPointerEvent } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useLocation, useNavigate, useParams } from "react-router-dom"
import {
  ApiError,
  addHistory,
  fetchBook,
  fetchPages,
  fetchProgress,
  pageImageUrl,
  saveProgress,
  setDirection,
  type ReadingDirection,
} from "../api/client"
import {
  FIT_LABELS,
  clampPage,
  nextPage,
  pageFromName,
  pageLabel,
  prevPage,
  spreadPages,
  type FitMode,
} from "../lib/reader"

const MIN_ZOOM = 1
const MAX_ZOOM = 4
const SAVE_DELAY_MS = 900
const LAYOUT_KEY = "paper-pavilion:reader-layout"
const SCROLL_FIT_KEY = "paper-pavilion:scroll-fit"

type LayoutMode = "single" | "double" | "scroll"
type ScrollFit = "width" | "height" | "page"

const SCROLL_FIT_LABELS: Record<ScrollFit, string> = {
  width: "适宽",
  height: "适高",
  page: "整页",
}

function initialScrollFit(): ScrollFit {
  if (typeof window === "undefined") return "width"
  try {
    const saved = window.localStorage.getItem(SCROLL_FIT_KEY)
    if (saved === "width" || saved === "height" || saved === "page") return saved
  } catch {
    // localStorage may be unavailable in private mode.
  }
  return "width"
}

function initialLayout(): LayoutMode {
  if (typeof window === "undefined") return "single"
  try {
    const saved = window.localStorage.getItem(LAYOUT_KEY)
    if (saved === "single" || saved === "double" || saved === "scroll") return saved
  } catch {
    // localStorage may be unavailable in private mode.
  }
  return window.matchMedia("(min-width: 768px)").matches ? "double" : "single"
}

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))
}

function scrollImageClass(fit: ScrollFit): string {
  switch (fit) {
    case "height":
      return "mx-auto block h-auto max-h-[calc(100dvh-7.5rem)] w-auto max-w-full object-contain"
    case "page":
      return "mx-auto block max-h-[calc(100dvh-7.5rem)] max-w-full object-contain"
    default:
      return "block h-auto w-full"
  }
}

function imageClass(fit: FitMode, spread: boolean): string {
  const width = spread ? "max-w-[50%]" : "max-w-full"
  switch (fit) {
    case "width":
      return `${spread ? "w-1/2" : "w-full"} h-auto max-h-none`
    case "height":
      return `h-full w-auto ${width}`
    case "original":
      return "max-h-none max-w-none"
    default:
      return `max-h-full ${width} object-contain`
  }
}

export default function Reader() {
  const params = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const bookId = Number(params.id)
  const validId = Number.isInteger(bookId) && bookId > 0
  const requestedPage = useMemo(() => {
    const raw = new URLSearchParams(location.search).get("page")
    if (!raw) return null
    const value = Number(raw)
    return Number.isInteger(value) && value > 0 ? value - 1 : null
  }, [location.search])

  const bookQuery = useQuery({
    queryKey: ["book", bookId],
    queryFn: () => fetchBook(bookId),
    enabled: validId,
  })
  const pagesQuery = useQuery({
    queryKey: ["pages", bookId],
    queryFn: () => fetchPages(bookId),
    enabled: validId,
  })
  const progressQuery = useQuery({
    queryKey: ["progress", bookId],
    queryFn: () => fetchProgress(bookId),
    enabled: validId,
  })
  const [page, setPage] = useState(0)
  const [ready, setReady] = useState(false)
  const [layout, setLayout] = useState<LayoutMode>(initialLayout)
  const [direction, setReadingDirection] = useState<ReadingDirection>("ltr")
  const [fit, setFit] = useState<FitMode>("page")
  const [scrollFit, setScrollFit] = useState<ScrollFit>(initialScrollFit)
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [chrome, setChrome] = useState(true)
  const [displayOpen, setDisplayOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const initialized = useRef(false)
  const directionTouched = useRef(false)
  const layoutTouched = useRef(false)
  const latestPage = useRef({ page: 0, name: "" })
  const stageRef = useRef<HTMLDivElement | null>(null)
  const displayRef = useRef<HTMLDivElement | null>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null)
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  const swipe = useRef<{ x: number; y: number; at: number } | null>(null)
  const scrollTap = useRef<{ pointerId: number; x: number; y: number; at: number } | null>(null)
  const lastCenterTap = useRef<{ x: number; y: number; at: number } | null>(null)

  const pages = pagesQuery.data ?? []
  const total = pages.length
  const bookMtime = bookQuery.data?.mtime
  const coverSingle = bookQuery.data?.doublePageCoverSingle ?? true
  const double = layout === "double"
  const scrollMode = layout === "scroll"

  // Restore the saved page once both pages and progress have settled.
  useEffect(() => {
    if (initialized.current || pagesQuery.isLoading || progressQuery.isLoading) return
    if (!pagesQuery.data) return
    const saved =
      requestedPage ??
      pageFromName(pagesQuery.data, progressQuery.data?.pageName) ??
      progressQuery.data?.page ??
      0
    setPage(clampPage(saved, pagesQuery.data.length))
    initialized.current = true
    setReady(true)
  }, [
    pagesQuery.data,
    pagesQuery.isLoading,
    progressQuery.data,
    progressQuery.isLoading,
    requestedPage,
  ])

  useEffect(() => {
    if (!bookQuery.data || directionTouched.current) return
    setReadingDirection(bookQuery.data.direction)
  }, [bookQuery.data])

  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)")
    const onChange = (event: MediaQueryListEvent) => {
      if (!layoutTouched.current) setLayout(event.matches ? "double" : "single")
    }
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(LAYOUT_KEY, layout)
    } catch {
      // Ignore storage failures; the layout still works for this session.
    }
  }, [layout])

  useEffect(() => {
    try {
      window.localStorage.setItem(SCROLL_FIT_KEY, scrollFit)
    } catch {
      // Ignore storage failures; the fit still works for this session.
    }
  }, [scrollFit])

  useEffect(() => {
    if (!bookQuery.data) return
    document.title = `${bookQuery.data.title || bookQuery.data.filename} · 纸间阁`
    return () => {
      document.title = "纸间阁"
    }
  }, [bookQuery.data])

  const spread = useMemo(
    () => spreadPages(page, total, double, coverSingle),
    [page, total, double, coverSingle],
  )
  const displayPages = direction === "rtl" ? [...spread].reverse() : spread

  const goNext = useCallback(() => {
    setPage((current) => nextPage(current, total, double, coverSingle))
  }, [total, double, coverSingle])

  const goPrev = useCallback(() => {
    setPage((current) => prevPage(current, total, double, coverSingle))
  }, [total, double, coverSingle])

  const goTo = useCallback(
    (target: number) => {
      setPage(clampPage(target, total))
    },
    [total],
  )

  // Save the last page of the spread so reaching the final spread marks the
  // book finished, even when two pages are shown at once.
  const progressPage = spread[spread.length - 1] ?? page
  useEffect(() => {
    latestPage.current = { page: progressPage, name: pages[progressPage]?.name ?? "" }
  }, [progressPage, pages])

  // Record the open once, then debounce progress writes while turning pages.
  useEffect(() => {
    if (!ready) return
    void addHistory(bookId, page).catch(() => undefined)
    // History is an open event; page is intentionally read only at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, bookId])

  useEffect(() => {
    if (!ready || total === 0) return
    const current = pages[progressPage]
    const timer = window.setTimeout(() => {
      void saveProgress(bookId, progressPage, current?.name ?? "")
        .then(() => {
          void queryClient.invalidateQueries({ queryKey: ["continue"] })
        })
        .catch(() => undefined)
    }, SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [ready, progressPage, pages, bookId, queryClient, total])

  useEffect(() => {
    return () => {
      if (!initialized.current) return
      const { page: p, name } = latestPage.current
      void fetch(`/api/books/${bookId}/progress`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ page: p, pageName: name }),
        keepalive: true,
      }).catch(() => undefined)
    }
  }, [bookId])

  useEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [page, layout, fit])

  // Track the page crossing the upper third of the viewport while scrolling the long-strip view.
  useEffect(() => {
    if (!scrollMode) return
    const stage = stageRef.current
    if (!stage) return
    let frame = 0
    const update = () => {
      frame = 0
      const figures = Array.from(stage.querySelectorAll<HTMLElement>("[data-page]"))
      if (figures.length === 0) return
      const line = stage.scrollTop + stage.clientHeight * 0.35
      let current = figures[0]
      for (const figure of figures) {
        if (figure.offsetTop <= line) current = figure
      }
      setPage(Number(current.dataset.page))
    }
    const onScroll = () => {
      if (frame === 0) frame = window.requestAnimationFrame(update)
    }
    stage.addEventListener("scroll", onScroll, { passive: true })
    update()
    return () => {
      stage.removeEventListener("scroll", onScroll)
      if (frame !== 0) window.cancelAnimationFrame(frame)
    }
  }, [scrollMode, total])

  // Entering scroll mode (or changing its fit) starts at the current page.
  useEffect(() => {
    if (!scrollMode || total === 0) return
    const timer = window.setTimeout(() => {
      stageRef.current
        ?.querySelector<HTMLElement>(`[data-page="${page}"]`)
        ?.scrollIntoView({ block: "start" })
    }, 0)
    return () => window.clearTimeout(timer)
    // The page is read only when the layout switches into scroll mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollMode, scrollFit, total])

  // Preload the spreads around the current one.
  useEffect(() => {
    if (!total) return
    for (const offset of [-2, -1, 0, 1, 2]) {
      const target = page + offset
      if (target < 0 || target >= total) continue
      const image = new Image()
      image.src = pageImageUrl(bookId, target, 1600, bookMtime)
    }
  }, [bookId, page, total, bookMtime])

  useEffect(() => {
    if (displayOpen) return
    const media = window.matchMedia("(max-width: 767px)")
    if (!media.matches) return
    const timer = window.setTimeout(() => setChrome(false), 3200)
    return () => window.clearTimeout(timer)
  }, [chrome, page, displayOpen])

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener("fullscreenchange", onChange)
    return () => document.removeEventListener("fullscreenchange", onChange)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 2200)
    return () => window.clearTimeout(timer)
  }, [notice])

  const toggleDirection = async () => {
    const next: ReadingDirection = direction === "rtl" ? "ltr" : "rtl"
    directionTouched.current = true
    setReadingDirection(next)
    try {
      const updated = await setDirection(bookId, next)
      queryClient.setQueryData(["book", bookId], updated)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      setNotice(next === "rtl" ? "已切换为从右向左" : "已切换为从左向右")
    } catch {
      setReadingDirection(direction)
      setNotice("方向保存失败")
    }
  }

  const chooseLayout = (next: LayoutMode) => {
    layoutTouched.current = true
    setLayout(next)
  }

  const toggleDouble = () => {
    layoutTouched.current = true
    setLayout((current) => (current === "double" ? "single" : "double"))
  }

  const toggleScroll = () => {
    layoutTouched.current = true
    setLayout((current) => (current === "scroll" ? "single" : "scroll"))
  }

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    } catch {
      setNotice("当前浏览器不支持全屏")
    }
  }

  const resetZoom = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const zoomBy = (delta: number) => {
    setZoom((value) => {
      const next = clampZoom(value + delta)
      if (next === 1) setPan({ x: 0, y: 0 })
      return next
    })
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return
      if (displayOpen && event.key === "Escape") {
        event.preventDefault()
        setDisplayOpen(false)
        return
      }
      const navigationKeys = [
        "ArrowRight",
        "ArrowLeft",
        "ArrowDown",
        "ArrowUp",
        "PageDown",
        "PageUp",
        " ",
        "Home",
        "End",
      ]
      // In the long-strip view, arrows and paging belong to the browser so
      // the native scroll stays smooth.
      if (scrollMode && navigationKeys.includes(event.key)) return
      const rtl = direction === "rtl"
      switch (event.key) {
        case "ArrowRight":
          event.preventDefault()
          if (rtl) goPrev()
          else goNext()
          break
        case "ArrowLeft":
          event.preventDefault()
          if (rtl) goNext()
          else goPrev()
          break
        case "ArrowDown":
        case "PageDown":
        case " ":
          if (event.shiftKey && event.key === " ") {
            event.preventDefault()
            goPrev()
          } else if (event.key !== "ArrowDown" || zoom === 1) {
            event.preventDefault()
            goNext()
          }
          break
        case "ArrowUp":
        case "PageUp":
          if (event.key !== "ArrowUp" || zoom === 1) {
            event.preventDefault()
            goPrev()
          }
          break
        case "Home":
          event.preventDefault()
          goTo(0)
          break
        case "End":
          event.preventDefault()
          goTo(total - 1)
          break
        case "Escape":
          navigate(`/books/${bookId}`)
          break
        case "f":
        case "F":
          void toggleFullscreen()
          break
        case "d":
        case "D":
          toggleDouble()
          break
        case "s":
        case "S":
          toggleScroll()
          break
        case "t":
        case "T":
          navigate(`/books/${bookId}`)
          break
        case "+":
        case "=":
          zoomBy(0.25)
          break
        case "-":
        case "_":
          zoomBy(-0.25)
          break
        case "0":
          resetZoom()
          break
        default:
          break
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [direction, displayOpen, goNext, goPrev, goTo, total, navigate, zoom, scrollMode, bookId])

  useEffect(() => {
    if (!displayOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (displayRef.current && !displayRef.current.contains(event.target as Node)) {
        setDisplayOpen(false)
      }
    }
    document.addEventListener("pointerdown", onPointerDown)
    return () => document.removeEventListener("pointerdown", onPointerDown)
  }, [displayOpen])

  useEffect(() => {
    const element = stageRef.current
    if (!element) return
    const onWheel = (event: WheelEvent) => {
      if (scrollMode) return
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        setZoom((value) => clampZoom(value - event.deltaY * 0.002))
        return
      }
      if (zoom > 1 || fit === "original") return
      if (Math.abs(event.deltaY) < 6) return
      event.preventDefault()
      if (event.deltaY > 0) goNext()
      else goPrev()
    }
    element.addEventListener("wheel", onWheel, { passive: false })
    return () => element.removeEventListener("wheel", onWheel)
  }, [fit, goNext, goPrev, zoom, scrollMode])

  const handleCenterTap = (clientX: number, clientY: number, pointerType: string) => {
    if (pointerType !== "touch") {
      setChrome((value) => !value)
      return
    }
    if (chrome) {
      lastCenterTap.current = null
      setChrome(false)
      return
    }
    const now = performance.now()
    const previous = lastCenterTap.current
    if (
      previous &&
      now - previous.at <= 300 &&
      Math.hypot(clientX - previous.x, clientY - previous.y) <= 20
    ) {
      lastCenterTap.current = null
      setChrome(true)
      return
    }
    lastCenterTap.current = { x: clientX, y: clientY, at: now }
  }

  const onScrollPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    scrollTap.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      at: performance.now(),
    }
  }

  const onScrollPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = scrollTap.current
    scrollTap.current = null
    if (!start || start.pointerId !== event.pointerId) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    if (
      performance.now() - start.at > 350 ||
      Math.abs(dx) >= 12 ||
      Math.abs(dy) >= 12
    ) {
      return
    }
    const rect = stageRef.current?.getBoundingClientRect()
    const ratio = rect ? (event.clientX - rect.left) / rect.width : 0.5
    if (event.pointerType === "touch" && (ratio < 0.22 || ratio > 0.78)) return
    handleCenterTap(event.clientX, event.clientY, event.pointerType)
  }

  const onScrollPointerCancel = () => {
    scrollTap.current = null
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    event.currentTarget.setPointerCapture(event.pointerId)
    if (pointers.current.size === 2) {
      const [a, b] = Array.from(pointers.current.values())
      pinch.current = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom }
      drag.current = null
      swipe.current = null
      return
    }
    swipe.current = { x: event.clientX, y: event.clientY, at: performance.now() }
    if (zoom > 1) {
      drag.current = {
        x: event.clientX,
        y: event.clientY,
        panX: pan.x,
        panY: pan.y,
        moved: false,
      }
    } else {
      drag.current = null
    }
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = Array.from(pointers.current.values())
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      setZoom(clampZoom((pinch.current.zoom * distance) / Math.max(1, pinch.current.distance)))
      return
    }
    if (drag.current) {
      const dx = event.clientX - drag.current.x
      const dy = event.clientY - drag.current.y
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.current.moved = true
      setPan({ x: drag.current.panX + dx, y: drag.current.panY + dy })
    }
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId)
    if (pointers.current.size < 2) pinch.current = null
    if (drag.current) {
      const moved = drag.current.moved
      drag.current = null
      if (moved) {
        swipe.current = null
        return
      }
    }
    const start = swipe.current
    swipe.current = null
    if (!start) return
    const dx = event.clientX - start.x
    const dy = event.clientY - start.y
    const elapsed = performance.now() - start.at
    if (elapsed < 700 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.15) {
      lastCenterTap.current = null
      const forward = direction === "rtl" ? dx > 0 : dx < 0
      if (forward) goNext()
      else goPrev()
      return
    }
    if (elapsed < 350 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
      const rect = stageRef.current?.getBoundingClientRect()
      const ratio = rect ? (event.clientX - rect.left) / rect.width : 0.5
      if (ratio < 0.22) {
        lastCenterTap.current = null
        if (direction === "rtl") goNext()
        else goPrev()
      } else if (ratio > 0.78) {
        lastCenterTap.current = null
        if (direction === "rtl") goPrev()
        else goNext()
      } else {
        handleCenterTap(event.clientX, event.clientY, event.pointerType)
      }
    }
  }

  if (!validId) {
    return <ReaderError message="漫画编号无效" />
  }
  if (bookQuery.isLoading || pagesQuery.isLoading) {
    return <ReaderLoading />
  }
  if (bookQuery.isError) {
    const message =
      bookQuery.error instanceof ApiError && bookQuery.error.status === 404
        ? "这本漫画不存在，或已被移除"
        : "漫画加载失败"
    return <ReaderError message={message} />
  }
  if (pagesQuery.isError) {
    return <ReaderError message="页面列表读取失败" />
  }
  if (total === 0) {
    return <ReaderError message="这本漫画没有可读页面" />
  }

  const title = bookQuery.data?.title || bookQuery.data?.filename || "阅读"
  const lastVisible = scrollMode ? page : (spread[spread.length - 1] ?? page)

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#121213] text-white">
      <header
        className={`absolute inset-x-0 top-0 z-30 flex items-center gap-3 bg-gradient-to-b from-black/80 to-transparent px-4 pb-8 pt-3 transition-opacity duration-200 ${
          chrome ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <Link
          to={`/books/${bookId}`}
          aria-label="返回详情"
          title="返回详情"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 backdrop-blur transition hover:bg-white/20"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5" />
            <path d="m12 19-7-7 7-7" />
          </svg>
        </Link>
        <div className="min-w-0">
          <h1 className="truncate font-serif text-base font-medium">{title}</h1>
          <p className="truncate text-xs text-white/55">
            {bookQuery.data?.author} · 第{" "}
            {scrollMode ? page + 1 : pageLabel(page, total, double, coverSingle)} / {total} 页
            {scrollMode && " · 滚动"}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="rounded-full bg-white/10 px-3 py-1.5 text-sm backdrop-blur transition hover:bg-white/20"
            aria-label={fullscreen ? "退出全屏" : "全屏"}
            title={fullscreen ? "退出全屏 (f)" : "全屏 (f)"}
          >
            {fullscreen ? "⤢" : "⛶"}
          </button>
        </div>
      </header>

      <div
        ref={stageRef}
        className={
          scrollMode
            ? "relative min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[#121213]"
            : "relative flex min-h-0 flex-1 items-center justify-center overflow-auto"
        }
        style={{ touchAction: !scrollMode && zoom > 1 ? "none" : "pan-y" }}
        onPointerDown={scrollMode ? onScrollPointerDown : onPointerDown}
        onPointerMove={scrollMode ? undefined : onPointerMove}
        onPointerUp={scrollMode ? onScrollPointerUp : onPointerUp}
        onPointerCancel={scrollMode ? onScrollPointerCancel : onPointerUp}
      >
        {scrollMode ? (
          <div
            className={`mx-auto w-full space-y-0.5 pb-24 pt-16 sm:px-4 ${
              scrollFit === "width" ? "max-w-[880px]" : "max-w-[1200px]"
            }`}
          >
            {pages.map((item) => (
              <figure
                key={item.index}
                data-page={item.index}
                className={`scroll-mt-16 [contain-intrinsic-size:auto_1200px] [content-visibility:auto] ${
                  scrollFit === "width" ? "block" : "flex justify-center"
                }`}
              >
                <img
                  src={pageImageUrl(bookId, item.index, 1600, bookMtime)}
                  alt={`第 ${item.index + 1} 页`}
                  loading="lazy"
                  draggable={false}
                  className={`select-none bg-white ${scrollImageClass(scrollFit)}`}
                />
                <figcaption className="sr-only">第 {item.index + 1} 页</figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <>
            <div
              className="flex h-full w-full items-center justify-center gap-0.5"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transformOrigin: "center center",
              }}
            >
              {displayPages.map((index) => (
                <img
                  key={index}
                  src={pageImageUrl(
                    bookId,
                    index,
                    fit === "original" ? undefined : 1600,
                    bookMtime,
                  )}
                  alt={`第 ${index + 1} 页`}
                  draggable={false}
                  className={`select-none bg-white object-contain shadow-2xl ${imageClass(fit, displayPages.length > 1)}`}
                />
              ))}
            </div>

            {zoom > 1 && (
              <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1 text-xs text-white/75">
                {Math.round(zoom * 100)}% · 拖动画面查看
              </div>
            )}
          </>
        )}
      </div>

      <footer
        className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/85 to-transparent px-3 pb-3 pt-10 transition-opacity duration-200 ${
          chrome ? "opacity-100" : "pointer-events-none opacity-0"
        }`}
      >
        <div className="mx-auto flex max-w-4xl flex-nowrap items-center justify-center gap-0.5 text-sm">
          {!scrollMode && (
            <>
              <ToolButton label="上一页" hint="←" onClick={goPrev} disabled={spread[0] === 0} />
              <ToolButton
                label="下一页"
                hint="→"
                onClick={goNext}
                disabled={spread[spread.length - 1] >= total - 1}
              />
              <span className="mx-0.5 h-5 w-px bg-white/15" />
            </>
          )}
          <ToolButton
            label="单页"
            hint="单页"
            active={layout === "single"}
            onClick={() => chooseLayout("single")}
          />
          <ToolButton
            label="双页"
            hint="d"
            active={layout === "double"}
            onClick={toggleDouble}
          />
          <ToolButton
            label="滚动"
            hint="s"
            active={layout === "scroll"}
            onClick={toggleScroll}
          />
          <span className="mx-0.5 h-5 w-px bg-white/15" />
          <div ref={displayRef} className="relative">
            <ToolButton
              label="显示"
              hint="显示设置"
              active={displayOpen}
              onClick={() => {
                setChrome(true)
                setDisplayOpen((open) => !open)
              }}
            />
            {displayOpen && (
              <div className="absolute bottom-full right-0 z-40 mb-2 w-64 rounded-2xl border border-white/15 bg-[#1f1f20]/95 p-3 text-white shadow-2xl backdrop-blur-xl">
                <p className="px-1 text-[15px] uppercase tracking-[0.16em] text-white/45">
                  阅读方向
                </p>
                <button
                  type="button"
                  onClick={() => void toggleDirection()}
                  className="mt-1 flex w-full items-center justify-between rounded-lg bg-white/5 px-2.5 py-2 text-xs text-white/80 transition hover:bg-white/10"
                >
                  <span>{direction === "rtl" ? "从右向左" : "从左向右"}</span>
                  <span className="text-white/40">点击切换</span>
                </button>

                <div className="my-3 h-px bg-white/10" />

                <p className="px-1 text-[15px] uppercase tracking-[0.16em] text-white/45">
                  {scrollMode ? "滚动显示" : "页面适配"}
                </p>
                <div className="mt-1 grid grid-cols-2 gap-1">
                  {scrollMode
                    ? (Object.keys(SCROLL_FIT_LABELS) as ScrollFit[]).map((value) => (
                        <DisplayOption
                          key={value}
                          label={SCROLL_FIT_LABELS[value]}
                          active={scrollFit === value}
                          onClick={() => setScrollFit(value)}
                        />
                      ))
                    : (Object.keys(FIT_LABELS) as FitMode[]).map((value) => (
                        <DisplayOption
                          key={value}
                          label={FIT_LABELS[value]}
                          active={fit === value}
                          onClick={() => setFit(value)}
                        />
                      ))}
                </div>

                {!scrollMode && (
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="px-1 text-[15px] uppercase tracking-[0.16em] text-white/45">
                      缩放
                    </span>
                    <div className="flex items-center gap-1">
                      <DisplayOption
                        label="−"
                        onClick={() => zoomBy(-0.25)}
                        disabled={zoom <= MIN_ZOOM}
                      />
                      <button
                        type="button"
                        onClick={resetZoom}
                        className="min-w-14 rounded-lg px-2 py-1.5 text-center text-xs tabular-nums text-white/70 transition hover:bg-white/10 hover:text-white"
                      >
                        {Math.round(zoom * 100)}%
                      </button>
                      <DisplayOption
                        label="+"
                        onClick={() => zoomBy(0.25)}
                        disabled={zoom >= MAX_ZOOM}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="mx-auto mt-2 h-0.5 max-w-4xl overflow-hidden rounded-full bg-white/15">
          <div
            className="h-full rounded-full bg-white/75 transition-[width] duration-150"
            style={{ width: `${((lastVisible + 1) / total) * 100}%` }}
          />
        </div>
      </footer>

      {notice && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 z-50 -translate-x-1/2 rounded-full bg-black/75 px-4 py-1.5 text-sm text-white/90 shadow-lg">
          {notice}
        </div>
      )}
    </div>
  )
}

function DisplayOption({
  label,
  onClick,
  active = false,
  disabled = false,
}: {
  label: string
  onClick: () => void
  active?: boolean
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      className={`rounded-lg px-2 py-1.5 text-xs transition disabled:cursor-default disabled:opacity-30 ${
        active
          ? "bg-white/20 text-white"
          : "text-white/70 hover:bg-white/10 hover:text-white"
      }`}
    >
      {label}
    </button>
  )
}

function ToolButton({
  label,
  hint,
  onClick,
  disabled = false,
  active = false,
}: {
  label: string
  hint: string
  onClick: () => void
  disabled?: boolean
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={`${label}（${hint}）`}
      className={`whitespace-nowrap rounded-full px-0.5 py-1.5 text-xs transition sm:px-2.5 sm:text-sm ${
        active ? "bg-white/20 text-white" : "text-white/75 hover:bg-white/10 hover:text-white"
      } disabled:cursor-default disabled:opacity-30`}
    >
      {label}
    </button>
  )
}

function ReaderLoading() {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#121213] text-white/60">
      <div className="text-center">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-white/20 border-t-white/80" />
        <p className="mt-4 text-sm">正在翻开漫画…</p>
      </div>
    </div>
  )
}

function ReaderError({ message }: { message: string }) {
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#121213] px-6 text-white">
      <div className="text-center">
        <p className="font-serif text-xl">{message}</p>
        <Link
          to="/"
          className="mt-6 inline-block rounded-full bg-white/10 px-5 py-2 text-sm transition hover:bg-white/20"
        >
          回到全部漫画
        </Link>
      </div>
    </div>
  )
}
