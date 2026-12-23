import { useId, useRef, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  coverUrl,
  renameBook,
  updateBookMetadata,
  type Book,
  type BookLanguage,
  type BookMetadataPatch,
} from "../api/client"
import { LANGUAGE_OPTIONS } from "../lib/languages"
import { hasUncensoredMark } from "../lib/uncensored"
import { validateBookFilename } from "../lib/validation"
import BookCoverPanel from "./BookCoverPanel"
import { Dialog } from "./Dialog"

type EditForm = {
  filename: string
  title: string
  englishTitle: string
  author: string
  tags: string
  rating: number
  series: string
  volume: string
  language: BookLanguage
  uncensored: boolean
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
    filename: book.filename,
    title: book.titleOverride,
    englishTitle: book.englishTitle,
    author: book.authorOverride,
    tags: book.tags.join(", "),
    rating: book.rating,
    series: book.series,
    volume: book.volume,
    language: book.language,
    uncensored: book.uncensored,
    note: book.note,
  }))
  const [formError, setFormError] = useState<string | null>(null)
  const [coverOpen, setCoverOpen] = useState(false)
  const savedFilenameRef = useRef(book.filename)
  const autoUncensored = hasUncensoredMark(form.title.trim() || book.title || book.filename)
  const mutation = useMutation({
    mutationFn: async ({ filename, patch }: { filename: string; patch: BookMetadataPatch }) => {
      if (filename !== savedFilenameRef.current) {
        const renamed = await renameBook(book.id, filename)
        savedFilenameRef.current = filename
        queryClient.setQueryData(["book", book.id], renamed)
        void queryClient.invalidateQueries({ queryKey: ["books"] })
        void queryClient.invalidateQueries({ queryKey: ["authors"] })
        void queryClient.invalidateQueries({ queryKey: ["continue"] })
      }
      return updateBookMetadata(book.id, patch)
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(["book", book.id], updated)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
    },
  })

  const save = async () => {
    const filename = form.filename.trim()
    if (filename !== savedFilenameRef.current) {
      const invalid = validateBookFilename(filename)
      if (invalid) {
        setFormError(invalid)
        return
      }
    }
    const tags = form.tags
      .split(/[,，]/)
      .map((tag) => tag.trim())
      .filter(Boolean)
    setFormError(null)
    try {
      const updated = await mutation.mutateAsync({
        filename,
        patch: {
          title: form.title.trim(),
          englishTitle: form.englishTitle.trim(),
          author: form.author.trim(),
          tags,
          rating: form.rating,
          series: form.series.trim(),
          volume: form.volume.trim(),
          language: form.language,
          uncensored: autoUncensored || form.uncensored,
          note: form.note.trim(),
        },
      })
      onSaved?.(updated)
      onClose()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "保存失败，请稍后重试")
    }
  }

  return (
    <>
    {!coverOpen && (
    <Dialog
      title="编辑元数据"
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
            {mutation.isPending ? "保存中…" : "保存"}
          </button>
        </>
      }
    >
      <div className="mb-4 flex items-center gap-3 rounded-xl border border-ink/15 bg-paper-deep/35 p-2.5">
        <img
          src={coverUrl(book.id, 182, book.mtime)}
          alt={`${book.title || book.filename} 封面`}
          className="aspect-[182/257] w-11 shrink-0 rounded-md bg-paper-deep object-cover ring-1 ring-ink/15"
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">封面</p>
          <p className="mt-0.5 text-xs leading-relaxed text-ink-soft">
            从页面裁切新的 B5 封面，写入压缩包第一张。
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCoverOpen(true)}
          className="shrink-0 rounded-lg border border-ink/15 px-3 py-1.5 text-xs text-ink-soft transition hover:bg-ink/5 hover:text-ink"
        >
          新建封面
        </button>
      </div>
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">标题</span>
            <input
              autoFocus
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder={book.title || "留空则使用解析标题"}
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="text-ink-soft">文件名</span>
            <input
              value={form.filename}
              onChange={(event) => setForm({ ...form, filename: event.target.value })}
              placeholder="文件名.zip"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
            <span className="mt-1 block text-xs text-ink-soft">
              重命名漫画文件；只支持 .zip 或 .cbz，阅读进度会保留。
            </span>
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
            <span className="text-ink-soft">语言</span>
            <select
              value={form.language}
              onChange={(event) =>
                setForm({ ...form, language: event.target.value as BookLanguage })
              }
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            >
              {LANGUAGE_OPTIONS.map((option) => (
                <option key={option.value || "unset"} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-start gap-2.5 rounded-lg border border-ink/15 bg-paper px-3 py-2.5 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={autoUncensored || form.uncensored}
              disabled={autoUncensored}
              onChange={(event) =>
                setForm({ ...form, uncensored: event.target.checked })
              }
              className="mt-0.5 h-4 w-4 accent-seal"
            />
            <span>
              <span className="text-ink">无修正</span>
              <span className="ml-2 text-xs text-ink-soft">
                {autoUncensored
                  ? "标题含「无修正」，已自动开启"
                  : "标题含「无修正」时会自动开启"}
              </span>
            </span>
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
            <span className="text-ink-soft">标签</span>
            <input
              value={form.tags}
              onChange={(event) => setForm({ ...form, tags: event.target.value })}
              placeholder="用逗号分隔，例如：科幻, 冒险"
              className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
            />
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
    )}
    {coverOpen && (
      <BookCoverPanel
        book={book}
        onClose={() => setCoverOpen(false)}
        onSaved={(updated) => {
          queryClient.setQueryData(["book", book.id], updated)
          onSaved?.(updated)
        }}
      />
    )}
    </>
  )
}
