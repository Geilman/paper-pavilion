import { afterEach, describe, expect, it } from "vitest"
import { apiBase, appBasePath } from "./base"

function setBase(href: string) {
  document.head.querySelector("base")?.remove()
  const base = document.createElement("base")
  base.href = href
  document.head.append(base)
}

describe("base path", () => {
  afterEach(() => {
    document.head.querySelector("base")?.remove()
  })

  it("根路径使用 /api", () => {
    setBase("/")
    expect(appBasePath()).toBe("/")
    expect(apiBase()).toBe("/api")
  })

  it("子路径前缀同时作用于路由和 API", () => {
    setBase("/comics/")
    expect(appBasePath()).toBe("/comics")
    expect(apiBase()).toBe("/comics/api")
  })

  it("子路径带层级", () => {
    setBase("/apps/comics/")
    expect(appBasePath()).toBe("/apps/comics")
    expect(apiBase()).toBe("/apps/comics/api")
  })
})
