import { useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  changePassword,
  fetchAuthStatus,
  logout,
  type AuthStatus,
} from "../api/client"

export default function SettingsAccount() {
  const queryClient = useQueryClient()
  const authQuery = useQuery({
    queryKey: ["auth"],
    queryFn: fetchAuthStatus,
    staleTime: Infinity,
  })
  const status = authQuery.data

  const [currentPassword, setCurrentPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [confirmPassword, setConfirmPassword] = useState("")
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  const logoutMutation = useMutation({
    mutationFn: logout,
    onSuccess: () => {
      // Keep the auth entry so AuthGate flips to the login screen immediately;
      // drop every other cached response so the next user starts clean.
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" })
      queryClient.setQueryData<AuthStatus>(["auth"], (old) =>
        old ? { ...old, authenticated: false } : old,
      )
    },
  })

  const passwordMutation = useMutation({
    mutationFn: () => changePassword(currentPassword, newPassword),
    onSuccess: () => {
      setCurrentPassword("")
      setNewPassword("")
      setConfirmPassword("")
      setError("")
      setNotice("密码已更新，其他设备上的登录已退出。")
    },
    onError: (err) => {
      setNotice("")
      setError(err instanceof Error ? err.message : "修改失败，请重试")
    },
  })

  function submitPassword(event: FormEvent) {
    event.preventDefault()
    setError("")
    setNotice("")
    if (newPassword.length < 8) {
      setError("新密码至少需要 8 个字符")
      return
    }
    if (newPassword !== confirmPassword) {
      setError("两次输入的新密码不一致")
      return
    }
    passwordMutation.mutate()
  }

  return (
    <section
      aria-labelledby="account-heading"
      className="rounded-2xl border border-ink/15 bg-paper-deep p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="account-heading" className="font-serif text-lg font-semibold">
            账户与访问
          </h2>
          <p className="mt-1 text-xs text-ink-soft">
            {status?.disabled
              ? "当前部署已关闭访问认证（AUTH_DISABLED）。"
              : status?.passwordManagedByEnv
                ? `密码由 AUTH_PASSWORD 环境变量管理。当前账户：${status.username || "root"}。`
                : `当前账户：${status?.username || "root"}。修改密码会让其他设备上的登录失效。`}
          </p>
        </div>
        {!status?.disabled && (
          <button
            type="button"
            onClick={() => logoutMutation.mutate()}
            disabled={logoutMutation.isPending}
            className="rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5 disabled:opacity-50"
          >
            {logoutMutation.isPending ? "退出中…" : "退出登录"}
          </button>
        )}
      </div>

      {status && !status.disabled && !status.passwordManagedByEnv && (
        <form className="mt-5 grid gap-3 sm:max-w-md" onSubmit={submitPassword}>
          <label className="block">
            <span className="text-xs font-medium text-ink-soft">当前密码</span>
            <input
              autoComplete="current-password"
              className="mt-1.5 w-full rounded-lg border border-ink/12 bg-paper px-3 py-2 text-sm outline-none transition focus:border-seal/70 focus:ring-2 focus:ring-seal/15"
              onChange={(event) => setCurrentPassword(event.target.value)}
              type="password"
              value={currentPassword}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">新密码</span>
              <input
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-lg border border-ink/12 bg-paper px-3 py-2 text-sm outline-none transition focus:border-seal/70 focus:ring-2 focus:ring-seal/15"
                onChange={(event) => setNewPassword(event.target.value)}
                placeholder="至少 8 个字符"
                type="password"
                value={newPassword}
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-ink-soft">确认新密码</span>
              <input
                autoComplete="new-password"
                className="mt-1.5 w-full rounded-lg border border-ink/12 bg-paper px-3 py-2 text-sm outline-none transition focus:border-seal/70 focus:ring-2 focus:ring-seal/15"
                onChange={(event) => setConfirmPassword(event.target.value)}
                type="password"
                value={confirmPassword}
              />
            </label>
          </div>
          {error && <p className="text-xs text-red-700 dark:text-red-300">{error}</p>}
          {notice && <p className="text-xs text-emerald-700 dark:text-emerald-400">{notice}</p>}
          <button
            type="submit"
            disabled={passwordMutation.isPending}
            className="justify-self-start rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
          >
            {passwordMutation.isPending ? "保存中…" : "修改密码"}
          </button>
        </form>
      )}
    </section>
  )
}
