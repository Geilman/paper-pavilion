import { useEffect, useId, useRef, type ReactNode } from "react"

type DialogProps = {
  title: string
  children: ReactNode
  footer?: ReactNode
  onClose: () => void
  dismissable?: boolean
  wide?: boolean
}

export function Dialog({
  title,
  children,
  footer,
  onClose,
  dismissable = true,
  wide = false,
}: DialogProps) {
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && dismissable) closeRef.current()
    }
    const overflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    document.addEventListener("keydown", onKey)
    return () => {
      document.body.style.overflow = overflow
      document.removeEventListener("keydown", onKey)
    }
  }, [dismissable])

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && dismissable) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-ink/15 bg-paper shadow-2xl sm:rounded-2xl ${
          wide ? "sm:max-w-2xl" : "sm:max-w-lg"
        }`}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ink/15 px-5 py-4">
          <h2 id={titleId} className="font-serif text-lg font-semibold">
            {title}
          </h2>
          {dismissable && (
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭"
              className="rounded-full px-2 py-0.5 text-lg leading-none text-ink-soft transition hover:bg-ink/5 hover:text-ink"
            >
              ✕
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-ink/15 px-5 py-4">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

type ConfirmDialogProps = {
  title: string
  description?: ReactNode
  confirmLabel?: string
  pendingLabel?: string
  destructive?: boolean
  pending?: boolean
  error?: string | null
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = "确认",
  pendingLabel = "处理中…",
  destructive = false,
  pending = false,
  error,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      dismissable={!pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-wait disabled:opacity-50 ${
              destructive
                ? "bg-red-700 text-white hover:bg-red-800"
                : "bg-seal text-[#0e0e10] hover:opacity-90"
            }`}
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </>
      }
    >
      {description && <div className="text-sm leading-relaxed text-ink-soft">{description}</div>}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
          {error}
        </p>
      )}
    </Dialog>
  )
}

type TextFieldDialogProps = {
  title: string
  label: string
  value: string
  placeholder?: string
  hint?: string
  confirmLabel?: string
  pendingLabel?: string
  pending?: boolean
  error?: string | null
  onChange: (value: string) => void
  onSubmit: () => void
  onClose: () => void
}

export function TextFieldDialog({
  title,
  label,
  value,
  placeholder,
  hint,
  confirmLabel = "保存",
  pendingLabel = "保存中…",
  pending = false,
  error,
  onChange,
  onSubmit,
  onClose,
}: TextFieldDialogProps) {
  const formId = useId()

  return (
    <Dialog
      title={title}
      onClose={onClose}
      dismissable={!pending}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-lg border border-ink/15 px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="submit"
            form={formId}
            disabled={pending}
            className="rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
          >
            {pending ? pendingLabel : confirmLabel}
          </button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(event) => {
          event.preventDefault()
          onSubmit()
        }}
      >
        <label className="block text-sm">
          <span className="text-ink-soft">{label}</span>
          <input
            autoFocus
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder={placeholder}
            className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
          />
        </label>
        {hint && <p className="mt-2 text-xs text-ink-soft/80">{hint}</p>}
        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  )
}
