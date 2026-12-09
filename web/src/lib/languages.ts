import type { BookLanguage } from "../api/client"

export const LANGUAGE_OPTIONS: { value: BookLanguage; label: string }[] = [
  { value: "", label: "未设置" },
  { value: "zh", label: "中文" },
  { value: "en", label: "英文" },
  { value: "ja", label: "日文" },
]

export function languageLabel(value: BookLanguage | string): string {
  return LANGUAGE_OPTIONS.find((option) => option.value === value)?.label ?? "未设置"
}
