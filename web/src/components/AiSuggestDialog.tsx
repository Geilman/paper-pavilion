import { useEffect, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  suggestBookMetadata,
  updateBookMetadata,
  type AiSuggestResult,
  type Book,
  type BookMetadataPatch,
} from "../api/client"
import { Dialog } from "./Dialog"

type FieldKey = "title" | "englishTitle" | "author" | "series" | "volume" | "summary" | "tags"

const FIELD_LABELS: Record<FieldKey, string> = {
  title: "标题",
  englishTitle: "英文标题",
  author: "作者",
  series: "系列",
  volume: "卷号",
  summary: "简介",
  tags: "标签",
}

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

function currentValue(book: Book, field: FieldKey): string {
  if (field === "tags") return book.tags.join(", ")
  return book[field] ?? ""
}

function suggestedValue(result: AiSuggestResult, field: FieldKey): string {
  const suggestion = result.suggestion
  if (field === "tags") return suggestion.tags.join(", ")
  return suggestion[field] ?? ""
}

type AiSuggestDialogProps = {
  book: Book
  onClose: () => void
  onApplied?: (book: Book) => void
}

export default function AiSuggestDialog({ book, onClose, onApplied }: AiSuggestDialogProps) {
  const queryClient = useQueryClient()
  const [result, setResult] = useState<AiSuggestResult | null>(null)
  const [selected, setSelected] = useState<Set<FieldKey>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const suggestMutation = useMutation({
    mutationFn: () => suggestBookMetadata(book.id),
    onSuccess: (data) => {
      setResult(data)
      const defaults = (Object.keys(FIELD_LABELS) as FieldKey[]).filter((field) => {
        const next = suggestedValue(data, field).trim()
        return next.length > 0 && next !== currentValue(book, field).trim()
      })
      setSelected(new Set(defaults))
      setError(data.warnings.length > 0 ? data.warnings.join("；") : null)
    },
    onError: (err) => setError(messageOf(err, "AI 查询失败")),
  })

  useEffect(() => {
    suggestMutation.mutate()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [book.id])

  const applyMutation = useMutation({
    mutationFn: (patch: BookMetadataPatch) => updateBookMetadata(book.id, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(["book", book.id], updated)
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["tags"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
      onApplied?.(updated)
      onClose()
    },
    onError: (err) => setError(messageOf(err, "写入失败")),
  })

  const pending = suggestMutation.isPending || applyMutation.isPending
  const fields = (Object.keys(FIELD_LABELS) as FieldKey[]).filter(
    (field) => result && suggestedValue(result, field).trim().length > 0,
  )

  const apply = async () => {
    if (!result || selected.size === 0) return
    const patch: BookMetadataPatch = {}
    const suggestion = result.suggestion
    if (selected.has("title")) patch.title = suggestion.title.trim()
    if (selected.has("englishTitle")) patch.englishTitle = suggestion.englishTitle.trim()
    if (selected.has("author")) patch.author = suggestion.author.trim()
    if (selected.has("series")) patch.series = suggestion.series.trim()
    if (selected.has("volume")) patch.volume = suggestion.volume.trim()
    if (selected.has("summary")) patch.summary = suggestion.summary.trim()
    if (selected.has("tags")) patch.tags = suggestion.tags
    setError(null)
    await applyMutation.mutateAsync(patch)
  }

  return (
    <Dialog
      title="AI 补全元数据"
      onClose={onClose}
      dismissable={!pending}
      wide
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
          >
            关闭
          </button>
          <button
            type="button"
            onClick={() => void suggestMutation.mutateAsync().catch(() => undefined)}
            disabled={pending}
            className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
          >
            重新查询
          </button>
          <button
            type="button"
            onClick={() => void apply()}
            disabled={pending || selected.size === 0}
            className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#12110f] transition hover:opacity-90 disabled:opacity-50"
          >
            {applyMutation.isPending ? "写入中…" : `写入所选 ${selected.size} 项`}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="rounded-lg bg-paper-deep/70 px-3 py-2 text-xs text-ink-soft">
          根据公开资料生成的建议，可能有误。只会写入你勾选的字段，评分、阅读进度与阅读方向不会被修改。
        </p>

        {suggestMutation.isPending && (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-ink/20 px-4 py-8 text-sm text-ink-soft">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-seal/40 border-t-seal" />
            正在查询资料来源并生成建议…
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {error}
          </p>
        )}

        {result && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-soft">
              <span>
                置信度 {Math.round((result.suggestion.confidence || 0) * 100)}%
              </span>
              {result.candidates.map((candidate) => (
                <a
                  key={candidate.url}
                  href={candidate.url}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-full border border-ink/15 px-2.5 py-1 transition hover:border-seal/40 hover:text-seal"
                >
                  {candidate.source} · {candidate.title}
                </a>
              ))}
            </div>

            <div className="space-y-2">
              {fields.length === 0 && (
                <p className="rounded-xl border border-dashed border-ink/20 px-4 py-6 text-center text-sm text-ink-soft">
                  没有生成可写入的字段。
                </p>
              )}
              {fields.map((field) => {
                const checked = selected.has(field)
                return (
                  <label
                    key={field}
                    className={`block cursor-pointer rounded-xl border p-3 transition ${
                      checked
                        ? "border-seal/40 bg-seal/[0.06]"
                        : "border-ink/15 hover:bg-ink/[0.025]"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-xs text-ink-soft">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelected((current) => {
                            const next = new Set(current)
                            if (next.has(field)) next.delete(field)
                            else next.add(field)
                            return next
                          })
                        }
                        className="h-3.5 w-3.5 accent-seal"
                      />
                      {FIELD_LABELS[field]}
                    </span>
                    <div className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
                      <p className="min-w-0 break-words text-ink-soft/80">
                        <span className="mr-1 text-[10px] uppercase tracking-wide">现在</span>
                        {currentValue(book, field) || "—"}
                      </p>
                      <p className="min-w-0 break-words text-ink">
                        <span className="mr-1 text-[10px] uppercase tracking-wide text-seal">
                          建议
                        </span>
                        {suggestedValue(result, field)}
                      </p>
                    </div>
                  </label>
                )
              })}
            </div>

            {result.suggestion.sourceUrls.length > 0 && (
              <div className="text-xs text-ink-soft">
                来源：
                {result.suggestion.sourceUrls.map((url) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    className="ml-2 underline decoration-ink/20 underline-offset-2 hover:text-seal"
                  >
                    {url}
                  </a>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  )
}
