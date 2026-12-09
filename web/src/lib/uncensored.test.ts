import { describe, expect, it } from "vitest"
import { hasUncensoredMark } from "./uncensored"

describe("hasUncensoredMark", () => {
  it("detects simplified and traditional markers", () => {
    expect(hasUncensoredMark("闪耀娘 无修正 Vol.4")).toBe(true)
    expect(hasUncensoredMark("閃耀娘 無修正")).toBe(true)
  })

  it("ignores unrelated titles", () => {
    expect(hasUncensoredMark("闪耀娘 Vol.4")).toBe(false)
    expect(hasUncensoredMark("")).toBe(false)
  })
})
