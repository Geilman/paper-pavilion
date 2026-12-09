import { useId, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  updateBookMetadata,
  type Book,
  type BookMetadataPatch,
  type ReadingDirection,
} from "../api/client"
import { Dialog } from "./Dialog"

type EditForm = {
  title: string
  englishTitle: string
  author: string
  tags: string
  rating: number
  series: string
  volume: string
  summary: string
  direction: ReadingDirection | ""
  note: string
}

type BookMetadataDialogProps = {
  book: Book
  onClose: () => void
  onSaved?: (book: Book) => void
}

export default function BookMetadataDialog({ book, onClose, onSaved }: BookMetadataDialogProps) {
  const queryClient = useQueryClient()
  const formId = useId()
  const [form, setForm] = useState<EditForm>(() => ({
    title: book.titleOverride,
    englishTitle: book.englishTitle,
    author: book.authorOverride,
    tags: book.tags.join(", "),
    rating: book.rating,
    series: book.series,
    volume: book.volume,
    summary: book.summary,
    direction: book.directionOverride,
    note: book.note,
  }))
  const [formError, setFormError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: (patch: BookMetadataPatch) => updateBookMetadata(book.id, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(["book", book.id], updated)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
    },
  })

  const save = async () => {
    const tags = form.tags
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
    setFormError(null)
    try {
      const updated = await mutation.mutateAsync({
        title: form.title.trim(),
        englishTitle: form.englishTitle.trim(),
        author: form.author.trim(),
        tags,
        rating: form.rating,
        series: form.series.trim(),
        volume: form.volume.trim(),
        summary: form.summary.trim(),
        direction: form.direction,
        note: form.note.trim(),
      })
      onSaved?.(updated)
      onClose()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "保存失败，请稍后重试")
    }
  }

  return (
    <Dialog
      title="编辑信息"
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
            className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#12110f] transition hover:opacity-90 disabled:opacity-50"
          >
            {mutation.isPending ? "保存中…" : "保存"}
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
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="text-ink-soft">标题</span>
            <input
              autoFocus
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder={book.title || "留空则使用解析标题"}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">作者</span>
            <input
              value={form.author}
              onChange={(event) => setForm({ ...form, author: event.target.value })}
              placeholder="留空则从文件名解析"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">英文标题</span>
            <input
              value={form.englishTitle}
              onChange={(event) => setForm({ ...form, englishTitle: event.target.value })}
              placeholder="可选，例如：A Silent Voice"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">标签</span>
            <input
              value={form.tags}
              onChange={(event) => setForm({ ...form, tags: event.target.value })}
              placeholder="用逗号分隔，例如：科幻, 冒险"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">评分</span>
            <select
              value={form.rating}
              onChange={(event) => setForm({ ...form, rating: Number(event.target.value) })}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            >
              <option value={0}>未评分</option>
              {[1, 2, 3, 4, 5].map((value) => (
                <option key={value} value={value}>
                  {"★".repeat(value)} {value} 星
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">系列</span>
            <input
              value={form.series}
              onChange={(event) => setForm({ ...form, series: event.target.value })}
              placeholder="可选，例如：银河英雄传说"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">卷号</span>
            <input
              value={form.volume}
              onChange={(event) => setForm({ ...form, volume: event.target.value })}
              placeholder="可选，例如：3 或 3.5"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">简介</span>
            <textarea
              value={form.summary}
              onChange={(event) => setForm({ ...form, summary: event.target.value })}
              rows={3}
              placeholder="可选，内容简介"
              className="mt-1 w-full resize-y rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm">
            <span className="text-ink-soft">阅读方向</span>
            <select
              value={form.direction}
              onChange={(event) =>
                setForm({
                  ...form,
                  direction: event.target.value as ReadingDirection | "",
                })
              }
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            >
              <option value="">跟随书库默认</option>
              <option value="rtl">从右向左</option>
              <option value="ltr">从左向右</option>
            </select>
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">备注</span>
            <textarea
              value={form.note}
              onChange={(event) => setForm({ ...form, note: event.target.value })}
              rows={2}
              className="mt-1 w-full resize-y rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
        </div>
        {formError && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {formError}
          </p>
        )}
      </form>
    </Dialog>
  )
}
