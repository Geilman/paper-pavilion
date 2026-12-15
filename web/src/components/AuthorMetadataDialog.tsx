import { useId, useState } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  updateAuthor,
  type AuthorProfile,
  type AuthorProfilePatch,
} from "../api/client"
import { formatAuthorName } from "../lib/authors"
import { Dialog } from "./Dialog"

type AuthorMetadataDialogProps = {
  author: AuthorProfile
  onClose: () => void
}

export default function AuthorMetadataDialog({ author, onClose }: AuthorMetadataDialogProps) {
  const queryClient = useQueryClient()
  const formId = useId()
  const [englishName, setEnglishName] = useState(() => formatAuthorName(author.englishName))
  const [japaneseName, setJapaneseName] = useState(author.japaneseName)
  const [aliases, setAliases] = useState(author.aliases.join(", "))
  const [formError, setFormError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: (patch: AuthorProfilePatch) => updateAuthor(author.name, patch),
    onSuccess: (updated) => {
      queryClient.setQueryData(["author", author.name], updated)
      void queryClient.invalidateQueries({ queryKey: ["author"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["books"] })
    },
  })

  const save = async () => {
    const patch: AuthorProfilePatch = {
      englishName: formatAuthorName(englishName.trim()),
      japaneseName: japaneseName.trim(),
      aliases: aliases
        .split(/[,，\n]/)
        .map((alias) => alias.trim())
        .filter(Boolean),
    }
    setFormError(null)
    try {
      await mutation.mutateAsync(patch)
      onClose()
    } catch (error) {
      setFormError(error instanceof ApiError ? error.message : "保存失败，请稍后重试")
    }
  }

  return (
    <Dialog
      title="编辑作者信息"
      onClose={onClose}
      dismissable={!mutation.isPending}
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
      <form
        id={formId}
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <label className="block text-sm">
          <span className="text-ink-soft">作者名</span>
          <input
            value={formatAuthorName(author.name)}
            readOnly
            aria-readonly="true"
            className="mt-1 w-full cursor-default rounded-lg border border-ink/15 bg-paper-deep/40 px-3 py-2 text-ink-soft outline-none"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-soft">英文名</span>
          <input
            autoFocus
            value={englishName}
            onChange={(event) => setEnglishName(event.target.value)}
            placeholder="可选"
            className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-soft">日文名</span>
          <input
            value={japaneseName}
            onChange={(event) => setJapaneseName(event.target.value)}
            placeholder="可选"
            className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
          />
        </label>
        <label className="block text-sm">
          <span className="text-ink-soft">别名</span>
          <textarea
            value={aliases}
            onChange={(event) => setAliases(event.target.value)}
            rows={3}
            placeholder="用逗号或换行分隔；解析到别名作者的作品会归到该作者"
            className="mt-1 w-full resize-y rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
          />
          <span className="mt-1 block text-xs text-ink-soft">
            用逗号或换行分隔；解析到别名作者的作品会归到该作者。
          </span>
        </label>
        {formError && (
          <p role="alert" className="rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {formError}
          </p>
        )}
      </form>
    </Dialog>
  )
}
