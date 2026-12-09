import { apiBase } from "../lib/base"

export type ReadingDirection = "rtl" | "ltr"

export type BookLanguage = "" | "zh" | "en" | "ja"

export type Book = {
  id: number
  filename: string
  title: string
  englishTitle: string
  titleOverride: string
  language: BookLanguage
  author: string
  authorOverride: string
  tags: string[]
  rating: number
  series: string
  volume: string
  summary: string
  note: string
  pageCount: number
  direction: ReadingDirection
  directionOverride: ReadingDirection | ""
  doublePageCoverSingle: boolean
  size: number
  mtime: number
  addedAt: string
  missing: boolean
}

export type Page = {
  index: number
  name: string
  size: number
}

export type Progress = {
  page: number
  pageName: string
  finished: boolean
  updatedAt: string
}

export type Bookmark = {
  id: number
  page: number
  pageName: string
  note: string
  createdAt: string
}

export type ContinueItem = {
  book: Book
  progress: Progress
}

export type HistoryItem = {
  id: number
  book: Book
  page: number
  openedAt: string
}

export type AuthorCount = {
  name: string
  count: number
}

export type TrashItem = {
  book: Book
  trashedName: string
  deletedAt: string
}

export type PagesWriteResult = {
  book: Book
  pages: Page[]
}

export type ScanState = "idle" | "running" | "done" | "error"

export type ScanStatus = {
  state: ScanState
  total: number
  done: number
  error?: string
  startedAt?: number
  finishedAt?: number
}

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
  }
}

export type AuthStatus = {
  initialized: boolean
  authenticated: boolean
  disabled: boolean
  passwordManagedByEnv: boolean
}

// Fired when a request is rejected as unauthenticated so the app can show the
// login screen without every caller handling 401.
export const AUTH_CHANGED_EVENT = "paper-pavilion:auth-changed"

const ERROR_MESSAGES: Record<string, string> = {
  scan_in_progress: "扫描已在进行中，请稍候",
  not_found: "未找到资源",
  bad_request: "请求参数有误",
  network_error: "无法连接到服务器",
  unauthorized: "登录已失效，请重新登录",
  invalid_credentials: "密码错误",
  rate_limited: "尝试次数过多，请稍后再试",
  weak_password: "密码至少需要 8 个字符",
  password_too_long: "密码过长",
  password_managed: "密码由环境变量管理，请在部署配置中修改",
  not_initialized: "尚未设置密码",
  already_initialized: "已完成初始化",
  bad_origin: "请求来源不合法",
  author_not_found: "作者不存在",
  ai_disabled: "AI 功能未启用",
  ai_failed: "AI 接口请求失败",
  ai_invalid_response: "AI 返回了无法解析的结果",
}

