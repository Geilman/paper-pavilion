import { describe, expect, it } from "vitest"
import {
  formatBytes,
  formatSizeMB,
  formatCompactDate,
  formatDate,
  formatDateTime,
  gradientFor,
  hashSeed,
  initialOf,
} from "./utils"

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

describe("formatSizeMB", () => {
  it("统一以 MB 显示", () => {
    expect(formatSizeMB(0)).toBe("0 MB")
    expect(formatSizeMB(512 * 1024)).toBe("0.5 MB")
    expect(formatSizeMB(6.8 * 1024 * 1024)).toBe("6.8 MB")
    expect(formatSizeMB(150 * 1024 * 1024)).toBe("150 MB")
  })
})

describe("formatBytes", () => {
  it("按单位格式化", () => {
    expect(formatBytes(0)).toBe("0 B")
    expect(formatBytes(1024)).toBe("1.0 KB")
    expect(formatBytes(6.8 * 1024 * 1024)).toBe("6.8 MB")
    expect(formatBytes(2 * 1024 ** 3)).toBe("2.0 GB")
  })
})

describe("formatDate", () => {
  it("支持 Unix 秒与 ISO 字符串", () => {
    expect(formatDate(0)).toBe("1970/01/01")
    expect(formatDate("2026-12-08T15:00:00+08:00")).toBe("2026/12/08")
  })

  it("缺值回退横线", () => {
    expect(formatDate(undefined)).toBe("—")
    expect(formatDate("")).toBe("—")
  })
})

describe("formatCompactDate", () => {
  it("输出两位年份与不补零月日", () => {
    const local = new Date(2026, 11, 9, 12)
    expect(formatCompactDate(local.toISOString())).toBe("26-12-9")
  })

  it("缺值与非法值回退横线", () => {
    expect(formatCompactDate(undefined)).toBe("—")
    expect(formatCompactDate("not-a-date")).toBe("—")
  })
})

describe("formatDateTime", () => {
  it("包含日期与时间", () => {
    expect(formatDateTime(0)).toContain("1970")
    expect(formatDateTime("2026-12-08T15:04:00+08:00")).toMatch(/2026.*12.*08/)
  })

  it("缺值与非法值回退横线", () => {
    expect(formatDateTime(undefined)).toBe("—")
    expect(formatDateTime("不是日期")).toBe("—")
  })
})
