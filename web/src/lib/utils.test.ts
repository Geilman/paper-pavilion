import { describe, expect, it } from "vitest"
import { gradientFor, hashSeed, initialOf } from "./utils"

describe("initialOf", () => {
  it("取首个字符", () => {
    expect(initialOf("测试漫画")).toBe("测")
  })

  it("空标题回退为「书」", () => {
    expect(initialOf("   ")).toBe("书")
  })

  it("英文转大写", () => {
    expect(initialOf("saga")).toBe("S")
  })
})

describe("gradientFor", () => {
  it("同一标题稳定返回同一渐变", () => {
    expect(gradientFor("同一本书")).toEqual(gradientFor("同一本书"))
  })

  it("返回合法的十六进制色值", () => {
    const { from, to } = gradientFor("book")
    expect(from).toMatch(/^#[0-9a-f]{6}$/i)
    expect(to).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe("hashSeed", () => {
  it("返回非负整数", () => {
    expect(Number.isInteger(hashSeed("纸间阁"))).toBe(true)
    expect(hashSeed("纸间阁")).toBeGreaterThanOrEqual(0)
  })
})
