export type ReadingDirection = "rtl" | "ltr"

export type Book = {
  id: number
  filename: string
  title: string
  author: string
  tags: string[]
  rating: number
  pageCount: number
  direction: ReadingDirection
  missing: boolean
}

export type AuthorCount = {
  name: string
  count: number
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

const BASE = "/api"

const ERROR_MESSAGES: Record<string, string> = {
  scan_in_progress: "扫描已在进行中，请稍候",
  not_found: "未找到资源",
  bad_request: "请求参数有误",
  network_error: "无法连接到服务器",
}

function humanize(code: string, fallback: string): string {
  return ERROR_MESSAGES[code] ?? fallback
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(`${BASE}${path}`, {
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
    throw new ApiError(res.status, code, humanize(code, message))
  }

  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export async function fetchBooks(): Promise<Book[]> {
  const data = await request<{ books: Book[] }>("/books")
  return data.books ?? []
}

export async function fetchBook(id: number): Promise<Book> {
  return request<Book>(`/books/${id}`)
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
