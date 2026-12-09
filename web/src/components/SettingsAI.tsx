import { useEffect, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  ApiError,
  fetchAiSettings,
  saveAiSettings,
  testAiSettings,
  type AiProvider,
  type AiSettingsInput,
} from "../api/client"

function messageOf(error: unknown, fallback: string): string {
  return error instanceof ApiError ? error.message : fallback
}

type Form = {
  enabled: boolean
  provider: AiProvider
  baseUrl: string
  model: string
  apiKey: string
  clearApiKey: boolean
  sources: string[]
}

const EMPTY_FORM: Form = {
  enabled: false,
  provider: "openai",
  baseUrl: "",
  model: "",
  apiKey: "",
  clearApiKey: false,
  sources: [],
}

export default function SettingsAI() {
  const queryClient = useQueryClient()
  const settingsQuery = useQuery({ queryKey: ["ai", "settings"], queryFn: fetchAiSettings })
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<string | null>(null)

  useEffect(() => {
    const settings = settingsQuery.data
    if (!settings) return
    setForm({
      enabled: settings.enabled,
      provider: settings.provider,
      baseUrl: settings.baseUrl,
      model: settings.model,
      apiKey: "",
      clearApiKey: false,
      sources: settings.sources,
    })
  }, [settingsQuery.data])

  const input = (): AiSettingsInput => ({
    enabled: form.enabled,
    provider: form.provider,
    baseUrl: form.baseUrl.trim(),
    model: form.model.trim(),
    apiKey: form.apiKey.trim() || undefined,
    clearApiKey: form.clearApiKey,
    sources: form.sources,
  })

  const saveMutation = useMutation({
    mutationFn: () => saveAiSettings(input()),
    onSuccess: (settings) => {
      queryClient.setQueryData(["ai", "settings"], settings)
      setForm((current) => ({ ...current, apiKey: "", clearApiKey: false }))
      setNotice("AI 设置已保存")
      setError(null)
    },
    onError: (err) => setError(messageOf(err, "保存失败")),
  })
  const testMutation = useMutation({
    mutationFn: () => testAiSettings(input()),
    onSuccess: (result) => {
      setTestResult(`连接成功，用时 ${result.latencyMs} ms${result.message ? ` · ${result.message}` : ""}`)
      setError(null)
    },
    onError: (err) => {
      setTestResult(null)
      setError(messageOf(err, "连接测试失败"))
    },
  })

  const pending = saveMutation.isPending || testMutation.isPending
  const settings = settingsQuery.data
  const sources = settings?.sourceOptions ?? []

  const toggleSource = (id: string) => {
    setForm((current) => ({
      ...current,
      sources: current.sources.includes(id)
        ? current.sources.filter((item) => item !== id)
        : [...current.sources, id],
    }))
  }

  return (
    <section
      aria-labelledby="ai-heading"
      className="rounded-2xl border border-ink/15 bg-white/40 p-4 dark:bg-white/5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ai-heading" className="font-serif text-lg font-semibold">
            AI 元数据助手
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-ink-soft">
            使用 OpenAI 兼容接口或 Anthropic 模型，结合 Bangumi / AniList 的公开资料生成补全建议。
            建议只在书详情页逐项确认后写入，不会自动修改元数据。
          </p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={form.enabled}
            onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
            className="h-4 w-4 accent-seal"
          />
          启用
        </label>
      </div>

      {settingsQuery.isError ? (
        <div className="mt-4 rounded-xl border border-dashed border-ink/20 px-4 py-8 text-center">
          <p className="text-sm text-ink-soft">
            {messageOf(settingsQuery.error, "AI 设置读取失败")}
          </p>
        </div>
      ) : settingsQuery.isLoading ? (
        <div className="mt-4 h-24 animate-pulse rounded-xl bg-paper-deep/60" />
      ) : (
        <div className="mt-4 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-ink-soft">接口协议</span>
              <select
                value={form.provider}
                onChange={(event) =>
                  setForm({ ...form, provider: event.target.value as AiProvider })
                }
                className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
              >
                <option value="openai">OpenAI 兼容（OpenAI、DeepSeek、Ollama 等）</option>
                <option value="anthropic">Anthropic Messages API</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="text-ink-soft">模型</span>
              <input
                value={form.model}
                onChange={(event) => setForm({ ...form, model: event.target.value })}
                placeholder="例如：gpt-4.1-mini / claude-sonnet-5-5"
                className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
              />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-ink-soft">API 地址</span>
              <input
                value={form.baseUrl}
                onChange={(event) => setForm({ ...form, baseUrl: event.target.value })}
                placeholder="https://api.openai.com/v1"
                className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
              />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="text-ink-soft">
                API Key{settings?.hasApiKey && !form.clearApiKey ? "（已保存，留空保持不变）" : ""}
              </span>
              <input
                type="password"
                autoComplete="off"
                value={form.apiKey}
                onChange={(event) =>
                  setForm({ ...form, apiKey: event.target.value, clearApiKey: false })
                }
                placeholder={settings?.hasApiKey ? "••••••••" : "sk-…"}
                className="mt-1 w-full rounded-lg border border-ink/15 bg-paper px-3 py-2 text-ink outline-none transition focus:border-ink/40"
              />
            </label>
          </div>

          {settings?.hasApiKey && (
            <label className="inline-flex items-center gap-2 text-xs text-ink-soft">
              <input
                type="checkbox"
                checked={form.clearApiKey}
                onChange={(event) =>
                  setForm({ ...form, clearApiKey: event.target.checked, apiKey: "" })
                }
                className="h-3.5 w-3.5 accent-seal"
              />
              清除已保存的 API Key
            </label>
          )}

          <fieldset>
            <legend className="text-sm text-ink-soft">资料来源</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {sources.map((source) => (
                <label
                  key={source.id}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-xs transition ${
                    form.sources.includes(source.id)
                      ? "border-seal/40 bg-seal/10 text-seal"
                      : "border-ink/15 text-ink-soft hover:bg-ink/5"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={form.sources.includes(source.id)}
                    onChange={() => toggleSource(source.id)}
                    className="h-3.5 w-3.5 accent-seal"
                  />
                  {source.label}
                </label>
              ))}
              {sources.length === 0 && (
                <span className="text-xs text-ink-soft">没有可用的资料来源。</span>
              )}
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void saveMutation.mutateAsync().catch(() => undefined)}
              disabled={pending}
              className="rounded-full bg-ink px-5 py-2 text-sm text-paper transition hover:opacity-85 disabled:opacity-50"
            >
              {saveMutation.isPending ? "保存中…" : "保存设置"}
            </button>
            <button
              type="button"
              onClick={() => void testMutation.mutateAsync().catch(() => undefined)}
              disabled={pending}
              className="rounded-full border border-ink/20 px-4 py-2 text-sm text-ink transition hover:bg-ink/5 disabled:opacity-50"
            >
              {testMutation.isPending ? "测试中…" : "测试连接"}
            </button>
            {testResult && <span className="text-xs text-emerald-700 dark:text-emerald-400">{testResult}</span>}
            {notice && <span className="text-xs text-ink-soft">{notice}</span>}
            {error && (
              <span role="alert" className="text-xs text-seal">
                {error}
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
