export const THUMB_COLS_KEY = "paper-pavilion:thumb-cols"
export const ALL_BOOKS_VIEW_KEY = "paper-pavilion:all-books-view"
export const LIBRARY_COLS_KEY = "paper-pavilion:library-cols"
export const GROUP_KIND_KEY = "paper-pavilion:group-kind"
export const GROUP_CARD_COLS_KEY = "paper-pavilion:group-card-cols"
export const LIBRARY_PAGING_KEY = "paper-pavilion:library-paging"

export type ThumbCols = 6 | 8 | 10
export const THUMB_COL_OPTIONS: readonly ThumbCols[] = [6, 8, 10]
export const DEFAULT_THUMB_COLS: ThumbCols = 8
export const DEFAULT_LIBRARY_COLS: ThumbCols = 6

export type GroupCardCols = 2 | 3
export const GROUP_CARD_COL_OPTIONS: readonly GroupCardCols[] = [2, 3]
export const DEFAULT_GROUP_CARD_COLS: GroupCardCols = 3

export type AllBooksView = "grid" | "group" | "list"
export type LibraryPaging = "infinite" | "paged"
export type GroupKind = "author" | "series"

export function parseGroupKind(raw: string | null | undefined): GroupKind {
  return raw === "series" ? "series" : "author"
}
export const DEFAULT_ALL_BOOKS_VIEW: AllBooksView = "grid"
export const DEFAULT_LIBRARY_PAGING: LibraryPaging = "infinite"

export function parseThumbCols(raw: string | null | undefined): ThumbCols {
  const value = Number(raw)
  return value === 6 || value === 8 || value === 10 ? value : DEFAULT_THUMB_COLS
}

export function parseLibraryCols(raw: string | null | undefined): ThumbCols {
  const value = Number(raw)
  return value === 6 || value === 8 || value === 10 ? value : DEFAULT_LIBRARY_COLS
}

export function parseGroupCardCols(raw: string | null | undefined): GroupCardCols {
  const value = Number(raw)
  return value === 2 || value === 3 ? value : DEFAULT_GROUP_CARD_COLS
}

export function parseAllBooksView(raw: string | null | undefined): AllBooksView {
  return raw === "list" || raw === "group" ? raw : DEFAULT_ALL_BOOKS_VIEW
}

export function parseLibraryPaging(raw: string | null | undefined): LibraryPaging {
  return raw === "paged" ? "paged" : DEFAULT_LIBRARY_PAGING
}

export function readThumbCols(): ThumbCols {
  try {
    return parseThumbCols(window.localStorage.getItem(THUMB_COLS_KEY))
  } catch {
    // Private mode may reject reads; fall back to the default density.
    return DEFAULT_THUMB_COLS
  }
}

export function saveThumbCols(cols: ThumbCols) {
  try {
    window.localStorage.setItem(THUMB_COLS_KEY, String(cols))
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readLibraryCols(): ThumbCols {
  try {
    return parseLibraryCols(window.localStorage.getItem(LIBRARY_COLS_KEY))
  } catch {
    return DEFAULT_LIBRARY_COLS
  }
}

export function saveLibraryCols(cols: ThumbCols) {
  try {
    window.localStorage.setItem(LIBRARY_COLS_KEY, String(cols))
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readGroupCardCols(): GroupCardCols {
  try {
    return parseGroupCardCols(window.localStorage.getItem(GROUP_CARD_COLS_KEY))
  } catch {
    return DEFAULT_GROUP_CARD_COLS
  }
}

export function saveGroupCardCols(cols: GroupCardCols) {
  try {
    window.localStorage.setItem(GROUP_CARD_COLS_KEY, String(cols))
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readAllBooksView(): AllBooksView {
  try {
    return parseAllBooksView(window.localStorage.getItem(ALL_BOOKS_VIEW_KEY))
  } catch {
    return DEFAULT_ALL_BOOKS_VIEW
  }
}

export function saveAllBooksView(view: AllBooksView) {
  try {
    window.localStorage.setItem(ALL_BOOKS_VIEW_KEY, view)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readGroupKind(): GroupKind {
  try {
    return parseGroupKind(window.localStorage.getItem(GROUP_KIND_KEY))
  } catch {
    return "author"
  }
}

export function saveGroupKind(kind: GroupKind) {
  try {
    window.localStorage.setItem(GROUP_KIND_KEY, kind)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readLibraryPaging(): LibraryPaging {
  try {
    return parseLibraryPaging(window.localStorage.getItem(LIBRARY_PAGING_KEY))
  } catch {
    return DEFAULT_LIBRARY_PAGING
  }
}

export function saveLibraryPaging(paging: LibraryPaging) {
  try {
    window.localStorage.setItem(LIBRARY_PAGING_KEY, paging)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export const READER_LAYOUT_KEY = "paper-pavilion:reader-layout"
export const READER_FIT_KEY = "paper-pavilion:reader-fit"
export const READER_SCROLL_FIT_KEY = "paper-pavilion:scroll-fit"

export type ReaderLayout = "auto" | "single" | "double" | "scroll"
export type ReaderFit = "page" | "width" | "height" | "original"
export type ReaderScrollFit = "width" | "height" | "page"

export const DEFAULT_READER_LAYOUT: ReaderLayout = "auto"
export const DEFAULT_READER_FIT: ReaderFit = "page"
export const DEFAULT_READER_SCROLL_FIT: ReaderScrollFit = "width"

export function parseReaderLayout(raw: string | null | undefined): ReaderLayout {
  return raw === "single" || raw === "double" || raw === "scroll" || raw === "auto"
    ? raw
    : DEFAULT_READER_LAYOUT
}

export function parseReaderFit(raw: string | null | undefined): ReaderFit {
  return raw === "page" || raw === "width" || raw === "height" || raw === "original"
    ? raw
    : DEFAULT_READER_FIT
}

export function parseReaderScrollFit(raw: string | null | undefined): ReaderScrollFit {
  return raw === "width" || raw === "height" || raw === "page"
    ? raw
    : DEFAULT_READER_SCROLL_FIT
}

export function readReaderLayout(): ReaderLayout {
  try {
    return parseReaderLayout(window.localStorage.getItem(READER_LAYOUT_KEY))
  } catch {
    return DEFAULT_READER_LAYOUT
  }
}

export function saveReaderLayout(layout: ReaderLayout) {
  try {
    window.localStorage.setItem(READER_LAYOUT_KEY, layout)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readReaderFit(): ReaderFit {
  try {
    return parseReaderFit(window.localStorage.getItem(READER_FIT_KEY))
  } catch {
    return DEFAULT_READER_FIT
  }
}

export function saveReaderFit(fit: ReaderFit) {
  try {
    window.localStorage.setItem(READER_FIT_KEY, fit)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}

export function readReaderScrollFit(): ReaderScrollFit {
  try {
    return parseReaderScrollFit(window.localStorage.getItem(READER_SCROLL_FIT_KEY))
  } catch {
    return DEFAULT_READER_SCROLL_FIT
  }
}

export function saveReaderScrollFit(fit: ReaderScrollFit) {
  try {
    window.localStorage.setItem(READER_SCROLL_FIT_KEY, fit)
  } catch {
    // Persisting is best-effort; the current selection still applies.
  }
}
