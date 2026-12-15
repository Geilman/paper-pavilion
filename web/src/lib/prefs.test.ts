// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import {
  ALL_BOOKS_VIEW_KEY,
  GROUP_CARD_COLS_KEY,
  LIBRARY_COLS_KEY,
  LIBRARY_PAGING_KEY,
  THUMB_COLS_KEY,
  parseAllBooksView,
  parseGroupCardCols,
  parseLibraryCols,
  parseLibraryPaging,
  parseThumbCols,
  readAllBooksView,
  readGroupCardCols,
  readLibraryCols,
  readLibraryPaging,
  readThumbCols,
  saveAllBooksView,
  saveGroupCardCols,
  saveLibraryCols,
  saveLibraryPaging,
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

describe("parseGroupCardCols", () => {
  it("只接受 2 / 3，其余回退 3", () => {
    expect(parseGroupCardCols("2")).toBe(2)
    expect(parseGroupCardCols("3")).toBe(3)
    expect(parseGroupCardCols(null)).toBe(3)
    expect(parseGroupCardCols("4")).toBe(3)
  })
})

describe("group card columns persistence", () => {
  it("读写作者卡片列数", () => {
    expect(readGroupCardCols()).toBe(3)
    saveGroupCardCols(2)
    expect(window.localStorage.getItem(GROUP_CARD_COLS_KEY)).toBe("2")
    expect(readGroupCardCols()).toBe(2)
  })
})

describe("library paging preference", () => {
  it("默认无限下滚，只接受 paged / infinite", () => {
    expect(parseLibraryPaging(null)).toBe("infinite")
    expect(parseLibraryPaging("paged")).toBe("paged")
    expect(parseLibraryPaging("infinite")).toBe("infinite")
    expect(parseLibraryPaging("scroll")).toBe("infinite")
  })

  it("读写翻页方式", () => {
    expect(readLibraryPaging()).toBe("infinite")
    saveLibraryPaging("paged")
    expect(window.localStorage.getItem(LIBRARY_PAGING_KEY)).toBe("paged")
    expect(readLibraryPaging()).toBe("paged")
    saveLibraryPaging("infinite")
    expect(readLibraryPaging()).toBe("infinite")
  })
})
