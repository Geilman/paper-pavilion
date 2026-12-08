const CONTROL_CHARS = /[\u0000-\u001f\u007f]/

/** 返回中文错误信息；合法文件名返回 null。 */
export function validateBookFilename(raw: string): string | null {
  const name = raw.trim()
  if (!name) return "文件名不能为空"
  if (name.startsWith(".")) return "文件名无效"
  if (name.includes("/") || name.includes("\\")) return "文件名只能包含文件名"
  if (CONTROL_CHARS.test(name)) return "文件名包含控制字符"
  const dotted = name.lastIndexOf(".")
  const ext = dotted >= 0 ? name.slice(dotted).toLowerCase() : ""
  if (ext !== ".zip" && ext !== ".cbz") return "只支持 .zip 或 .cbz"
  return null
}

/** 压缩包内的页名可能带目录，编辑框只展示文件名部分。 */
export function pageBaseName(name: string): string {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"))
  return slash >= 0 ? name.slice(slash + 1) : name
}

export function validatePageName(raw: string): string | null {
  const name = raw.trim()
  if (!name) return "页名不能为空"
  if (name.startsWith(".")) return "页名无效"
  if (name.includes("/") || name.includes("\\")) return "页名只能包含文件名"
  if (CONTROL_CHARS.test(name)) return "页名包含控制字符"
  return null
}
