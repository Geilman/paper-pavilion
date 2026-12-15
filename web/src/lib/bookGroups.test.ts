import { describe, expect, it } from "vitest"
import type { Book } from "../api/client"
import {
  DEFAULT_GROUP_SORT,
  buildAuthorGroups,
  matchesAverageRating,
  buildSeriesGroups,
  preferenceFor,
} from "./bookGroups"

function book(overrides: Partial<Book>): Book {
  return {
    id: 1,
    filename: "book.zip",
    title: "标题",
    englishTitle: "",
    titleOverride: "",
    language: "",
    author: "作者",
    authorOverride: "",
    tags: [],
    rating: 0,
    series: "",
    volume: "",
    summary: "",
    uncensored: false,
    note: "",
    pageCount: 10,
    direction: "rtl",
    directionOverride: "",
    doublePageCoverSingle: false,
    size: 1024,
    mtime: 0,
    addedAt: "2026-01-01T00:00:00Z",
    missing: false,
    ...overrides,
  }
}

describe("buildSeriesGroups", () => {
  it("groups by series and puts unclassified books under 未归类", () => {
    const groups = buildSeriesGroups([
      book({ id: 1, series: "机甲战记", rating: 5 }),
      book({ id: 2, series: "机甲战记", rating: 3 }),
      book({ id: 3, series: "" }),
    ])
    expect(groups.map((group) => group.name)).toEqual(["机甲战记", "未归类"])
    expect(groups[0].count).toBe(2)
    expect(groups[0].average).toBe(4)
    expect(groups[1].preference).toBe("unrated")
  })
})

describe("preferenceFor", () => {
  it("按均分划分偏好等级", () => {
    expect(preferenceFor(4.0)).toBe("favorite")
    expect(preferenceFor(3.9)).toBe("good")
    expect(preferenceFor(3.0)).toBe("good")
    expect(preferenceFor(2.9)).toBe("average")
    expect(preferenceFor(null)).toBe("unrated")
  })
})

describe("buildAuthorGroups", () => {
  it("合并同作者并剔除未评分作品后计算均分", () => {
    const groups = buildAuthorGroups([
      book({ id: 1, author: "A", rating: 5 }),
      book({ id: 2, author: "A", rating: 4 }),
      book({ id: 3, author: "A", rating: 0 }),
      book({ id: 4, author: "B", rating: 3 }),
      book({ id: 5, author: "B", rating: 3 }),
      book({ id: 6, author: "C", rating: 0 }),
    ])

    expect(groups.map((group) => group.name)).toEqual(["A", "B", "C"])
    expect(groups[0]).toMatchObject({
      count: 3,
      ratedCount: 2,
      average: 4.5,
      preference: "favorite",
    })
    expect(groups[1]).toMatchObject({ average: 3, preference: "good" })
    expect(groups[2]).toMatchObject({
      average: null,
      ratedCount: 0,
      preference: "unrated",
    })
  })

  it("均分相同按作品数排序，未评定永远沉底", () => {
    const groups = buildAuthorGroups([
      book({ id: 1, author: "少量", rating: 5 }),
      book({ id: 2, author: "多量", rating: 5 }),
      book({ id: 3, author: "多量", rating: 5 }),
      book({ id: 4, author: "未评", rating: 0 }),
      book({ id: 5, author: "未评", rating: 0 }),
      book({ id: 6, author: "未评", rating: 0 }),
    ])

    expect(groups.map((group) => group.name)).toEqual(["多量", "少量", "未评"])
  })

  it("作品数排序时优先作品数", () => {
    const groups = buildAuthorGroups(
      [
        book({ id: 1, author: "高分", rating: 5 }),
        book({ id: 2, author: "高产", rating: 2 }),
        book({ id: 3, author: "高产", rating: 2 }),
        book({ id: 4, author: "高产", rating: 0 }),
      ],
      { key: "count", direction: "desc" },
    )

    expect(groups.map((group) => group.name)).toEqual(["高产", "高分"])
  })

  it("预览最多四张，优先展示高分作品", () => {
    const groups = buildAuthorGroups([
      book({ id: 1, author: "A", rating: 2, addedAt: "2026-01-01T00:00:00Z" }),
      book({ id: 2, author: "A", rating: 5, addedAt: "2026-01-02T00:00:00Z" }),
      book({ id: 3, author: "A", rating: 3, addedAt: "2026-01-03T00:00:00Z" }),
      book({ id: 4, author: "A", rating: 4, addedAt: "2026-01-04T00:00:00Z" }),
      book({ id: 5, author: "A", rating: 1, addedAt: "2026-01-05T00:00:00Z" }),
    ])

    expect(groups[0].previews).toHaveLength(4)
    expect(groups[0].previews.map((item) => item.id)).toEqual([2, 4, 3, 1])
  })

  it("空作者名归入未知作者", () => {
    const groups = buildAuthorGroups([
      book({ id: 1, author: "" }),
      book({ id: 2, author: "  " }),
    ])
    expect(groups[0].name).toBe("未知作者")
    expect(groups[0].count).toBe(2)
  })

  it("默认排序常量为均分降序", () => {
    expect(DEFAULT_GROUP_SORT).toEqual({ key: "average", direction: "desc" })
  })


  it("按作者均分筛选，未评定单独匹配", () => {
    expect(matchesAverageRating(null, "all")).toBe(true)
    expect(matchesAverageRating(null, "unrated")).toBe(true)
    expect(matchesAverageRating(4.5, "unrated")).toBe(false)
    expect(matchesAverageRating(null, 3)).toBe(false)
    expect(matchesAverageRating(3.5, 3)).toBe(true)
    expect(matchesAverageRating(3.5, 4)).toBe(false)
    expect(matchesAverageRating(4, 4)).toBe(true)
    expect(matchesAverageRating(4.9, 5)).toBe(false)
  })
})
