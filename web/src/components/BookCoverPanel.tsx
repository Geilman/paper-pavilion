import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  fetchPages,
  pageImageUrl,
  uploadBookCover,
  type Book,
} from "../api/client"
import { Dialog } from "./Dialog"

const B5_WIDTH = 1600
const B5_HEIGHT = 2260

type Point = { x: number; y: number }
type Size = { width: number; height: number }

type BookCoverPanelProps = {
  book: Book
  onClose: () => void
  onSaved?: (book: Book) => void
}

export default function BookCoverPanel({ book, onClose, onSaved }: BookCoverPanelProps) {
  const queryClient = useQueryClient()
  const pagesQuery = useQuery({
    queryKey: ["pages", book.id],
    queryFn: () => fetchPages(book.id),
  })
  const pages = pagesQuery.data ?? []
  const [selected, setSelected] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState<Point>({ x: 0, y: 0 })
  const [frame, setFrame] = useState<Size>({ width: 240, height: 339 })
  const [natural, setNatural] = useState<Size>({ width: 0, height: 0 })
  const [error, setError] = useState<string | null>(null)
  const frameRef = useRef<HTMLDivElement | null>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const dragRef = useRef<{ startX: number; startY: number; origin: Point } | null>(null)

  useEffect(() => {
    if (pages.length > 0 && selected >= pages.length) setSelected(0)
  }, [pages.length, selected])

  useEffect(() => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setNatural({ width: 0, height: 0 })
  }, [selected])

  useEffect(() => {
    const element = frameRef.current
    if (!element) return
    const measure = () => {
      const rect = element.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        setFrame({ width: rect.width, height: rect.height })
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const scaleFor = (zoomValue: number) => {
    if (!natural.width || !natural.height) return 1
    return Math.max(frame.width / natural.width, frame.height / natural.height) * zoomValue
  }

  const clampOffset = (next: Point, zoomValue: number): Point => {
    const scale = scaleFor(zoomValue)
    const maxX = Math.max(0, (natural.width * scale - frame.width) / 2)
    const maxY = Math.max(0, (natural.height * scale - frame.height) / 2)
    return {
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    }
  }

  const changeZoom = (next: number) => {
    const value = Math.max(1, Math.min(4, next))
    setZoom(value)
    setOffset((current) => clampOffset(current, value))
  }

  const mutation = useMutation({
    mutationFn: (blob: Blob) => uploadBookCover(book.id, blob),
    onSuccess: (result) => {
      queryClient.setQueryData(["book", book.id], result.book)
      void queryClient.invalidateQueries({ queryKey: ["pages", book.id] })
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
      onSaved?.(result.book)
      onClose()
    },
    onError: (cause) => {
      setError(cause instanceof ApiError ? cause.message : "封面保存失败，请稍后重试")
    },
  })

  const save = async () => {
    const image = imageRef.current
    if (!image || !natural.width || !natural.height) return
    setError(null)
    const canvas = document.createElement("canvas")
    canvas.width = B5_WIDTH
    canvas.height = B5_HEIGHT
    const context = canvas.getContext("2d")
    if (!context) {
      setError("浏览器不支持画布裁切")
      return
    }
    const ratio = B5_WIDTH / frame.width
    const scale = scaleFor(zoom) * ratio
    const x = (B5_WIDTH - natural.width * scale) / 2 + offset.x * ratio
    const y = (B5_HEIGHT - natural.height * scale) / 2 + offset.y * ratio
    context.fillStyle = "#f6f4ef"
    context.fillRect(0, 0, B5_WIDTH, B5_HEIGHT)
    context.drawImage(image, x, y, natural.width * scale, natural.height * scale)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.9),
    )
    if (!blob) {
      setError("封面生成失败")
      return
    }
    mutation.mutate(blob)
  }

  const currentScale = scaleFor(zoom)
  const imageLeft = frame.width / 2 - (natural.width * currentScale) / 2 + offset.x
  const imageTop = frame.height / 2 - (natural.height * currentScale) / 2 + offset.y

  return (
    <Dialog
      title="新建封面"
      onClose={onClose}
      dismissable={!mutation.isPending}
      wide
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={mutation.isPending}
            className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={mutation.isPending || !natural.width}
            className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
          >
            {mutation.isPending ? "生成中…" : "生成封面"}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-ink-soft">
          选择一页，拖动或缩放，按 B5 比例裁切。新封面会写入压缩包第一张；已有封面不会覆盖，文件名自动补 0。
        </p>

        {pagesQuery.isError ? (
          <p className="rounded-lg border border-dashed border-ink/20 px-4 py-6 text-center text-sm text-ink-soft">
            页面列表读取失败。
          </p>
        ) : pages.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ink/20 px-4 py-6 text-center text-sm text-ink-soft">
            {pagesQuery.isLoading ? "正在读取页面…" : "这本漫画没有可用的页面。"}
          </p>
        ) : (
          <>
            <div className="grid max-h-36 grid-cols-5 gap-2 overflow-y-auto rounded-xl border border-ink/15 bg-paper-deep/30 p-2 sm:grid-cols-7">
              {pages.map((page) => (
                <button
                  key={page.index}
                  type="button"
                  onClick={() => setSelected(page.index)}
                  aria-pressed={selected === page.index}
                  className={`relative overflow-hidden rounded-md ring-2 transition ${
                    selected === page.index
                      ? "ring-seal"
                      : "ring-transparent hover:ring-ink/30"
                  }`}
                >
                  <img
                    src={pageImageUrl(book.id, page.index, 120, book.mtime)}
                    alt={`第 ${page.index + 1} 页`}
                    loading="lazy"
                    className="aspect-[182/257] w-full object-cover"
                  />
                  <span className="absolute bottom-0.5 right-0.5 rounded bg-black/65 px-1 text-[13.5px] tabular-nums text-white/90">
                    {page.index + 1}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
              <div
                ref={frameRef}
                className="relative aspect-[182/257] w-full max-w-[240px] shrink-0 touch-none overflow-hidden rounded-lg bg-paper-deep ring-1 ring-ink/20"
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId)
                  dragRef.current = {
                    startX: event.clientX,
                    startY: event.clientY,
                    origin: offset,
                  }
                }}
                onPointerMove={(event) => {
                  const drag = dragRef.current
                  if (!drag) return
                  setOffset(
                    clampOffset(
                      {
                        x: drag.origin.x + event.clientX - drag.startX,
                        y: drag.origin.y + event.clientY - drag.startY,
                      },
                      zoom,
                    ),
                  )
                }}
                onPointerUp={(event) => {
                  dragRef.current = null
                  event.currentTarget.releasePointerCapture(event.pointerId)
                }}
                onPointerCancel={() => {
                  dragRef.current = null
                }}
                onWheel={(event) => {
                  event.preventDefault()
                  changeZoom(zoom - event.deltaY * 0.0015)
                }}
              >
                <img
                  ref={imageRef}
                  src={pageImageUrl(book.id, selected, 1600, book.mtime)}
                  alt="封面裁切预览"
                  draggable={false}
                  className={`absolute max-w-none select-none ${
                    natural.width ? "opacity-100" : "opacity-0"
                  }`}
                  style={{
                    width: natural.width * currentScale,
                    height: natural.height * currentScale,
                    left: imageLeft,
                    top: imageTop,
                  }}
                  onLoad={(event) => {
                    const image = event.currentTarget
                    setNatural({
                      width: image.naturalWidth,
                      height: image.naturalHeight,
                    })
                    setOffset({ x: 0, y: 0 })
                  }}
                />
                <span className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-white/25" />
              </div>

              <div className="w-full space-y-3 sm:pt-2">
                <label className="block text-sm">
                  <span className="flex items-center justify-between text-ink-soft">
                    <span>缩放</span>
                    <span className="tabular-nums">{zoom.toFixed(1)}×</span>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={4}
                    step={0.05}
                    value={zoom}
                    onChange={(event) => changeZoom(Number(event.target.value))}
                    className="mt-2 w-full accent-[#7193ed]"
                  />
                </label>
                <p className="text-xs leading-relaxed text-ink-soft/80">
                  按住图片拖动调整位置。预览框就是 B5 封面比例，导出尺寸 {B5_WIDTH}×{B5_HEIGHT}。
                </p>
              </div>
            </div>
          </>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  )
}