function humanize(code: string, fallback: string): string {
  return ERROR_MESSAGES[code] ?? fallback
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${apiBase()}${path}`, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new ApiError(0, "network_error", ERROR_MESSAGES.network_error)
  }

  if (!res.ok) {
    let code = `http_${res.status}`
    let message = res.statusText || `请求失败（${res.status}）`
    try {
      const body: unknown = await res.json()
      if (body && typeof body === "object") {
        const data = body as Record<string, unknown>
        if (typeof data.error === "string" && data.error) code = data.error
        if (typeof data.message === "string" && data.message) message = data.message
      }
    } catch {
      // 非 JSON 错误体，保留状态码信息
    }
    if (res.status === 401 && !path.startsWith("/auth/")) {
      window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
    }
    throw new ApiError(res.status, code, humanize(code, message))
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export async function fetchBooks(): Promise<Book[]> {
  const data = await request<{ books: Book[] }>("/books")
  return data.books ?? []
}

export type BookPageQuery = {
  page: number
  pageSize: number
  query?: string
  author?: string
  tag?: string
  series?: string
  language?: string
  incomplete?: boolean
  rating?: string
  sortKey?: string
  sortDirection?: "asc" | "desc"
}

export type BookPage = {
  books: Book[]
  total: number
  filtered: number
  page: number
  pageSize: number
  authors: AuthorCount[]
  tags: AuthorCount[]
  series: AuthorCount[]
  languages: AuthorCount[]
}

export async function fetchBookPage(params: BookPageQuery): Promise<BookPage> {
  const search = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    sort: `${params.sortKey ?? "addedAt"}:${params.sortDirection ?? "desc"}`,
  })
  if (params.query?.trim()) search.set("q", params.query.trim())
  if (params.author) search.set("author", params.author)
  if (params.tag) search.set("tag", params.tag)
  if (params.series) search.set("series", params.series)
  if (params.language && params.language !== "all") search.set("language", params.language)
  if (params.incomplete) search.set("incomplete", "1")
  if (params.rating) search.set("rating", params.rating)
  const data = await request<BookPage>(`/books?${search.toString()}`)
  return {
    ...data,
    books: data.books ?? [],
    authors: data.authors ?? [],
    tags: data.tags ?? [],
    series: data.series ?? [],
    languages: data.languages ?? [],
  }
}

export async function fetchLibraryStats(): Promise<number> {
  const data = await request<{ total: number }>("/stats")
  return data.total ?? 0
}

export async function fetchBook(id: number): Promise<Book> {
  return request<Book>(`/books/${id}`)
}

export type BookMetadataPatch = {
  title?: string
  englishTitle?: string
  author?: string
  tags?: string[]
  rating?: number
  series?: string
  volume?: string
  summary?: string
  language?: BookLanguage
  direction?: ReadingDirection | ""
  note?: string
}

export async function updateBookMetadata(id: number, patch: BookMetadataPatch): Promise<Book> {
  return request<Book>(`/books/${id}/metadata`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
}

export async function uploadBookCover(id: number, image: Blob): Promise<PagesWriteResult> {
  const form = new FormData()
  form.append("image", image, "cover.jpg")
  return request<PagesWriteResult>(`/books/${id}/cover`, {
    method: "POST",
    body: form,
  })
}

export type AuthorProfile = {
  name: string
  englishName: string
  japaneseName: string
  aliases: string[]
  count: number
  books: Book[]
}

export async function fetchAuthor(name: string): Promise<AuthorProfile> {
  return request<AuthorProfile>(`/authors/${encodeURIComponent(name)}`)
}

export type BatchBookPatch = {
  ids: number[]
  set?: {
    author?: string
    series?: string
    volume?: string
    rating?: number
  }
  tagsAdd?: string[]
  tagsRemove?: string[]
}

export type BatchBookResult = {
  updated: number
  skipped: number
}

export async function batchUpdateBooks(patch: BatchBookPatch): Promise<BatchBookResult> {
  return request<BatchBookResult>("/books/batch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(patch),
  })
}

export async function fetchTags(): Promise<AuthorCount[]> {
  const data = await request<{ tags: AuthorCount[] }>("/tags")
  return data.tags ?? []
}

export async function renameTag(from: string, to: string): Promise<{ updated: number }> {
  return request<{ updated: number }>("/tags/rename", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from, to }),
  })
}

export async function deleteTag(name: string): Promise<{ updated: number }> {
  return request<{ updated: number }>("/tags/delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  })
}

export type AiSourceOption = {
  id: string
  label: string
}

export type AiSettings = {
  enabled: boolean
  baseUrl: string
  model: string
  hasApiKey: boolean
  sources: string[]
  sourceOptions: AiSourceOption[]
}

export type AiSettingsInput = {
  enabled: boolean
  baseUrl: string
  model: string
  apiKey?: string
  clearApiKey?: boolean
  sources: string[]
}

export type AiTestResult = {
  ok: boolean
  message: string
  latencyMs: number
}

export type AiCandidate = {
  source: string
  title: string
  englishTitle?: string
  author?: string
  summary?: string
  url: string
}

export type AiSuggestion = {
  title: string
  englishTitle: string
  author: string
  series: string
  volume: string
  summary: string
  tags: string[]
  sourceUrls: string[]
  confidence: number
}

export type AiSuggestResult = {
  suggestion: AiSuggestion
  candidates: AiCandidate[]
  warnings: string[]
}

export async function fetchAiSettings(): Promise<AiSettings> {
  return request<AiSettings>("/ai/settings")
}

export async function saveAiSettings(input: AiSettingsInput): Promise<AiSettings> {
  return request<AiSettings>("/ai/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
}

export async function testAiSettings(input: AiSettingsInput): Promise<AiTestResult> {
  return request<AiTestResult>("/ai/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
}

export async function suggestBookMetadata(bookId: number): Promise<AiSuggestResult> {
  return request<AiSuggestResult>(`/books/${bookId}/ai/suggest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  })
}

export async function fetchAuthors(): Promise<AuthorCount[]> {
  const data = await request<{ authors: AuthorCount[] }>("/authors")
  return data.authors ?? []
}

