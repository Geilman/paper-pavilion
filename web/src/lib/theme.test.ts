// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest"
import { applyTheme, readTheme, THEME_KEY } from "./theme"

afterEach(() => {
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
  document.documentElement.style.colorScheme = ""
})

describe("theme", () => {
  it("读取 html 上的当前主题", () => {
    document.documentElement.dataset.theme = "dark"
    expect(readTheme()).toBe("dark")
    document.documentElement.dataset.theme = "light"
    expect(readTheme()).toBe("light")
  })

  it("切换主题并持久化", () => {
    applyTheme("dark")
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(document.documentElement.style.colorScheme).toBe("dark")
    expect(window.localStorage.getItem(THEME_KEY)).toBe("dark")

    applyTheme("light")
    expect(document.documentElement.dataset.theme).toBe("light")
    expect(window.localStorage.getItem(THEME_KEY)).toBe("light")
  })

  it("不持久化时仍立即生效", () => {
    applyTheme("dark", false)
    expect(document.documentElement.dataset.theme).toBe("dark")
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull()
  })
})
