import { useEffect, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  deleteTrash,
  fetchScanStatus,
  fetchTrash,
  restoreTrash,
  triggerScan,
  type ScanState,
  type TrashItem,
} from "../api/client"
import { ConfirmDialog } from "../components/Dialog"
import SettingsAccount from "../components/SettingsAccount"
import SettingsTags from "../components/SettingsTags"
import { formatBytes, formatDateTime, gradientFor, initialOf } from "../lib/utils"
import { readLibraryPaging, saveLibraryPaging, type LibraryPaging } from "../lib/prefs"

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

const SECTIONS = [
  { id: "settings-scan", label: "扫描" },
  { id: "settings-library", label: "书库" },
  { id: "settings-tags", label: "标签" },
  { id: "settings-account", label: "账户" },
  { id: "settings-trash", label: "回收站" },
]

const LIBRARY_PAGING_OPTIONS: {
  value: LibraryPaging
  label: string
  hint: string
}[] = [
  { value: "infinite", label: "无限下滚", hint: "滚动到列表底部时自动加载下一页" },
  { value: "paged", label: "翻页切换", hint: "使用列表底部的页码按钮翻页" },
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
      <header>
        <p className="text-sm text-ink-soft">调整书库浏览、扫描书库、整理标签、管理回收站与账户访问。</p>
        <nav
          aria-label="设置分区"
          className="sticky top-2 z-10 mt-4 flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-ink/15 bg-paper-deep p-1 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.55)]"
        >
          {SECTIONS.map((section) => (
            <a
              key={section.id}
              href={`#${section.id}`}
              className="rounded-full px-3 py-1.5 text-[18px] text-ink-soft transition hover:bg-ink/5 hover:text-ink"
            >
              {section.label}
            </a>
          ))}
        </nav>
      </header>

      <section
        id="settings-scan"
        aria-labelledby="scan-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-white/40 p-4 dark:bg-white/5 sm:p-6"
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
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-white/40 p-4 dark:bg-white/5 sm:p-6"
      >
        <div>
          <h2 id="library-heading" className="font-serif text-lg font-semibold">
            书库浏览
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            选择漫画列表的翻页方式，默认无限下滚；返回书库时会恢复上次的页码和滚动位置。
          </p>
        </div>
        <div
          role="radiogroup"
          aria-label="书库翻页方式"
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

      <div id="settings-tags" className="scroll-mt-20">
        <SettingsTags />
      </div>

      <div id="settings-account" className="scroll-mt-20">
        <SettingsAccount />
      </div>

      <section
        id="settings-trash"
        aria-labelledby="trash-heading"
        className="scroll-mt-20 rounded-2xl border border-ink/15 bg-white/40 p-4 dark:bg-white/5 sm:p-6"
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
          <p className="mt-0.5 truncate text-xs text-ink-soft">{book.author || "未知作者"}</p>
          <p className="mt-1 break-all font-mono text-[16.5px] text-ink-soft/80">{book.filename}</p>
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
