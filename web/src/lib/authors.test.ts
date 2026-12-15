import { describe, expect, it } from "vitest"
import { authorPath, encodeAuthorName, formatAuthorName } from "./authors"

describe("formatAuthorName", () => {
  it("capitalizes the first letter of each English word", () => {
    expect(formatAuthorName("rocket monkey")).toBe("Rocket Monkey")
    expect(formatAuthorName("o'neill-smith")).toBe("O'Neill-Smith")
  })

  it("leaves non-Latin and existing capitals alone", () => {
    expect(formatAuthorName("真珠貝 (Takeda Hiromitsu)")).toBe("真珠貝 (Takeda Hiromitsu)")
    expect(formatAuthorName("ROCKET monkey")).toBe("ROCKET Monkey")
  })
})

describe("authorPath", () => {
  it("encodes Chinese and spaces", () => {
    expect(authorPath("六角 康")).toBe("/authors/%E5%85%AD%E8%A7%92%20%E5%BA%B7")
  })

  it("encodes parentheses and other reserved characters", () => {
    expect(encodeAuthorName("真珠貝 (Takeda Hiromitsu)")).toBe(
      "%E7%9C%9F%E7%8F%A0%E8%B2%9D%20%28Takeda%20Hiromitsu%29",
    )
  })

  it("falls back to the unknown author label", () => {
    expect(authorPath("")).toBe("/authors/%E6%9C%AA%E7%9F%A5%E4%BD%9C%E8%80%85")
  })
})
