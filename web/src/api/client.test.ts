import { describe, expect, it } from "vitest"
import { coverUrl, pageImageUrl } from "./client"

describe("coverUrl", () => {
  it("默认宽度", () => {
    expect(coverUrl(7)).toBe("/api/books/7/cover?w=480")
  })

  it("带版本时追加 v", () => {
    expect(coverUrl(7, 160, 1730000000)).toBe("/api/books/7/cover?w=160&v=1730000000")
  })
})

describe("pageImageUrl", () => {
  it("无参数时不带查询串", () => {
    expect(pageImageUrl(7, 3)).toBe("/api/books/7/pages/3/image")
  })

  it("只有宽度", () => {
    expect(pageImageUrl(7, 3, 240)).toBe("/api/books/7/pages/3/image?w=240")
  })

  it("宽度与版本都存在", () => {
    expect(pageImageUrl(7, 3, 240, 1730000000)).toBe(
      "/api/books/7/pages/3/image?w=240&v=1730000000",
    )
  })

  it("只有版本时用 ? 拼接", () => {
    expect(pageImageUrl(7, 3, undefined, 1730000000)).toBe(
      "/api/books/7/pages/3/image?v=1730000000",
    )
  })
})
