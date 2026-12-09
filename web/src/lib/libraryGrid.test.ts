import { describe, expect, it } from "vitest"
import { libraryGridClass } from "./libraryGrid"

describe("libraryGridClass", () => {
  it("按选择的列数生成网格类", () => {
    expect(libraryGridClass(6)).toContain("xl:grid-cols-6")
    expect(libraryGridClass(8)).toContain("xl:grid-cols-8")
    expect(libraryGridClass(10)).toContain("xl:grid-cols-10")
  })

  it("手机保持两列", () => {
    expect(libraryGridClass(6)).toContain("grid-cols-2")
    expect(libraryGridClass(10)).toContain("grid-cols-2")
  })
})
