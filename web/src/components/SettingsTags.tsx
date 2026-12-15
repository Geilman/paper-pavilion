import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  deleteTag,
  fetchTags,
  renameTag,
  type AuthorCount,
} from "../api/client"
import { ConfirmDialog, Dialog } from "./Dialog"

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

export default function SettingsTags() {
  const queryClient = useQueryClient()
  const tagsQuery = useQuery({ queryKey: ["tags"], queryFn: fetchTags })
  const [editing, setEditing] = useState<AuthorCount | null>(null)
  const [renameValue, setRenameValue] = useState("")
  const [deleting, setDeleting] = useState<AuthorCount | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["tags"] })
    void queryClient.invalidateQueries({ queryKey: ["books"] })
    void queryClient.invalidateQueries({ queryKey: ["book"] })
    void queryClient.invalidateQueries({ queryKey: ["authors"] })
  }

  const renameMutation = useMutation({
    mutationFn: ({ from, to }: { from: string; to: string }) => renameTag(from, to),
    onSuccess: (result) => {
      setNotice(`已更新 ${result.updated} 部作品`)
      setEditing(null)
      refresh()
    },
  })
  const deleteMutation = useMutation({
    mutationFn: (name: string) => deleteTag(name),
    onSuccess: (result) => {
      setNotice(`已从 ${result.updated} 部作品中移除标签`)
      setDeleting(null)
      refresh()
    },
  })

  const tags = tagsQuery.data ?? []
  const pending = renameMutation.isPending || deleteMutation.isPending

  const openRename = (tag: AuthorCount) => {
    setError(null)
    setRenameValue(tag.name)
    setEditing(tag)
  }

  const submitRename = async () => {
    if (!editing) return
    const next = renameValue.trim()
    if (!next) {
      setError("标签名不能为空；如需移除请使用删除。")
      return
    }
    if (next === editing.name) {
      setEditing(null)
      return
    }
    setError(null)
    try {
      await renameMutation.mutateAsync({ from: editing.name, to: next })
    } catch (err) {
      setError(messageOf(err, "重命名失败"))
    }
  }

  return (
    <section
      aria-labelledby="tags-heading"
      className="rounded-2xl border border-ink/15 bg-white/40 p-4 dark:bg-white/5 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="tags-heading" className="font-serif text-lg font-semibold">
            标签管理
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            合并、重命名或删除全库标签。重命名同名标签会自动合并。
          </p>
        </div>
        <span className="text-xs tabular-nums text-ink-soft">{tags.length} 个标签</span>
      </div>

      {notice && (
        <p role="status" className="mt-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          {notice}
        </p>
      )}

      {tagsQuery.isError ? (
        <div className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-8 text-center">
          <p className="text-sm text-ink-soft">{messageOf(tagsQuery.error, "标签读取失败")}</p>
          <button
            type="button"
            onClick={() => void tagsQuery.refetch()}
            className="mt-3 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
          >
            重试
          </button>
        </div>
      ) : tagsQuery.isLoading ? (
        <div className="mt-4 space-y-2">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} className="h-10 animate-pulse rounded-lg bg-paper-deep/60" />
          ))}
        </div>
      ) : tags.length === 0 ? (
        <p className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-6 text-center text-sm text-ink-soft">
          还没有标签。可以在书详情或列表的编辑窗口里添加。
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-ink/15 rounded-xl border border-ink/15 bg-paper/50">
          {tags.map((tag) => (
            <li key={tag.name} className="flex items-center gap-3 px-3 py-2.5">
              <span className="min-w-0 flex-1 truncate text-sm text-ink">{tag.name}</span>
              <span className="rounded-full border border-ink/15 px-2 py-0.5 text-[16.5px] tabular-nums text-ink-soft">
                {tag.count} 部
              </span>
              <button
                type="button"
                onClick={() => openRename(tag)}
                className="rounded-md px-2 py-1 text-xs text-ink-soft transition hover:bg-ink/5 hover:text-ink"
              >
                重命名
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null)
                  setDeleting(tag)
                }}
                className="rounded-md px-2 py-1 text-xs text-red-700 transition hover:bg-red-700/10 dark:text-red-300 dark:hover:bg-red-300/10"
              >
                删除
              </button>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <Dialog
          title="重命名标签"
          onClose={() => !pending && setEditing(null)}
          dismissable={!pending}
          footer={
            <>
              <button
                type="button"
                onClick={() => setEditing(null)}
                disabled={pending}
                className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void submitRename()}
                disabled={pending}
                className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:opacity-50"
              >
                {pending ? "保存中…" : "保存"}
              </button>
            </>
          }
        >
          <label className="block text-sm">
            <span className="text-ink-soft">
              将「{editing.name}」重命名为（会影响 {editing.count} 部作品）
            </span>
            <input
              autoFocus
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  void submitRename()
                }
              }}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          {error && <p className="mt-3 text-xs text-seal">{error}</p>}
        </Dialog>
      )}

      {deleting && (
        <ConfirmDialog
          title="删除标签"
          description={`从 ${deleting.count} 部作品中移除标签「${deleting.name}」？作品本身不受影响。`}
          confirmLabel="删除"
          destructive
          pending={deleteMutation.isPending}
          error={error}
          onClose={() => setDeleting(null)}
          onConfirm={() => {
            setError(null)
            void deleteMutation.mutateAsync(deleting.name).catch((err) => {
              setError(messageOf(err, "删除失败"))
            })
          }}
        />
      )}
    </section>
  )
}
