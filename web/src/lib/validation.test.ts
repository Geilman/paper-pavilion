import { describe, expect, it } from "vitest"
import { pageBaseName, validateBookFilename, validatePageName } from "./validation"

describe("validateBookFilename", () => {
  it("接受 zip 与 cbz，扩展名大小写不敏感", () => {
    expect(validateBookFilename("测试漫画.zip")).toBeNull()
    expect(validateBookFilename("book.CBZ")).toBeNull()
  })

  it("拒绝空名、路径和隐藏文件", () => {
    expect(validateBookFilename("   ")).toBe("文件名不能为空")
    expect(validateBookFilename("a/b.zip")).toBe("文件名只能包含文件名")
    expect(validateBookFilename("a\\b.zip")).toBe("文件名只能包含文件名")
    expect(validateBookFilename(".hidden.zip")).toBe("文件名无效")
  })

  it("拒绝不支持的扩展名和缺少扩展名", () => {
    expect(validateBookFilename("book.rar")).toBe("只支持 .zip 或 .cbz")
    expect(validateBookFilename("book")).toBe("只支持 .zip 或 .cbz")
  })

  it("拒绝控制字符", () => {
    expect(validateBookFilename("bad\u0001.zip")).toBe("文件名包含控制字符")
  })
})

describe("pageBaseName", () => {
  it("取目录后的文件名", () => {
    expect(pageBaseName("第1章/01.jpg")).toBe("01.jpg")
    expect(pageBaseName("01.jpg")).toBe("01.jpg")
    expect(pageBaseName("a\\b\\c.png")).toBe("c.png")
  })
})

describe("validatePageName", () => {
  it("接受普通文件名并允许省略扩展名", () => {
    expect(validatePageName("封面")).toBeNull()
    expect(validatePageName("01.png")).toBeNull()
  })

  it("拒绝空名、路径与隐藏文件", () => {
    expect(validatePageName(" ")).toBe("页名不能为空")
    expect(validatePageName("a/b.png")).toBe("页名只能包含文件名")
    expect(validatePageName(".hidden.png")).toBe("页名无效")
  })
})
