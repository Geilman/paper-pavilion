import { useId, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ApiError, batchUpdateBooks, type BatchBookPatch } from "../api/client"
import { Dialog } from "./Dialog"

type BatchEditDialogProps = {
  ids: number[]
  onClose: () => void
  onSaved?: (message: string) => void
}

function splitTags(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((tag) => tag.trim())
    .filter(Boolean)
}

export default function BatchEditDialog({ ids, onClose, onSaved }: BatchEditDialogProps) {
  const queryClient = useQueryClient()
  const formId = useId()
  const [author, setAuthor] = useState("")
  const [series, setSeries] = useState("")
  const [volume, setVolume] = useState("")
  const [rating, setRating] = useState("")
  const [tagsAdd, setTagsAdd] = useState("")
  const [tagsRemove, setTagsRemove] = useState("")
  const [error, setError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: (patch: BatchBookPatch) => batchUpdateBooks(patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["book"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["tags"] })
      void queryClient.invalidateQueries({ queryKey: ["stats"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
    },
  })

  const save = async () => {
    const set: NonNullable<BatchBookPatch["set"]> = {}
    if (author.trim()) set.author = author.trim()
    if (series.trim()) set.series = series.trim()
    if (volume.trim()) set.volume = volume.trim()
    if (rating !== "") set.rating = Number(rating)
    const add = splitTags(tagsAdd)
    const remove = splitTags(tagsRemove)
    if (
      Object.keys(set).length === 0 &&
      add.length === 0 &&
      remove.length === 0
    ) {
      setError("至少填写一项要修改的内容")
      return
    }
    setError(null)
    try {
      const result = await mutation.mutateAsync({
        ids,
        set: Object.keys(set).length > 0 ? set : undefined,
        tagsAdd: add.length > 0 ? add : undefined,
        tagsRemove: remove.length > 0 ? remove : undefined,
      })
      const skipped = result.skipped > 0 ? `，跳过 ${result.skipped} 部` : ""
      onSaved?.(`已更新 ${result.updated} 部作品${skipped}`)
      onClose()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "批量保存失败，请稍后重试")
    }
  }

  return (
    <Dialog
      title={`批量编辑 ${ids.length} 部作品`}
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
            type="submit"
            form={formId}
            disabled={mutation.isPending}
            className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:opacity-50"
          >
            {mutation.isPending ? "保存中…" : "应用到所选"}
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <p className="rounded-lg bg-paper-deep/70 px-3 py-2 text-xs text-ink-soft">
          留空的字段保持不变。标签会追加或移除，不会覆盖每本书已有的其他标签。
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-ink-soft">作者</span>
            <input
              value={author}
              onChange={(event) => setAuthor(event.target.value)}
              placeholder="保持不变"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">系列</span>
            <input
              value={series}
              onChange={(event) => setSeries(event.target.value)}
              placeholder="保持不变"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">卷号</span>
            <input
              value={volume}
              onChange={(event) => setVolume(event.target.value)}
              placeholder="保持不变"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">评分</span>
            <select
              value={rating}
              onChange={(event) => setRating(event.target.value)}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            >
              <option value="">保持不变</option>
              <option value={0}>清除评分</option>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {"★".repeat(value)} {value} 星
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">添加标签</span>
            <input
              value={tagsAdd}
              onChange={(event) => setTagsAdd(event.target.value)}
              placeholder="用逗号分隔"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">移除标签</span>
            <input
              value={tagsRemove}
              onChange={(event) => setTagsRemove(event.target.value)}
              placeholder="用逗号分隔"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
