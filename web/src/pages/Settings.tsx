import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  deleteTrash,
  fetchReaderSettings,
  fetchScanStatus,
  fetchTrash,
  restoreTrash,
  triggerScan,
  updateReaderSettings,
  type ReaderSettings,
  type ReadingDirection,
  type ScanState,
  type TrashItem,
} from "../api/client"
import { ConfirmDialog } from "../components/Dialog"
import SettingsAccount from "../components/SettingsAccount"
import SettingsTags from "../components/SettingsTags"
import { formatAuthorName } from "../lib/authors"
import { formatBytes, formatDateTime, gradientFor, initialOf } from "../lib/utils"
import {
  readLibraryPaging,
  readReaderFit,
  readReaderLayout,
  readReaderScrollFit,
  saveLibraryPaging,
  saveReaderFit,
  saveReaderLayout,
  saveReaderScrollFit,
  type LibraryPaging,
  type ReaderFit,
  type ReaderLayout,
  type ReaderScrollFit,
} from "../lib/prefs"

const STATE_LABEL: Record<ScanState, string> = {
  idle: "空闲",
  running: "扫描中",
  done: "已完成",
  error: "扫描出错",
}

const STATE_BADGE: Record<ScanState, string> = {
  idle: "bg-ink/5 text-ink-soft ring-ink/15",
  running: "bg-seal/10 text-seal ring-seal/20",
  done: "bg-emerald-500/10 text-emerald-700 ring-emerald-600/20 dark:text-emerald-400",
  error: "bg-seal/10 text-seal ring-seal/20",
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

type TrashAction = { kind: "restore" | "delete"; item: TrashItem }

const LIBRARY_PAGING_OPTIONS: {
  value: LibraryPaging
  label: string
  hint: string
}[] = [
  { value: "infinite", label: "无限下滚", hint: "书库、页面缩略图与作者作品滚动到底部时自动加载下一页" },
  { value: "paged", label: "翻页切换", hint: "使用书库、页面缩略图与作者作品底部的翻页按钮" },
]

const READER_LAYOUT_OPTIONS: {
  value: ReaderLayout
  label: string
  hint: string
}[] = [
  { value: "auto", label: "自动", hint: "桌面使用双页，手机使用单页" },
  { value: "single", label: "单页", hint: "每次显示一页" },
  { value: "double", label: "双页", hint: "并排显示两页，可使用左右翻页方向" },
  { value: "scroll", label: "单页滚动", hint: "纵向连续滚动阅读" },
]

const READER_DIRECTION_OPTIONS: {
  value: ReadingDirection
  label: string
  hint: string
}[] = [
  { value: "ltr", label: "从左向右", hint: "适合中文、英文漫画" },
  { value: "rtl", label: "从右向左", hint: "适合日式漫画，翻页方向同步调整" },
]

const READER_FIT_OPTIONS: {
  value: ReaderFit
  label: string
  hint: string
}[] = [
  { value: "page", label: "整页", hint: "完整显示在一屏内" },
  { value: "width", label: "适宽", hint: "铺满可用宽度" },
  { value: "height", label: "适高", hint: "按屏幕高度缩放" },
  { value: "original", label: "原始", hint: "不缩放，可拖动查看" },
]

const READER_SCROLL_FIT_OPTIONS: {
  value: ReaderScrollFit
  label: string
  hint: string
}[] = [
  { value: "width", label: "适宽", hint: "页面铺满阅读区域宽度" },
  { value: "height", label: "适高", hint: "每页按屏幕高度缩放" },
  { value: "page", label: "整页", hint: "每页完整显示在一屏内" },
]

export default function Settings() {
  const queryClient = useQueryClient()
  const scanQuery = useQuery({
    queryKey: ["scan-status"],
    queryFn: fetchScanStatus,
    refetchOnMount: "always",
    refetchInterval: (query) => (query.state.data?.state === "running" ? 1000 : false),
  })
  const trashQuery = useQuery({
    queryKey: ["trash"],
    queryFn: fetchTrash,
    refetchOnMount: "always",
  })

  const [paging, setPaging] = useState<LibraryPaging>(readLibraryPaging)
  const changePaging = (next: LibraryPaging) => {
    setPaging(next)
    saveLibraryPaging(next)
  }

  const readerSettingsQuery = useQuery({
    queryKey: ["reader-settings"],
    queryFn: fetchReaderSettings,
    refetchOnMount: "always",
  })
  const readerSettingsMutation = useMutation({
    mutationFn: (patch: Partial<ReaderSettings>) => updateReaderSettings(patch),
    onSuccess: (data) => {
      queryClient.setQueryData(["reader-settings"], data)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["book"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
      void queryClient.invalidateQueries({ queryKey: ["history"] })
    },
  })
  const [readerLayout, setReaderLayout] = useState<ReaderLayout>(readReaderLayout)
  const [readerFit, setReaderFit] = useState<ReaderFit>(readReaderFit)
  const [readerScrollFit, setReaderScrollFit] = useState<ReaderScrollFit>(readReaderScrollFit)
  const changeReaderLayout = (next: ReaderLayout) => {
    setReaderLayout(next)
    saveReaderLayout(next)
  }
  const changeReaderFit = (next: ReaderFit) => {
    setReaderFit(next)
    saveReaderFit(next)
  }
  const changeReaderScrollFit = (next: ReaderScrollFit) => {
    setReaderScrollFit(next)
    saveReaderScrollFit(next)
  }
  const readerSettings = readerSettingsQuery.data
  const updateReaderDefaults = (patch: Partial<ReaderSettings>) => {
    readerSettingsMutation.mutate(patch)
  }

  const scanMutation = useMutation({ mutationFn: triggerScan })
  const restoreMutation = useMutation({ mutationFn: (bookId: number) => restoreTrash(bookId) })
  const deleteMutation = useMutation({ mutationFn: (bookId: number) => deleteTrash(bookId) })

  const [scanActionError, setScanActionError] = useState<string | null>(null)
  const [action, setAction] = useState<TrashAction | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const previousState = useRef<ScanState | null>(null)

  const status = scanQuery.data
  const running = status?.state === "running"

  // Refresh book lists whenever a scan stops running, including scans that
  // were already in progress when this page opened.
  useEffect(() => {
    const state = scanQuery.data?.state
    if (!state) return
    if (previousState.current === "running" && state !== "running") {
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
    }
    previousState.current = state
  }, [scanQuery.data?.state, queryClient])

  const startScan = async () => {
    setScanActionError(null)
    try {
      await scanMutation.mutateAsync()
    } catch (error) {
      if (!(error instanceof ApiError && error.code === "scan_in_progress")) {
        setScanActionError(messageOf(error, "扫描请求失败"))
        return
      }
    }
    void queryClient.invalidateQueries({ queryKey: ["scan-status"] })
  }

  const openTrashAction = (kind: TrashAction["kind"], item: TrashItem) => {
    setActionError(null)
    setAction({ kind, item })
  }

  const confirmTrashAction = async () => {
    if (!action) return
    setActionError(null)
    const bookId = action.item.book.id
    try {
      if (action.kind === "restore") {
        await restoreMutation.mutateAsync(bookId)
        void queryClient.invalidateQueries({ queryKey: ["books"] })
        void queryClient.invalidateQueries({ queryKey: ["authors"] })
        void queryClient.invalidateQueries({ queryKey: ["continue"] })
        void queryClient.invalidateQueries({ queryKey: ["book", bookId] })
        void queryClient.invalidateQueries({ queryKey: ["pages", bookId] })
      } else {
        await deleteMutation.mutateAsync(bookId)
      }
      void queryClient.invalidateQueries({ queryKey: ["trash"] })
      setAction(null)
    } catch (error) {
      setActionError(
        messageOf(error, action.kind === "restore" ? "恢复失败，请稍后再试" : "删除失败，请稍后再试"),
      )
    }
  }

  const actionPending = restoreMutation.isPending || deleteMutation.isPending
  const progress =
    status && status.total > 0 ? Math.round((status.done / status.total) * 100) : 0
  const trash = trashQuery.data ?? []

  return (
    <div className="space-y-8">
      <section
        id="settings-scan"
        aria-labelledby="scan-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-paper-deep p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="scan-heading" className="font-serif text-lg font-semibold">
              书库扫描
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              扫描漫画目录，新增、更新或标记缺失的压缩包。
            </p>
          </div>
          {status && (
            <span
              className={`rounded-full px-2.5 py-1 text-xs ring-1 ${STATE_BADGE[status.state]}`}
              aria-live="polite"
            >
              {STATE_LABEL[status.state]}
            </span>
          )}
        </div>

        {scanQuery.isError ? (
          <div className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-6 text-center">
            <p className="text-sm text-ink-soft">
              {messageOf(scanQuery.error, "扫描状态读取失败")}
            </p>
            <button
              type="button"
              onClick={() => void scanQuery.refetch()}
              className="mt-3 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
            >
              重试
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {status ? (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <span className="text-ink-soft">
                    {status.state === "running"
                      ? `正在处理 ${status.done} / ${status.total || "…"} 个文件`
                      : status.state === "done"
                        ? `扫描完成，共处理 ${status.total} 个文件`
                        : status.state === "error"
                          ? "扫描中断"
                          : "当前没有扫描任务"}
                  </span>
                  {(status.startedAt !== undefined || status.finishedAt !== undefined) && (
                    <span className="text-xs tabular-nums text-ink-soft/80">
                      {status.state === "running"
                        ? `开始于 ${formatDateTime(status.startedAt)}`
                        : `结束于 ${formatDateTime(status.finishedAt)}`}
                    </span>
                  )}
                </div>
                {(running || status.total > 0) && (
                  <div
                    className="h-2 overflow-hidden rounded-full bg-ink/10"
                    role="progressbar"
                    aria-label="扫描进度"
                    aria-valuemin={0}
                    aria-valuemax={status.total}
                    aria-valuenow={status.done}
                  >
                    <div
                      className="h-full rounded-full bg-seal/75 transition-[width] duration-300"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}
                {status.error && <p className="text-xs text-seal">{status.error}</p>}
              </>
            ) : (
              <div className="h-12 animate-pulse rounded-lg bg-paper-deep/60" />
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => void startScan()}
                disabled={running || scanMutation.isPending}
                className="rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
              >
                {scanMutation.isPending
                  ? "提交中…"
                  : running
                    ? "扫描中…"
                    : status?.state === "done"
                      ? "重新扫描"
                      : "开始扫描"}
              </button>
              {scanActionError && <p className="text-xs text-seal">{scanActionError}</p>}
            </div>
          </div>
        )}
      </section>

      <section
        id="settings-library"
        aria-labelledby="library-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-paper-deep p-4 sm:p-6"
      >
        <div>
          <h2 id="library-heading" className="font-serif text-lg font-semibold">
            书库浏览
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            选择书库、页面缩略图与作者作品的翻页方式，默认无限下滚；返回书库时会恢复上次的页码和滚动位置。
          </p>
        </div>
        <div
          role="radiogroup"
          aria-label="列表翻页方式"
          className="mt-4 grid gap-2 sm:grid-cols-2"
        >
          {LIBRARY_PAGING_OPTIONS.map((option) => {
            const active = paging === option.value
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => changePaging(option.value)}
                className={`flex flex-col items-start rounded-xl border px-4 py-3 text-left transition ${
                  active
                    ? "border-seal bg-seal/10 text-ink"
                    : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
                }`}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <span
                    aria-hidden="true"
                    className={`grid h-4 w-4 place-items-center rounded-full border ${
                      active ? "border-seal" : "border-ink/30"
                    }`}
                  >
                    {active && <span className="h-2 w-2 rounded-full bg-seal" />}
                  </span>
                  {option.label}
                </span>
                <span className="mt-1 text-xs text-ink-soft">{option.hint}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section
        id="settings-reader"
        aria-labelledby="reader-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-paper-deep p-4 sm:p-6"
      >
        <div>
          <h2 id="reader-heading" className="font-serif text-lg font-semibold">
            阅读设置
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            设置打开漫画时的默认阅览模式、翻页方向与页面适配；阅读器内的切换会记住最近选择。
          </p>
        </div>

        <div className="mt-5 space-y-5">
          <div>
            <p className="text-sm font-medium">默认阅览模式</p>
            <div role="radiogroup" aria-label="默认阅览模式" className="mt-2 grid gap-2 sm:grid-cols-2">
              {READER_LAYOUT_OPTIONS.map((option) => {
                const active = readerLayout === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => changeReaderLayout(option.value)}
                    className={`flex flex-col items-start rounded-xl border px-4 py-3 text-left transition ${
                      active
                        ? "border-seal bg-seal/10 text-ink"
                        : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span
                        aria-hidden="true"
                        className={`grid h-4 w-4 place-items-center rounded-full border ${
                          active ? "border-seal" : "border-ink/30"
                        }`}
                      >
                        {active && <span className="h-2 w-2 rounded-full bg-seal" />}
                      </span>
                      {option.label}
                    </span>
                    <span className="mt-1 text-xs text-ink-soft">{option.hint}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <p className="text-sm font-medium">默认翻页方向</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              单页与双页模式下的左右翻页方向；单本在阅读器中切换的方向会作为该书单独设置优先使用。
            </p>
            {readerSettingsQuery.isError ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-ink/20 px-4 py-3 text-xs text-ink-soft">
                <span>{messageOf(readerSettingsQuery.error, "阅读设置读取失败")}</span>
                <button
                  type="button"
                  onClick={() => void readerSettingsQuery.refetch()}
                  className="rounded-full border border-ink/20 px-3 py-1 text-xs transition hover:bg-ink/5"
                >
                  重试
                </button>
              </div>
            ) : (
              <div
                role="radiogroup"
                aria-label="默认翻页方向"
                className="mt-2 grid gap-2 sm:grid-cols-2"
              >
                {READER_DIRECTION_OPTIONS.map((option) => {
                  const active = (readerSettings?.direction ?? "ltr") === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!readerSettings || readerSettingsMutation.isPending}
                      onClick={() => updateReaderDefaults({ direction: option.value })}
                      className={`flex flex-col items-start rounded-xl border px-4 py-3 text-left transition disabled:cursor-wait disabled:opacity-60 ${
                        active
                          ? "border-seal bg-seal/10 text-ink"
                          : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
                      }`}
                    >
                      <span className="flex items-center gap-2 text-sm font-medium">
                        <span
                          aria-hidden="true"
                          className={`grid h-4 w-4 place-items-center rounded-full border ${
                            active ? "border-seal" : "border-ink/30"
                          }`}
                        >
                          {active && <span className="h-2 w-2 rounded-full bg-seal" />}
                        </span>
                        {option.label}
                      </span>
                      <span className="mt-1 text-xs text-ink-soft">{option.hint}</span>
                    </button>
                  )
                })}
              </div>
            )}
            {readerSettingsMutation.isError && (
              <p className="mt-2 text-xs text-seal">
                {messageOf(readerSettingsMutation.error, "阅读设置保存失败")}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink/15 px-4 py-3">
            <div>
              <p className="text-sm font-medium">双页封面单独显示</p>
              <p className="mt-0.5 text-xs text-ink-soft">
                开启时封面单独一页，之后两页一组；关闭时从第一页起两页一组。
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={readerSettings?.doublePageCoverSingle ?? true}
              aria-label="双页封面单独显示"
              disabled={!readerSettings || readerSettingsMutation.isPending}
              onClick={() =>
                updateReaderDefaults({
                  doublePageCoverSingle: !(readerSettings?.doublePageCoverSingle ?? true),
                })
              }
              className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:cursor-wait disabled:opacity-60 ${
                (readerSettings?.doublePageCoverSingle ?? true) ? "bg-seal" : "bg-ink/20"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  (readerSettings?.doublePageCoverSingle ?? true) ? "left-6" : "left-1"
                }`}
              />
            </button>
          </div>

          <div>
            <p className="text-sm font-medium">默认页面适配（单页 / 双页）</p>
            <div role="radiogroup" aria-label="默认页面适配" className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {READER_FIT_OPTIONS.map((option) => {
                const active = readerFit === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={option.hint}
                    onClick={() => changeReaderFit(option.value)}
                    className={`rounded-full border px-3 py-2 text-sm transition ${
                      active
                        ? "border-seal bg-seal/10 text-ink"
                        : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div>
            <p className="text-sm font-medium">默认滚动适配（单页滚动）</p>
            <div role="radiogroup" aria-label="默认滚动适配" className="mt-2 grid grid-cols-3 gap-2">
              {READER_SCROLL_FIT_OPTIONS.map((option) => {
                const active = readerScrollFit === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={option.hint}
                    onClick={() => changeReaderScrollFit(option.value)}
                    className={`rounded-full border px-3 py-2 text-sm transition ${
                      active
                        ? "border-seal bg-seal/10 text-ink"
                        : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
                    }`}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <div id="settings-tags" className="scroll-mt-20">
        <SettingsTags />
      </div>

      <div id="settings-account" className="scroll-mt-20">
        <SettingsAccount />
      </div>

      <section
        id="settings-trash"
        aria-labelledby="trash-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-paper-deep p-4 sm:p-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="trash-heading" className="font-serif text-lg font-semibold">
              回收站
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              移入回收站的漫画可以恢复，也可以永久删除。
            </p>
          </div>
          <span className="text-xs tabular-nums text-ink-soft">{trash.length} 项</span>
        </div>

        {trashQuery.isError ? (
          <div className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-8 text-center">
            <p className="text-sm text-ink-soft">{messageOf(trashQuery.error, "回收站读取失败")}</p>
            <button
              type="button"
              onClick={() => void trashQuery.refetch()}
              className="mt-3 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
            >
              重试
            </button>
          </div>
        ) : trashQuery.isLoading ? (
          <div className="mt-4 space-y-2">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="h-20 animate-pulse rounded-xl bg-paper-deep/60" />
            ))}
          </div>
        ) : trash.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-10 text-center text-sm text-ink-soft">
            回收站是空的。在漫画详情页点击「移入回收站」后会出现在这里。
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-ink/15 overflow-hidden rounded-xl border border-ink/15 dark:divide-white/10">
            {trash.map((item) => (
              <TrashRow
                key={item.book.id}
                item={item}
                disabled={actionPending}
                onRestore={() => openTrashAction("restore", item)}
                onDelete={() => openTrashAction("delete", item)}
              />
            ))}
          </ul>
        )}
      </section>

      {action && (
        <ConfirmDialog
          title={action.kind === "restore" ? "恢复漫画" : "永久删除漫画"}
          description={
            action.kind === "restore" ? (
              <>
                将「{action.item.book.title || action.item.book.filename}」恢复到书库？
                文件会以原名「{action.item.book.filename}」放回漫画目录。
              </>
            ) : (
              <>
                永久删除「{action.item.book.title || action.item.book.filename}」？
                压缩包与阅读记录都会被移除，无法恢复。
              </>
            )
          }
          confirmLabel={action.kind === "restore" ? "恢复" : "永久删除"}
          pendingLabel={action.kind === "restore" ? "恢复中…" : "删除中…"}
          destructive={action.kind === "delete"}
          pending={actionPending}
          error={actionError}
          onConfirm={() => void confirmTrashAction()}
          onClose={() => setAction(null)}
        />
      )}
    </div>
  )
}

function TrashRow({
  item,
  disabled,
  onRestore,
  onDelete,
}: {
  item: TrashItem
  disabled: boolean
  onRestore: () => void
  onDelete: () => void
}) {
  const { book } = item
  const label = book.title || book.filename

  return (
    <li className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:gap-4 sm:p-4">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <TrashCover label={label} />
        <div className="min-w-0">
          <h3 className="truncate text-sm font-medium" title={label}>
            {label}
          </h3>
          <p className="mt-0.5 truncate text-xs text-ink-soft">{formatAuthorName(book.author || "未知作者")}</p>
          <p className="mt-1 break-all text-[16.5px] text-ink-soft/80">{book.filename}</p>
          <p className="mt-1 text-[16.5px] tabular-nums text-ink-soft/70 sm:hidden">
            {formatBytes(book.size)} · {formatDateTime(item.deletedAt)} 删除
          </p>
        </div>
      </div>

      <div className="hidden shrink-0 text-right text-xs tabular-nums text-ink-soft sm:block">
        <p>{formatBytes(book.size)}</p>
        <p className="mt-1 text-ink-soft/70">{formatDateTime(item.deletedAt)} 删除</p>
      </div>

      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={onRestore}
          disabled={disabled}
          className="flex-1 rounded-full border border-ink/20 px-3 py-1.5 text-xs transition hover:bg-ink/5 disabled:opacity-50 sm:flex-none"
        >
          恢复
        </button>
        <button
          type="button"
          onClick={onDelete}
          disabled={disabled}
          className="flex-1 rounded-full border border-red-700/25 px-3 py-1.5 text-xs text-red-700 transition hover:bg-red-700/10 disabled:opacity-50 dark:border-red-300/25 dark:text-red-300 dark:hover:bg-red-300/10 sm:flex-none"
        >
          永久删除
        </button>
      </div>
    </li>
  )
}

// The archive file has moved out of the library, so its cover endpoint would
// 404. Use the same generated cover style as a missing cover instead.
function TrashCover({ label }: { label: string }) {
  const { from, to } = gradientFor(label)
  return (
    <span
      className="relative flex h-16 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md ring-1 ring-ink/15"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
      aria-hidden="true"
    >
      <span className="font-serif text-lg text-white/85">{initialOf(label)}</span>
    </span>
  )
}
