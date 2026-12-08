import { describe, expect, it } from "vitest"
import { authorPath } from "./authors"

describe("authorPath", () => {
  it("encodes Chinese and spaces", () => {
    expect(authorPath("六角 康")).toBe("/authors/%E5%85%AD%E8%A7%92%20%E5%BA%B7")
  })

  it("falls back to the unknown author label", () => {
    expect(authorPath("")).toBe("/authors/%E6%9C%AA%E7%9F%A5%E4%BD%9C%E8%80%85")
  })
})
