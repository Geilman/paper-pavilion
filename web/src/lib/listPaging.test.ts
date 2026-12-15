import { describe, expect, it } from "vitest"
import { chunkSlice } from "./listPaging"

describe("chunkSlice", () => {
  it("accumulates loaded chunks in infinite mode", () => {
    expect(chunkSlice(120, 48, 1, "infinite")).toEqual({
      pageCount: 3,
      safePage: 1,
      start: 0,
      end: 48,
      hasMore: true,
    })
    expect(chunkSlice(120, 48, 2, "infinite")).toEqual({
      pageCount: 3,
      safePage: 2,
      start: 0,
      end: 96,
      hasMore: true,
    })
    expect(chunkSlice(120, 48, 3, "infinite")).toEqual({
      pageCount: 3,
      safePage: 3,
      start: 0,
      end: 120,
      hasMore: false,
    })
  })

  it("returns only one page slice in paged mode", () => {
    expect(chunkSlice(120, 48, 2, "paged")).toEqual({
      pageCount: 3,
      safePage: 2,
      start: 48,
      end: 96,
      hasMore: true,
    })
  })

  it("clamps page numbers and handles empty lists", () => {
    expect(chunkSlice(120, 48, 99, "paged").safePage).toBe(3)
    expect(chunkSlice(0, 24, 3, "infinite")).toEqual({
      pageCount: 1,
      safePage: 1,
      start: 0,
      end: 0,
      hasMore: false,
    })
  })
})
