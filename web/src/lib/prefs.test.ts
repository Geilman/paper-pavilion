// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import {
  ALL_BOOKS_VIEW_KEY,
  LIBRARY_COLS_KEY,
  THUMB_COLS_KEY,
  parseAllBooksView,
  parseLibraryCols,
  parseThumbCols,
  readAllBooksView,
  readLibraryCols,
  readThumbCols,
  saveAllBooksView,
  saveLibraryCols,
  saveThumbCols,
} from "./prefs"

afterEach(() => {
  window.localStorage.clear()
})

describe("parseThumbCols", () => {
  it("接受 6 / 8 / 10", () => {
    expect(parseThumbCols("6")).toBe(6)
    expect(parseThumbCols("8")).toBe(8)
    expect(parseThumbCols("10")).toBe(10)
  })

  it("非法值回退 8", () => {
    expect(parseThumbCols(null)).toBe(8)
    expect(parseThumbCols("")).toBe(8)
    expect(parseThumbCols("7")).toBe(8)
    expect(parseThumbCols("many")).toBe(8)
  })
})

describe("parseLibraryCols", () => {
  it("接受 6 / 8 / 10，其余回退 6", () => {
    expect(parseLibraryCols("6")).toBe(6)
    expect(parseLibraryCols("8")).toBe(8)
    expect(parseLibraryCols("10")).toBe(10)
    expect(parseLibraryCols(null)).toBe(6)
    expect(parseLibraryCols("7")).toBe(6)
  })
})

describe("parseAllBooksView", () => {
  it("只接受 grid / group / list，其余回退 grid", () => {
    expect(parseAllBooksView("list")).toBe("list")
    expect(parseAllBooksView("group")).toBe("group")
    expect(parseAllBooksView("grid")).toBe("grid")
    expect(parseAllBooksView(null)).toBe("grid")
    expect(parseAllBooksView("cards")).toBe("grid")
  })
})

describe("persisted preferences", () => {
  it("缩略图密度读写", () => {
    expect(readThumbCols()).toBe(8)
    saveThumbCols(10)
    expect(window.localStorage.getItem(THUMB_COLS_KEY)).toBe("10")
    expect(readThumbCols()).toBe(10)
  })

  it("全部漫画视图读写", () => {
    expect(readAllBooksView()).toBe("grid")
    saveAllBooksView("list")
    expect(window.localStorage.getItem(ALL_BOOKS_VIEW_KEY)).toBe("list")
    expect(readAllBooksView()).toBe("list")
    saveAllBooksView("group")
    expect(readAllBooksView()).toBe("group")
  })

  it("封面每行数量读写", () => {
    expect(readLibraryCols()).toBe(6)
    saveLibraryCols(10)
    expect(window.localStorage.getItem(LIBRARY_COLS_KEY)).toBe("10")
    expect(readLibraryCols()).toBe(10)
  })

  it("存储里的非法值回退默认", () => {
    window.localStorage.setItem(THUMB_COLS_KEY, "99")
    window.localStorage.setItem(ALL_BOOKS_VIEW_KEY, "table")
    window.localStorage.setItem(LIBRARY_COLS_KEY, "12")
    expect(readThumbCols()).toBe(8)
    expect(readAllBooksView()).toBe("grid")
    expect(readLibraryCols()).toBe(6)
  })
})
