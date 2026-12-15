import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AUTH_CHANGED_EVENT,
  fetchAuthStatus,
  login,
  setupPassword,
  type AuthStatus,
} from "../api/client"

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid size-9 place-items-center rounded-lg bg-seal font-display text-xl text-[#0e0e10] shadow-sm">
        纸
      </span>
      <div>
        <p className="font-display text-xl leading-none text-ink">纸间阁</p>
        <p className="mt-1 text-[16.5px] tracking-[0.2em] text-ink-soft">PAPER PAVILION</p>
      </div>
    </div>
  )
}

function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10 text-ink">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-70 [background:radial-gradient(circle_at_18%_12%,rgba(113,147,237,0.14),transparent_42%),radial-gradient(circle_at_86%_82%,rgba(191,159,241,0.08),transparent_46%)]"
      />
      <div className="relative w-full max-w-[380px]">
        <Brand />
        <div className="mt-7 rounded-2xl border border-ink/12 bg-paper-deep/70 p-6 shadow-[0_24px_70px_-30px_rgba(30,28,25,0.35)] backdrop-blur-xl sm:p-7">
          {children}
        </div>
        <p className="mt-5 text-center text-[16.5px] tracking-wide text-ink-soft/70">
          NAS 漫画库 · 单用户访问
        </p>
      </div>
    </main>
  )
}

function LoadingScreen() {
  return (
    <main className="grid min-h-screen place-items-center text-ink">
      <div className="flex items-center gap-3 text-sm text-ink-soft">
        <span className="size-2 animate-pulse rounded-full bg-seal" />
        正在打开书库…
      </div>
    </main>
  )
}

function LoginScreen({ status, onAuthed }: { status: AuthStatus; onAuthed: (next: AuthStatus) => void }) {
  const firstRun = !status.initialized
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError("")
    if (firstRun && password !== confirm) {
      setError("两次输入的密码不一致")
      return
    }
    if (firstRun && password.length < 8) {
      setError("密码至少需要 8 个字符")
      return
    }
    if (!password) {
      setError("请输入密码")
      return
    }
    setPending(true)
    try {
      const next = firstRun ? await setupPassword(password) : await login(password)
      onAuthed(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请重试")
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthShell>
      <p className="text-[16.5px] font-medium tracking-[0.18em] text-seal">
        {firstRun ? "首次使用" : "欢迎回来"}
      </p>
      <h1 className="mt-2 font-serif text-2xl tracking-wide text-ink">
        {firstRun ? "为书库设置密码" : "登录纸间阁"}
      </h1>
      <p className="mt-2 text-[19.5px] leading-relaxed text-ink-soft">
        {firstRun
          ? "密码只保存在这台设备上，用于保护你的漫画库。设置后即可开始阅读。"
          : "输入密码以继续阅读你的漫画库。"}
      </p>
      <form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block">
          <span className="text-xs font-medium text-ink-soft">密码</span>
          <input
            autoFocus
            autoComplete={firstRun ? "new-password" : "current-password"}
            className="mt-1.5 w-full rounded-lg border border-ink/12 bg-paper px-3 py-2.5 text-sm text-ink outline-none transition focus:border-seal/70 focus:ring-2 focus:ring-seal/15"
            onChange={(event) => setPassword(event.target.value)}
            placeholder={firstRun ? "至少 8 个字符" : "请输入密码"}
            type="password"
            value={password}
          />
        </label>
        {firstRun && (
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">确认密码</span>
            <input
              autoComplete="new-password"
              className="mt-1.5 w-full rounded-lg border border-ink/12 bg-paper px-3 py-2.5 text-sm text-ink outline-none transition focus:border-seal/70 focus:ring-2 focus:ring-seal/15"
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="再输入一次"
              type="password"
              value={confirm}
            />
          </label>
        )}
        {error && (
          <p className="rounded-lg bg-red-500/10 px-3 py-2 text-[19.5px] text-red-700 dark:text-red-300" role="alert">
            {error}
          </p>
        )}
        <button
          className="w-full rounded-lg bg-seal px-4 py-2.5 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={pending}
          type="submit"
        >
          {pending ? "请稍候…" : firstRun ? "设置密码并进入" : "进入书库"}
        </button>
      </form>
    </AuthShell>
  )
}

function ErrorScreen({ retry }: { retry: () => void }) {
  return (
    <AuthShell>
      <h1 className="font-serif text-xl text-ink">无法连接书库</h1>
      <p className="mt-2 text-sm text-ink-soft">服务可能正在启动，请稍后重试。</p>
      <button
        className="mt-5 rounded-lg bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10]"
        onClick={retry}
        type="button"
      >
        重试
      </button>
    </AuthShell>
  )
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const authQuery = useQuery({
    queryKey: ["auth"],
    queryFn: fetchAuthStatus,
    staleTime: Infinity,
    retry: 1,
  })

  useEffect(() => {
    const onAuthChanged = () => {
      queryClient.setQueryData<AuthStatus>(["auth"], (old) =>
        old ? { ...old, authenticated: false } : old,
      )
    }
    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged)
    return () => window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged)
  }, [queryClient])

  if (authQuery.isLoading) return <LoadingScreen />
  if (authQuery.isError || !authQuery.data) return <ErrorScreen retry={() => void authQuery.refetch()} />

  const status = authQuery.data
  if (status.disabled || status.authenticated) return <>{children}</>

  return (
    <LoginScreen
      status={status}
      onAuthed={(next) => queryClient.setQueryData<AuthStatus>(["auth"], next)}
    />
  )
}
