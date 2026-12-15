// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { DEFAULT_BOOK_SORT } from "./bookTable"
import { DEFAULT_GROUP_SORT } from "./bookGroups"
import {
  LIBRARY_SNAPSHOT_KEY,
  defaultLibrarySnapshot,
  parseLibrarySnapshot,
  readLibrarySnapshot,
  saveLibrarySnapshot,
} from "./libraryState"

afterEach(() => {
  window.sessionStorage.clear()
})

describe("library snapshot", () => {
  it("读写完整快照", () => {
    const snapshot = {
      ...defaultLibrarySnapshot("空山", "grid", "infinite"),
      filters: {
        author: "空山",
        tag: "科幻",
        series: "__all__",
        language: "zh",
        rating: 4 as const,
        incomplete: false,
      },
      sort: DEFAULT_BOOK_SORT,
      groupSort: DEFAULT_GROUP_SORT,
      page: 3,
      scrollY: 1234.5,
    }
    saveLibrarySnapshot(snapshot)
    expect(window.sessionStorage.getItem(LIBRARY_SNAPSHOT_KEY)).toBeTruthy()
    expect(readLibrarySnapshot()).toEqual(snapshot)
  })

  it("非法 JSON 与字段回退为 null", () => {
    expect(parseLibrarySnapshot(null)).toBeNull()
    expect(parseLibrarySnapshot("not json")).toBeNull()
    expect(parseLibrarySnapshot(JSON.stringify({ page: 1 }))).toBeNull()
    expect(
      parseLibrarySnapshot(
        JSON.stringify({
          ...defaultLibrarySnapshot("", "grid", "infinite"),
          page: 0,
        }),
      ),
    ).toBeNull()
    expect(
      parseLibrarySnapshot(
        JSON.stringify({
          ...defaultLibrarySnapshot("", "grid", "infinite"),
          scrollY: -4,
        }),
      ),
    ).toBeNull()
  })
})
