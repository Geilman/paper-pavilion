import { describe, expect, it } from "vitest"
import {
  clampPage,
  nextPage,
  pageFromName,
  pageLabel,
  prevPage,
  spreadPages,
} from "./reader"

describe("spreadPages", () => {
  it("单页模式只返回当前页", () => {
    expect(spreadPages(3, 10, false, true)).toEqual([3])
  })

  it("双页封面单页：封面单独，随后两页一组", () => {
    expect(spreadPages(0, 7, true, true)).toEqual([0])
    expect(spreadPages(1, 7, true, true)).toEqual([1, 2])
    expect(spreadPages(2, 7, true, true)).toEqual([1, 2])
    expect(spreadPages(4, 7, true, true)).toEqual([3, 4])
  })

  it("双页封面不单页：从第一页开始两两一组", () => {
    expect(spreadPages(0, 6, true, false)).toEqual([0, 1])
    expect(spreadPages(1, 6, true, false)).toEqual([0, 1])
    expect(spreadPages(2, 6, true, false)).toEqual([2, 3])
  })

  it("最后一页落单", () => {
    expect(spreadPages(4, 5, true, true)).toEqual([3, 4])
    expect(spreadPages(5, 6, true, true)).toEqual([5])
  })
})

describe("navigation", () => {
  it("封面单页后跳到 2–3", () => {
    expect(nextPage(0, 7, true, true)).toBe(1)
    expect(nextPage(1, 7, true, true)).toBe(3)
  })

  it("回退跨过整组", () => {
    expect(prevPage(3, 7, true, true)).toBe(1)
    expect(prevPage(1, 7, true, true)).toBe(0)
  })

  it("单页模式逐页移动并夹在边界", () => {
    expect(nextPage(0, 3, false, true)).toBe(1)
    expect(prevPage(0, 3, false, true)).toBe(0)
    expect(nextPage(2, 3, false, true)).toBe(2)
  })
})

describe("page helpers", () => {
  it("clampPage 限制范围", () => {
    expect(clampPage(-3, 5)).toBe(0)
    expect(clampPage(99, 5)).toBe(4)
    expect(clampPage(Number.NaN, 5)).toBe(0)
    expect(clampPage(2, 0)).toBe(0)
  })

  it("pageFromName 按页名恢复", () => {
    const pages = [
      { index: 0, name: "001.jpg" },
      { index: 1, name: "002.jpg" },
    ]
    expect(pageFromName(pages, "002.jpg")).toBe(1)
    expect(pageFromName(pages, "missing.jpg")).toBeNull()
    expect(pageFromName(pages, undefined)).toBeNull()
  })

  it("pageLabel 显示单页或跨页", () => {
    expect(pageLabel(0, 8, true, true)).toBe("1")
    expect(pageLabel(0, 8, false, true)).toBe("1")
    expect(pageLabel(1, 8, true, true)).toBe("2–3")
    expect(pageLabel(2, 8, true, true)).toBe("2–3")
  })
})