export async function triggerScan(): Promise<void> {
  await request<{ state: string }>("/scan", { method: "POST" })
}

export async function fetchScanStatus(): Promise<ScanStatus> {
  return request<ScanStatus>("/scan/status")
}

export function coverUrl(bookId: number, width = 480, version?: number): string {
  const base = `${apiBase()}/books/${bookId}/cover?w=${width}`
  return version !== undefined ? `${base}&v=${version}` : base
}

export function pageImageUrl(
  bookId: number,
  index: number,
  width?: number,
  version?: number,
): string {
  const query: string[] = []
  if (width) query.push(`w=${width}`)
  if (version !== undefined) query.push(`v=${version}`)
  const suffix = query.length > 0 ? `?${query.join("&")}` : ""
  return `${apiBase()}/books/${bookId}/pages/${index}/image${suffix}`
}

export function downloadUrl(bookId: number): string {
  return `${apiBase()}/books/${bookId}/download`
}

export async function fetchPages(bookId: number): Promise<Page[]> {
  const data = await request<{ pages: Page[]; count: number }>(`/books/${bookId}/pages`)
  return data.pages ?? []
}

export async function fetchProgress(bookId: number): Promise<Progress | null> {
  try {
    return await request<Progress>(`/books/${bookId}/progress`)
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null
    throw error
  }
}

export async function saveProgress(bookId: number, page: number, pageName: string): Promise<Progress> {
  return request<Progress>(`/books/${bookId}/progress`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page, pageName }),
  })
}

export async function addHistory(bookId: number, page: number): Promise<void> {
  await request<void>(`/books/${bookId}/history`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page }),
  })
}

export async function fetchContinue(limit = 12): Promise<ContinueItem[]> {
  const data = await request<{ items: ContinueItem[] }>(`/continue?limit=${limit}`)
  return data.items ?? []
}

export async function fetchHistory(limit = 20): Promise<HistoryItem[]> {
  const data = await request<{ items: HistoryItem[] }>(`/history?limit=${limit}`)
  return data.items ?? []
}

export async function fetchBookmarks(bookId: number): Promise<Bookmark[]> {
  const data = await request<{ bookmarks: Bookmark[] }>(`/books/${bookId}/bookmarks`)
  return data.bookmarks ?? []
}

export async function addBookmark(
  bookId: number,
  page: number,
  pageName = "",
  note = "",
): Promise<Bookmark> {
  return request<Bookmark>(`/books/${bookId}/bookmarks`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ page, pageName, note }),
  })
}

export async function deleteBookmark(bookId: number, bookmarkId: number): Promise<void> {
  await request<void>(`/books/${bookId}/bookmarks/${bookmarkId}`, { method: "DELETE" })
}

export async function setDirection(bookId: number, direction: ReadingDirection): Promise<Book> {
  return request<Book>(`/books/${bookId}/direction`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ direction }),
  })
}

export async function renamePage(
  bookId: number,
  index: number,
  name: string,
): Promise<PagesWriteResult> {
  return request<PagesWriteResult>(`/books/${bookId}/pages/${index}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  })
}

export async function deletePage(bookId: number, index: number): Promise<PagesWriteResult> {
  return request<PagesWriteResult>(`/books/${bookId}/pages/${index}`, { method: "DELETE" })
}

export async function renameBook(bookId: number, filename: string): Promise<Book> {
  return request<Book>(`/books/${bookId}/rename`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ filename }),
  })
}

export async function trashBook(bookId: number): Promise<void> {
  await request<void>(`/books/${bookId}`, { method: "DELETE" })
}

export async function fetchTrash(): Promise<TrashItem[]> {
  const data = await request<{ items: TrashItem[] }>("/trash")
  return data.items ?? []
}

export async function restoreTrash(bookId: number): Promise<Book> {
  return request<Book>(`/trash/${bookId}/restore`, { method: "POST" })
}

export async function deleteTrash(bookId: number): Promise<void> {
  await request<void>(`/trash/${bookId}`, { method: "DELETE" })
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  return request<AuthStatus>("/auth/status")
}

export async function login(password: string): Promise<AuthStatus> {
  return request<AuthStatus>("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  })
}

export async function setupPassword(password: string): Promise<AuthStatus> {
  return request<AuthStatus>("/auth/setup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  })
}

export async function logout(): Promise<void> {
  await request<void>("/auth/logout", { method: "POST" })
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await request<void>("/auth/password", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ currentPassword, newPassword }),
  })
}
