import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useLocation, useOutletContext, useSearchParams } from "react-router-dom"
import { ApiError, fetchBookPage, fetchBooks, trashBook, type Book } from "../api/client"
import AuthorGroups from "../components/AuthorGroups"
import BatchEditDialog from "../components/BatchEditDialog"
import BookCard, { RatingStars } from "../components/BookCard"
import BookContextMenu from "../components/BookContextMenu"
import BookMetadataDialog from "../components/BookMetadataDialog"
import { Dialog } from "../components/Dialog"
import { authorPath, formatAuthorName } from "../lib/authors"
import {
  DEFAULT_GROUP_SORT,
  buildAuthorGroups,
  matchesAverageRating,
  type GroupSort,
  type GroupSortKey,
} from "../lib/bookGroups"
import type { BooksOutletContext } from "../lib/layout"
import { libraryGridClass } from "../lib/libraryGrid"
import {
  DEFAULT_GROUP_CARD_COLS,
  DEFAULT_LIBRARY_COLS,
  parseGroupCardCols,
  parseLibraryCols,
  readGroupCardCols,
  readLibraryCols,
  readLibraryPaging,
  saveGroupCardCols,
  saveLibraryCols,
  type GroupCardCols,
  type LibraryPaging,
  type ThumbCols,
} from "../lib/prefs"
import {
  readLibrarySnapshot,
  saveLibrarySnapshot,
  type LibrarySnapshot,
} from "../lib/libraryState"
import {
  ALL_FILTER,
  EMPTY_BOOK_FILTERS,
  DEFAULT_BOOK_SORT,
  hasActiveFilters,
  matchesBookQuery,
  nextSort,
  type BookFilters,
  type BookOption,
  type BookSort,
  type SortKey,
  type RatingFilter,
} from "../lib/bookTable"
import { languageLabel } from "../lib/languages"
import { formatBytes, formatDate } from "../lib/utils"

const GRID_PAGE_SIZE = 24
const LIST_PAGE_SIZE = 50
const GRID_SKELETON_COUNT = 12
const LIST_SKELETON_COUNT = 8

const RATING_FILTERS: { value: RatingFilter; label: string }[] = [
  { value: "all", label: "全部评分" },
  { value: "unrated", label: "未评分" },
  { value: 5, label: "5 星" },
  { value: 4, label: "4 星以上" },
  { value: 3, label: "3 星以上" },
  { value: 2, label: "2 星以上" },
  { value: 1, label: "1 星以上" },
]

const GROUP_RATING_FILTERS: { value: RatingFilter; label: string }[] = [
  { value: "all", label: "全部评分" },
  { value: "unrated", label: "未评定" },
  { value: 5, label: "均分 5 星" },
  { value: 4, label: "均分 4 星以上" },
  { value: 3, label: "均分 3 星以上" },
  { value: 2, label: "均分 2 星以上" },
  { value: 1, label: "均分 1 星以上" },
]

const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "addedAt:desc", label: "最近添加" },
  { value: "title:asc", label: "标题" },
  { value: "author:asc", label: "作者" },
  { value: "rating:desc", label: "评分" },
  { value: "pageCount:desc", label: "页数" },
  { value: "size:desc", label: "文件大小" },
]

const GROUP_SORT_OPTIONS: { value: GroupSortKey; label: string }[] = [
  { value: "average", label: "均分 ↓" },
  { value: "count", label: "作品数 ↓" },
]

const LIBRARY_COLUMN_OPTIONS: { value: string; label: string }[] = [6, 8, 10].map(
  (cols) => ({ value: String(cols), label: `每行 ${cols} 部` }),
)
const GROUP_COLUMN_OPTIONS: { value: string; label: string }[] = [2, 3].map(
  (cols) => ({ value: String(cols), label: `每行 ${cols} 列` }),
)

const SORT_LABELS: Record<SortKey, string> = {
  title: "标题",
  author: "作者",
  rating: "评分",
  pageCount: "页数",
  addedAt: "最近添加",
  size: "文件大小",
}

export default function AllBooks() {
  const { view } = useOutletContext<BooksOutletContext>()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const query = searchParams.get("q") ?? ""
  const searchRef = useRef<HTMLInputElement | null>(null)
  const [paging] = useState<LibraryPaging>(readLibraryPaging)
  const [initial] = useState(() => {
    const snapshot = readLibrarySnapshot()
    const queryMatch = snapshot && snapshot.query === query ? snapshot : null
    const pageMatch =
      queryMatch && queryMatch.view === view && queryMatch.paging === paging
        ? queryMatch
        : null
    return {
      filters: queryMatch?.filters ?? EMPTY_BOOK_FILTERS,
      sort: queryMatch?.sort ?? DEFAULT_BOOK_SORT,
      groupSort: queryMatch?.groupSort ?? DEFAULT_GROUP_SORT,
      page: pageMatch?.page ?? 1,
      scrollY: pageMatch?.scrollY ?? 0,
    }
  })
  const [sort, setSort] = useState<BookSort>(initial.sort)
  const [groupSort, setGroupSort] = useState<GroupSort>(initial.groupSort)
  const [libraryCols, setLibraryCols] = useState<ThumbCols>(readLibraryCols)
  const [groupCols, setGroupCols] = useState<GroupCardCols>(readGroupCardCols)
  const [filters, setFilters] = useState<BookFilters>(initial.filters)
  const [page, setPage] = useState(initial.page)
  const [debouncedQuery, setDebouncedQuery] = useState(query)
  const [editingBook, setEditingBook] = useState<Book | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set())
  const [batchOpen, setBatchOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ book: Book; x: number; y: number } | null>(null)
  const [deletingBook, setDeletingBook] = useState<Book | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const pageSize = view === "list" ? LIST_PAGE_SIZE : GRID_PAGE_SIZE
  const isGroup = view === "group"
  const scrollYRef = useRef(initial.scrollY)
  const restoredRef = useRef(false)
  const snapshotRef = useRef<LibrarySnapshot>({
    query,
    view,
    paging,
    filters,
    sort,
    groupSort,
    page,
    scrollY: scrollYRef.current,
  })
  snapshotRef.current = {
    query,
    view,
    paging,
    filters,
    sort,
    groupSort,
    page,
    scrollY: scrollYRef.current,
  }

  // Remember the scroll position while the library is open; the snapshot is
  // persisted on state changes and on leaving the page.
  useEffect(() => {
    const persist = () =>
      saveLibrarySnapshot({ ...snapshotRef.current, scrollY: scrollYRef.current })
    const onScroll = () => {
      if (!restoredRef.current) return
      scrollYRef.current = window.scrollY
    }
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("pagehide", persist)
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("pagehide", persist)
      persist()
    }
  }, [])

  useEffect(() => {
    saveLibrarySnapshot({ ...snapshotRef.current, scrollY: scrollYRef.current })
  }, [query, view, paging, filters, sort, groupSort, page])

  const trashMutation = useMutation({
    mutationFn: (book: Book) => trashBook(book.id),
    onSuccess: (_, book) => {
      queryClient.removeQueries({ queryKey: ["book", book.id] })
      void queryClient.invalidateQueries({ queryKey: ["books"] })
      void queryClient.invalidateQueries({ queryKey: ["authors"] })
      void queryClient.invalidateQueries({ queryKey: ["tags"] })
      void queryClient.invalidateQueries({ queryKey: ["continue"] })
      setDeletingBook(null)
      setDeleteError(null)
      setNotice(`已移入回收站：${book.title || book.filename}`)
      window.setTimeout(() => setNotice(null), 4000)
    },
    onError: (error) => {
      setDeleteError(error instanceof ApiError ? error.message : "删除失败，请稍后重试")
    },
  })

  const openBookMenu = (book: Book, x: number, y: number) => {
    setMenu({ book, x, y })
  }

  const setQuery = (next: string) => {
    const params = new URLSearchParams(searchParams)
    if (next) params.set("q", next)
    else params.delete("q")
    setSearchParams(params, { replace: true })
  }

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250)
    return () => window.clearTimeout(timer)
  }, [query])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  const criteriaKey = [
    debouncedQuery,
    filters.author,
    filters.tag,
    filters.series,
    filters.language,
    filters.rating,
    filters.incomplete,
    sort.key,
    sort.direction,
    view,
  ].join("\u0000")
  const criteriaRef = useRef(criteriaKey)
  useEffect(() => {
    if (criteriaRef.current === criteriaKey) return
    criteriaRef.current = criteriaKey
    setPage(1)
  }, [criteriaKey])

  const pageNumbers = useMemo(() => {
    if (isGroup) return []
    if (paging === "paged") return [page]
    return Array.from({ length: page }, (_, index) => index + 1)
  }, [isGroup, paging, page])

  const pageQueries = useQueries({
    queries: pageNumbers.map((pageNumber) => ({
      queryKey: [
        "books",
        "page",
        pageNumber,
        pageSize,
        debouncedQuery,
        filters.author,
        filters.tag,
        filters.series,
        filters.language,
        String(filters.rating),
        filters.incomplete,
        sort.key,
        sort.direction,
      ],
      queryFn: () =>
        fetchBookPage({
          page: pageNumber,
          pageSize,
          query: debouncedQuery,
          author: filters.author === ALL_FILTER ? undefined : filters.author,
          tag: filters.tag === ALL_FILTER ? undefined : filters.tag,
          series: filters.series === ALL_FILTER ? undefined : filters.series,
          language: filters.language === ALL_FILTER ? undefined : filters.language,
          incomplete: filters.incomplete,
          rating: filters.rating === "all" ? undefined : String(filters.rating),
          sortKey: sort.key,
          sortDirection: sort.direction,
        }),
      placeholderData: keepPreviousData,
    })),
  })

  const allBooksQuery = useQuery({
    queryKey: ["books", "group"],
    queryFn: fetchBooks,
    enabled: isGroup,
    placeholderData: keepPreviousData,
  })

  const books = pageQueries.flatMap((query) => query.data?.books ?? [])
  const firstPageData = pageQueries[0]?.data
  const facetsData = [...pageQueries].reverse().find((query) => query.data)?.data
  const total = firstPageData?.total ?? 0
  const filteredCount = firstPageData?.filtered ?? 0
  const pageCount = Math.max(1, Math.ceil(filteredCount / pageSize))
  const groupBooks = useMemo(() => {
    if (!isGroup) return []
    return (allBooksQuery.data ?? []).filter((book) => matchesBookQuery(book, debouncedQuery))
  }, [isGroup, allBooksQuery.data, debouncedQuery])
  const groups = useMemo(
    () =>
      buildAuthorGroups(groupBooks, groupSort).filter((group) =>
        matchesAverageRating(group.average, filters.rating),
      ),
    [groupBooks, groupSort, filters.rating],
  )
  const activeTotal = isGroup ? (allBooksQuery.data?.length ?? 0) : total
  const activeFiltered = isGroup
    ? groups.reduce((sum, group) => sum + group.count, 0)
    : filteredCount
  const activeError = isGroup
    ? allBooksQuery.error
    : (pageQueries.find((query) => query.isError)?.error ?? null)
  const activeIsError = isGroup
    ? allBooksQuery.isError
    : pageQueries.some((query) => query.isError)
  const activeIsPending = isGroup
    ? allBooksQuery.isPending
    : pageNumbers.length === 0 || pageQueries.every((query) => query.isPending)
  const activeIsFetching = isGroup
    ? allBooksQuery.isFetching
    : pageQueries.some((query) => query.isFetching)
  const activeIsPlaceholderData = isGroup
    ? allBooksQuery.isPlaceholderData
    : pageQueries.some((query) => query.isPlaceholderData)
  const refetchActive = () => {
    if (isGroup) void allBooksQuery.refetch()
    else void Promise.all(pageQueries.map((query) => query.refetch()))
  }
  const authors = useMemo<BookOption[]>(
    () =>
      (facetsData?.authors ?? []).map((author) => ({
        value: author.name,
        label: formatAuthorName(author.name || "未知作者"),
        count: author.count,
      })),
    [facetsData?.authors],
  )
  const tags = useMemo<BookOption[]>(
    () =>
      (facetsData?.tags ?? []).map((tag) => ({
        value: tag.name,
        label: tag.name,
        count: tag.count,
      })),
    [facetsData?.tags],
  )
  const series = useMemo<BookOption[]>(
    () =>
      (facetsData?.series ?? []).map((item) => ({
        value: item.name,
        label: item.name,
        count: item.count,
      })),
    [facetsData?.series],
  )
  const languages = useMemo<BookOption[]>(
    () =>
      (facetsData?.languages ?? []).map((item) => ({
        value: item.name || "unset",
        label: item.name ? languageLabel(item.name) : "未设置",
        count: item.count,
      })),
    [facetsData?.languages],
  )
  const filtersActive = isGroup
    ? filters.rating !== "all" || query.trim() !== ""
    : hasActiveFilters(filters) || query.trim() !== ""
  const activeFilterCount = isGroup
    ? [filters.rating !== "all"].filter(Boolean).length
    : [
        filters.author !== ALL_FILTER,
        filters.tag !== ALL_FILTER,
        filters.series !== ALL_FILTER,
        filters.language !== ALL_FILTER,
        filters.rating !== "all",
      ].filter(Boolean).length

  const pageDataReady = isGroup
    ? !allBooksQuery.isPending
    : pageQueries.some((query) => query.data !== undefined)
  useEffect(() => {
    if (isGroup || !pageDataReady) return
    if (page > pageCount) setPage(pageCount)
  }, [page, pageCount, pageDataReady, isGroup])

  // Restore the saved scroll position once the saved page(s) have rendered.
  useEffect(() => {
    if (restoredRef.current) return
    if (isGroup) {
      if (allBooksQuery.isPending) return
    } else {
      if (pageNumbers.length === 0) return
      if (pageQueries.some((query) => query.isPending)) return
      if (pageQueries.some((query) => query.isError)) return
    }
    const target = initial.scrollY
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo(0, target)
      scrollYRef.current = target
      restoredRef.current = true
    })
    return () => window.cancelAnimationFrame(frame)
  }, [isGroup, allBooksQuery.isPending, pageNumbers, pageQueries, initial.scrollY])

  const sortValue = `${sort.key}:${sort.direction}`
  const sortOptions = useMemo(() => {
    if (SORT_OPTIONS.some((option) => option.value === sortValue)) return SORT_OPTIONS
    return [
      ...SORT_OPTIONS,
      {
        value: sortValue,
        label: `${SORT_LABELS[sort.key]}${sort.direction === "asc" ? "升序" : "降序"}`,
      },
    ]
  }, [sort.key, sort.direction, sortValue])
  const sortIsDefault =
    sort.key === DEFAULT_BOOK_SORT.key && sort.direction === DEFAULT_BOOK_SORT.direction
  const groupSortIsDefault =
    groupSort.key === DEFAULT_GROUP_SORT.key &&
    groupSort.direction === DEFAULT_GROUP_SORT.direction
  const sortMenuValue = isGroup ? groupSort.key : sortValue
  const sortMenuOptions = isGroup ? GROUP_SORT_OPTIONS : sortOptions
  const sortMenuActive = isGroup ? !groupSortIsDefault : !sortIsDefault

  const changeSort = (key: SortKey) => setSort((current) => nextSort(current, key))
  const changeSortMenu = (value: string) => {
    if (isGroup) {
      setGroupSort({ key: parseGroupSortKey(value), direction: "desc" })
      return
    }
    setSort(parseSortValue(value))
  }
  const changeLibraryCols = (value: string) => {
    const cols = parseLibraryCols(value)
    setLibraryCols(cols)
    saveLibraryCols(cols)
  }
  const changeGroupCols = (value: string) => {
    const cols = parseGroupCardCols(value)
    setGroupCols(cols)
    saveGroupCardCols(cols)
  }

  const clearFilters = () => {
    setFilters(EMPTY_BOOK_FILTERS)
    setSort(DEFAULT_BOOK_SORT)
    setGroupSort(DEFAULT_GROUP_SORT)
    setSelectedIds(new Set())
    setMobileFiltersOpen(false)
    setQuery("")
  }

  const toggleSelected = (id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectPage = (checked: boolean) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      for (const book of books) {
        if (checked) next.add(book.id)
        else next.delete(book.id)
      }
      return next
    })
  }

  const changePage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const loadMore = useCallback(() => {
    if (isGroup || paging !== "infinite") return
    setPage((current) => (current < pageCount ? current + 1 : current))
  }, [isGroup, paging, pageCount])

  return (
    <div className="space-y-5">
      <div className="sticky top-2 z-20 -mx-1 flex flex-wrap items-center justify-between gap-2 rounded-[26px] border border-ink/15 bg-paper-deep px-2 py-2 shadow-[0_10px_30px_-24px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:top-[14px] sm:px-2.5">
        <div
          id="library-filters"
          className={`${
            mobileFiltersOpen ? "flex" : "hidden"
          } order-3 w-full min-w-0 flex-wrap items-center gap-1.5 sm:order-none sm:flex sm:w-auto`}
        >
          {!isGroup && (
            <AuthorPicker
              authors={authors}
              selected={filters.author}
              total={activeTotal}
              onSelect={(author) => setFilters((current) => ({ ...current, author }))}
            />
          )}
          {filtersActive && (
            <span className="px-1 text-[16.5px] tabular-nums text-ink-soft/80">
              {activeFiltered} / {activeTotal}
            </span>
          )}

          {!isGroup && tags.length > 0 && (
            <Dropdown
              label="筛选标签"
              value={filters.tag}
              active={filters.tag !== ALL_FILTER}
              onChange={(tag) => setFilters((current) => ({ ...current, tag }))}
              options={[
                { value: ALL_FILTER, label: "全部标签", count: activeTotal },
                ...tags.map((tag) => ({
                  value: tag.value,
                  label: tag.label,
                  count: tag.count,
                })),
              ]}
            />
          )}

          {!isGroup && series.length > 0 && (
            <Dropdown
              label="筛选系列"
              value={filters.series}
              active={filters.series !== ALL_FILTER}
              onChange={(value) =>
                setFilters((current) => ({ ...current, series: value }))
              }
              options={[
                { value: ALL_FILTER, label: "全部系列", count: activeTotal },
                ...series.map((item) => ({
                  value: item.value,
                  label: item.label,
                  count: item.count,
                })),
              ]}
            />
          )}

          {!isGroup && languages.length > 0 && (
            <Dropdown
              label="筛选语言"
              value={filters.language}
              active={filters.language !== ALL_FILTER}
              onChange={(value) => setFilters((current) => ({ ...current, language: value }))}
              options={[
                { value: ALL_FILTER, label: "全部语言", count: activeTotal },
                ...languages.map((item) => ({
                  value: item.value,
                  label: item.label,
                  count: item.count,
                })),
              ]}
            />
          )}

          <Dropdown
            label={isGroup ? "筛选作者均分" : "筛选评分"}
            value={String(filters.rating)}
            active={filters.rating !== "all"}
            align="right"
            onChange={(value) =>
              setFilters((current) => ({ ...current, rating: parseRatingFilter(value) }))
            }
            options={(isGroup ? GROUP_RATING_FILTERS : RATING_FILTERS).map((option) => ({
              value: String(option.value),
              label: option.label,
            }))}
          />

          <Dropdown
            label="排序方式"
            value={sortMenuValue}
            active={sortMenuActive}
            onChange={changeSortMenu}
            options={sortMenuOptions}
          />

          {view !== "list" && (
            <div className="hidden sm:block">
              <Dropdown
                label={isGroup ? "每行卡片列数" : "每行显示数量"}
                value={isGroup ? String(groupCols) : String(libraryCols)}
                active={
                  isGroup
                    ? groupCols !== DEFAULT_GROUP_CARD_COLS
                    : libraryCols !== DEFAULT_LIBRARY_COLS
                }
                onChange={isGroup ? changeGroupCols : changeLibraryCols}
                options={isGroup ? GROUP_COLUMN_OPTIONS : LIBRARY_COLUMN_OPTIONS}
              />
            </div>
          )}

          <button
            type="button"
            onClick={clearFilters}
            disabled={!filtersActive && (isGroup ? groupSortIsDefault : sortIsDefault)}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-2.5 text-[18px] text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:cursor-default disabled:opacity-40"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
              <path d="M3 3v5h5" />
            </svg>
            重置
          </button>
        </div>

        <div className="order-2 flex shrink-0 items-center gap-2 sm:hidden">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((open) => !open)}
            aria-expanded={mobileFiltersOpen}
            aria-controls="library-filters"
            className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[18px] transition ${
              mobileFiltersOpen || activeFilterCount > 0
                ? "border-seal/40 bg-seal/10 text-seal"
                : "border-ink/15 text-ink-soft hover:bg-ink/5 hover:text-ink"
            }`}
          >
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M3 5h18M6 12h12M10 19h4" />
            </svg>
            筛选
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-seal px-1.5 text-[15px] font-medium tabular-nums text-[#0e0e10]">
                {activeFilterCount}
              </span>
            )}
            <svg
              viewBox="0 0 24 24"
              className={`h-3 w-3 transition-transform ${mobileFiltersOpen ? "rotate-180" : ""}`}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {activeFilterCount > 0 && (
            <button
              type="button"
              onClick={clearFilters}
              className="h-9 rounded-full px-2.5 text-[18px] text-ink-soft transition hover:bg-ink/5 hover:text-ink"
            >
              清除筛选
            </button>
          )}
        </div>

        <div className="relative order-1 flex min-w-0 flex-1 items-center sm:order-none sm:w-[220px] sm:flex-none sm:shrink-0">
          <svg
            viewBox="0 0 24 24"
            className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-ink-soft/70"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="搜索书名、作者或标签"
            placeholder="搜索书名或作者…"
            className="h-9 w-full rounded-full border border-ink/15 bg-paper pl-8 pr-9 text-[19.5px] text-ink outline-none transition placeholder:text-ink-soft/60 focus:border-seal focus:bg-white focus:shadow-[0_0_0_3px_rgba(113,147,237,0.24)] dark:focus:bg-white/5 dark:focus:shadow-[0_0_0_3px_rgba(113,147,237,0.24)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 grid h-6 w-6 place-items-center rounded-full text-ink-soft transition hover:bg-ink/5 hover:text-ink"
              aria-label="清除搜索"
              title="清除搜索"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {activeIsError ? (
        <div className="rounded-2xl border border-ink/15 bg-paper-deep/60 px-6 py-16 text-center">
          <p className="text-sm text-ink-soft">
            {activeError instanceof ApiError ? activeError.message : "书库加载失败"}
          </p>
          <button
            type="button"
            onClick={() => refetchActive()}
            className="mt-4 rounded-full border border-ink/20 px-4 py-1.5 text-sm transition hover:bg-ink/5"
          >
            重试
          </button>
        </div>
      ) : activeIsPending ? (
        isGroup ? (
          <GroupSkeleton />
        ) : view === "list" ? (
          <ListSkeleton />
        ) : (
          <GridSkeleton />
        )
      ) : activeTotal === 0 ? (
        <EmptyState
          title="书库还是空的"
          hint="把 ZIP 漫画放进 library 目录，然后在设置页重新扫描。"
        />
      ) : activeFiltered === 0 ? (
        <EmptyState
          title="没有符合条件的漫画"
          hint={query ? `没有找到与「${query}」相关的作品。` : "试试放宽筛选条件。"}
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="mt-5 rounded-full border border-ink/20 px-4 py-1.5 text-sm text-ink transition hover:bg-ink/5"
            >
              清除筛选
            </button>
          }
        />
      ) : (
        <div
          aria-busy={activeIsFetching}
          className={`transition-opacity duration-200 ${
            activeIsPlaceholderData ? "pointer-events-none opacity-55" : "opacity-100"
          }`}
        >
          {isGroup ? (
            <AuthorGroups
              groups={groups}
              groupCols={groupCols}
              onMenu={openBookMenu}
            />
          ) : view === "list" ? (
            <BookTable
              books={books}
              sort={sort}
              onSort={changeSort}
              onEdit={setEditingBook}
              selected={selectedIds}
              onToggle={toggleSelected}
              onToggleAll={toggleSelectPage}
              onMenu={openBookMenu}
            />
          ) : (
            <div
              className={`grid ${libraryGridClass(libraryCols)} gap-x-3.5 gap-y-[18px] sm:gap-x-[22px] sm:gap-y-[30px]`}
            >
              {books.map((book) => (
                <BookCard key={book.id} book={book} onMenu={openBookMenu} />
              ))}
            </div>
          )}
        </div>
      )}

      {!isGroup && paging === "paged" && filteredCount > pageSize && (
        <Pagination
          page={page}
          pageCount={pageCount}
          filtered={filteredCount}
          loading={activeIsFetching}
          onChange={changePage}
        />
      )}

      {!isGroup && paging === "infinite" && page < pageCount && (
        <InfiniteScrollFooter
          loading={pageQueries.some((query) => query.isPending)}
          hasMore={page < pageCount}
          onLoadMore={loadMore}
        />
      )}

      {view === "list" && selectedIds.size > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-30 flex justify-center px-4">
          <div className="flex items-center gap-2 rounded-full border border-ink/15 bg-paper-deep px-3 py-2 shadow-xl backdrop-blur-xl">
            <span className="px-1 text-sm tabular-nums text-ink">
              已选 {selectedIds.size} 部
            </span>
            <button
              type="button"
              onClick={() => setBatchOpen(true)}
              className="rounded-full bg-seal px-3.5 py-1.5 text-sm font-medium text-[#0e0e10] transition hover:opacity-90"
            >
              批量编辑
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="rounded-full px-2.5 py-1.5 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink"
            >
              取消选择
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-ink/15 bg-paper-deep px-4 py-2 text-sm text-ink shadow-xl"
        >
          {notice}
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="关闭提示"
            className="ml-3 text-ink-soft hover:text-ink"
          >
            ×
          </button>
        </div>
      )}

      {batchOpen && (
        <BatchEditDialog
          ids={Array.from(selectedIds)}
          onClose={() => setBatchOpen(false)}
          onSaved={(message) => {
            setNotice(message)
            window.setTimeout(() => setNotice(null), 4000)
          }}
        />
      )}

      {menu && (
        <BookContextMenu
          book={menu.book}
          x={menu.x}
          y={menu.y}
          onEdit={() => {
            setEditingBook(menu.book)
            setMenu(null)
          }}
          onDelete={() => {
            setDeleteError(null)
            setDeletingBook(menu.book)
            setMenu(null)
          }}
          onClose={() => setMenu(null)}
        />
      )}

      {deletingBook && (
        <Dialog
          title="移入回收站"
          onClose={() => {
            if (!trashMutation.isPending) setDeletingBook(null)
          }}
          dismissable={!trashMutation.isPending}
          footer={
            <>
              <button
                type="button"
                onClick={() => setDeletingBook(null)}
                disabled={trashMutation.isPending}
                className="rounded-full px-4 py-2 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => trashMutation.mutate(deletingBook)}
                disabled={trashMutation.isPending}
                className="rounded-full bg-seal px-4 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90 disabled:opacity-50"
              >
                {trashMutation.isPending ? "正在移动…" : "移入回收站"}
              </button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink">
            确定删除《{deletingBook.title || deletingBook.filename}》？
          </p>
          <p className="mt-2 text-xs leading-relaxed text-ink-soft">
            文件会移到书库回收站，可稍后在设置页恢复。
          </p>
          {deleteError && (
            <p role="alert" className="mt-3 rounded-lg bg-seal/10 px-3 py-2 text-xs text-seal">
              {deleteError}
            </p>
          )}
        </Dialog>
      )}

      {editingBook && (
        <BookMetadataDialog
          key={editingBook.id}
          book={editingBook}
          onClose={() => setEditingBook(null)}
        />
      )}
    </div>
  )
}

function InfiniteScrollFooter({
  loading,
  hasMore,
  onLoadMore,
}: {
  loading: boolean
  hasMore: boolean
  onLoadMore: () => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    if (!hasMore || loading) return
    const node = ref.current
    if (!node || typeof IntersectionObserver === "undefined") return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onLoadMore()
      },
      { rootMargin: "300px 0px" },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [hasMore, loading, onLoadMore])
  if (!hasMore) return null
  return (
    <div ref={ref} className="flex justify-center py-4">
      <button
        type="button"
        onClick={onLoadMore}
        disabled={loading}
        className="rounded-full border border-ink/15 px-4 py-1.5 text-sm text-ink-soft transition hover:bg-ink/5 hover:text-ink disabled:cursor-wait disabled:opacity-60"
      >
        {loading ? "正在加载…" : "加载更多"}
      </button>
    </div>
  )
}

function Pagination({
  page,
  pageCount,
  filtered,
  loading,
  onChange,
}: {
  page: number
  pageCount: number
  filtered: number
  loading: boolean
  onChange: (page: number) => void
}) {
  return (
    <nav
      aria-label="分页"
      aria-busy={loading}
      className="flex flex-wrap items-center justify-center gap-2 pt-1 text-[18.75px] text-ink-soft"
    >
      <button
        type="button"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1 || loading}
        className="inline-flex h-8 items-center gap-1 rounded-full border border-ink/15 bg-paper px-3 transition hover:border-ink/20 hover:text-ink disabled:cursor-default disabled:opacity-40"
      >
        上一页
      </button>
      <span className="px-1 tabular-nums">
        第 {page} / {pageCount} 页 · 共 {filtered} 部
      </span>
      <button
        type="button"
        onClick={() => onChange(page + 1)}
        disabled={page >= pageCount || loading}
        className="inline-flex h-8 items-center gap-1 rounded-full border border-ink/15 bg-paper px-3 transition hover:border-ink/20 hover:text-ink disabled:cursor-default disabled:opacity-40"
      >
        下一页
      </button>
    </nav>
  )
}

function EmptyState({
  title,
  hint,
  action,
}: {
  title: string
  hint: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-2xl border border-dashed border-ink/20 bg-paper-deep/50 px-6 py-20 text-center">
      <p className="font-serif text-lg text-ink">{title}</p>
      <p className="mt-2 text-sm text-ink-soft">{hint}</p>
      {action}
    </div>
  )
}

type DropdownOption = {
  value: string
  label: string
  count?: number
}

function Dropdown({
  label,
  value,
  active = false,
  align = "left",
  onChange,
  options,
}: {
  label: string
  value: string
  active?: boolean
  align?: "left" | "right"
  onChange: (value: string) => void
  options: DropdownOption[]
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  const selected = options.find((option) => option.value === value) ?? options[0]

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        className={`inline-flex h-9 max-w-[10rem] items-center gap-2 rounded-full border px-3 text-[18.75px] transition ${
          active
            ? "border-seal/30 bg-seal/15 text-seal"
            : "border-ink/15 bg-paper text-ink-soft hover:border-ink/20 hover:text-ink"
        }`}
      >
        <span className="truncate">{selected?.label ?? label}</span>
        {selected?.count !== undefined && (
          <span className="rounded-full bg-ink/5 px-1.5 text-[15px] tabular-nums text-ink-soft">
            {selected.count}
          </span>
        )}
        <svg
          viewBox="0 0 24 24"
          className={`h-3 w-3 shrink-0 transition ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          className={`absolute top-[calc(100%+8px)] z-40 min-w-[190px] max-w-[calc(100vw-44px)] overflow-hidden rounded-[14px] border border-ink/15 bg-paper shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          <ul role="listbox" aria-label={label} className="max-h-[320px] overflow-auto p-1.5">
            {options.map((option) => {
              const isSelected = option.value === value
              return (
                <li key={option.value}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(option.value)
                      setOpen(false)
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-[19.5px] transition ${
                      isSelected ? "bg-seal/15 text-seal" : "text-ink hover:bg-ink/5"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="grid h-3.5 w-3.5 shrink-0 place-items-center">
                        {isSelected && (
                          <svg
                            viewBox="0 0 24 24"
                            className="h-3.5 w-3.5"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.4"
                            aria-hidden="true"
                          >
                            <path d="m5 12 4 4L19 6" />
                          </svg>
                        )}
                      </span>
                      <span className="truncate">{option.label}</span>
                    </span>
                    {option.count !== undefined && (
                      <span className="shrink-0 text-[16.5px] tabular-nums text-ink-soft">
                        {option.count}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}

function AuthorPicker({
  authors,
  selected,
  total,
  onSelect,
}: {
  authors: BookOption[]
  selected: string
  total: number
  onSelect: (author: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState<"count" | "name">("count")
  const rootRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    document.addEventListener("mousedown", onPointerDown)
    document.addEventListener("keydown", onKeyDown)
    return () => {
      document.removeEventListener("mousedown", onPointerDown)
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [open])

  const visibleAuthors = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return authors
      .filter((author) => !needle || author.label.toLowerCase().includes(needle))
      .sort((left, right) =>
        sortBy === "count"
          ? right.count - left.count || left.label.localeCompare(right.label, "zh")
          : left.label.localeCompare(right.label, "zh"),
      )
  }, [authors, search, sortBy])

  const pick = (author: string) => {
    onSelect(author)
    setOpen(false)
    setSearch("")
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`inline-flex h-9 items-center gap-2 rounded-full border px-3 text-[18.75px] transition ${
          selected !== ALL_FILTER
            ? "border-seal/30 bg-seal/15 text-seal"
            : "border-ink/15 bg-paper text-ink-soft hover:border-ink/20 hover:text-ink"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="h-3.5 w-3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
        <span className="max-w-[7rem] truncate">
          {selected === ALL_FILTER ? "作者" : selected}
        </span>
        <span className="rounded-full bg-ink/5 px-1.5 text-[15px] tabular-nums text-ink-soft">
          {authors.length || total}
        </span>
        <svg
          viewBox="0 0 24 24"
          className={`h-3 w-3 transition ${open ? "rotate-180" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 top-[calc(100%+8px)] z-40 w-[320px] max-w-[calc(100vw-44px)] overflow-hidden rounded-[14px] border border-ink/15 bg-paper shadow-[0_24px_60px_-20px_rgba(0,0,0,0.45)]">
          <div className="border-b border-ink/15 p-3">
            <div className="relative">
              <svg
                viewBox="0 0 24 24"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft/60"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                autoFocus
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索作者…"
                aria-label="搜索作者"
                className="h-9 w-full rounded-full border border-ink/15 bg-paper-deep pl-8 pr-3 text-[19.5px] text-ink outline-none transition placeholder:text-ink-soft/60 focus:border-seal focus:bg-white dark:focus:bg-white/5"
              />
            </div>
          </div>

          <div className="flex items-center justify-between px-3 py-2 text-[16.5px] text-ink-soft">
            <span>匹配 {visibleAuthors.length} 位作者</span>
            <div className="flex items-center gap-0.5 rounded-full bg-paper-deep p-0.5">
              {(
                [
                  ["count", "作品数"],
                  ["name", "名称"],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setSortBy(value)}
                  aria-pressed={sortBy === value}
                  className={`rounded-full px-2 py-0.5 text-[15.75px] transition ${
                    sortBy === value
                      ? "bg-white text-ink shadow-sm dark:bg-white/10"
                      : "text-ink-soft hover:text-ink"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <ul role="listbox" aria-label="作者" className="max-h-[320px] overflow-auto p-1.5 pt-0">
            <li>
              <button
                type="button"
                role="option"
                aria-selected={selected === ALL_FILTER}
                onClick={() => pick(ALL_FILTER)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-[19.5px] transition ${
                  selected === ALL_FILTER
                    ? "bg-seal/15 text-seal"
                    : "text-ink hover:bg-ink/5"
                }`}
              >
                <span>全部作者</span>
                <span className="text-[16.5px] tabular-nums text-ink-soft">{total}</span>
              </button>
            </li>
            {visibleAuthors.map((author) => (
              <li key={author.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected === author.value}
                  onClick={() => pick(author.value)}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left text-[19.5px] transition ${
                    selected === author.value
                      ? "bg-seal/15 text-seal"
                      : "text-ink hover:bg-ink/5"
                  }`}
                >
                  <span className="truncate">{author.label}</span>
                  <span className="shrink-0 text-[16.5px] tabular-nums text-ink-soft">
                    {author.count}
                  </span>
                </button>
              </li>
            ))}
            {visibleAuthors.length === 0 && (
              <li className="px-3 py-6 text-center text-[18px] text-ink-soft">
                没有匹配的作者
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

function parseRatingFilter(value: string): RatingFilter {
  if (value === "all" || value === "unrated") return value
  const rating = Number(value)
  return rating === 1 || rating === 2 || rating === 3 || rating === 4 || rating === 5
    ? rating
    : "all"
}

function parseSortValue(value: string): BookSort {
  const [key, direction] = value.split(":")
  const keys: SortKey[] = ["title", "author", "rating", "pageCount", "addedAt", "size"]
  if (!keys.includes(key as SortKey)) return DEFAULT_BOOK_SORT
  return { key: key as SortKey, direction: direction === "asc" ? "asc" : "desc" }
}

function parseGroupSortKey(value: string): GroupSortKey {
  return value === "count" ? "count" : "average"
}

function ariaSort(column: SortKey, sort: BookSort): "ascending" | "descending" | "none" {
  if (sort.key !== column) return "none"
  return sort.direction === "asc" ? "ascending" : "descending"
}

function BookTable({
  books,
  sort,
  onSort,
  onEdit,
  selected,
  onToggle,
  onToggleAll,
  onMenu,
}: {
  books: Book[]
  sort: BookSort
  onSort: (key: SortKey) => void
  onEdit: (book: Book) => void
  selected: Set<number>
  onToggle: (id: number) => void
  onToggleAll: (checked: boolean) => void
  onMenu: (book: Book, x: number, y: number) => void
}) {
  const allSelected = books.length > 0 && books.every((book) => selected.has(book.id))
  const someSelected = books.some((book) => selected.has(book.id))
  return (
    <div className="overflow-x-auto rounded-[14px] border border-ink/15 bg-paper-deep/80 [contain:paint]">
      <table
        className="w-full min-w-[320px] border-collapse text-left text-sm"
        aria-label="全部漫画列表"
      >
        <thead className="text-[16.5px] uppercase tracking-wide text-ink-soft">
          <tr>
            <th scope="col" className="w-9 px-2 py-2.5">
              <label className="-m-2 inline-flex cursor-pointer items-center justify-center p-2">
                <input
                  type="checkbox"
                  checked={allSelected}
                  ref={(input) => {
                    if (input) input.indeterminate = someSelected && !allSelected
                  }}
                  onChange={(event) => onToggleAll(event.target.checked)}
                  aria-label="全选本页"
                  className="h-4 w-4 accent-seal sm:h-3.5 sm:w-3.5"
                />
              </label>
            </th>
            <SortHeader
              label="作品"
              column="title"
              sort={sort}
              onSort={onSort}
              className="w-auto sm:w-[38%]"
            />
            <SortHeader
              label="作者"
              column="author"
              sort={sort}
              onSort={onSort}
              className="hidden sm:table-cell"
            />
            <SortHeader
              label="评分"
              column="rating"
              sort={sort}
              onSort={onSort}
              className="hidden sm:table-cell"
            />
            <SortHeader
              label="页数"
              column="pageCount"
              sort={sort}
              onSort={onSort}
              className="hidden sm:table-cell"
            />
            <SortHeader
              label="收录日期"
              column="addedAt"
              sort={sort}
              onSort={onSort}
              className="hidden sm:table-cell"
            />
            <SortHeader
              label="大小"
              column="size"
              sort={sort}
              onSort={onSort}
              className="hidden sm:table-cell"
            />
            <th scope="col" className="w-10 px-2 py-2.5">
              <span className="sr-only">操作</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {books.map((book) => (
            <BookRow
              key={book.id}
              book={book}
              onEdit={onEdit}
              selected={selected.has(book.id)}
              onToggle={onToggle}
              onMenu={onMenu}
            />
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className = "",
}: {
  label: string
  column: SortKey
  sort: BookSort
  onSort: (key: SortKey) => void
  className?: string
}) {
  const active = sort.key === column
  return (
    <th
      scope="col"
      aria-sort={ariaSort(column, sort)}
      className={`px-3 py-2.5 font-medium ${className}`}
    >
      <button
        type="button"
        onClick={() => onSort(column)}
        aria-label={`按${label}排序`}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-sm py-0.5 transition hover:text-ink focus:outline-none focus-visible:ring-1 focus-visible:ring-seal/50 ${
          active ? "text-ink" : ""
        }`}
      >
        {label}
        <span aria-hidden="true" className="text-[13.5px] text-ink-soft/60">
          {active ? (sort.direction === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </th>
  )
}

function BookRow({
  book,
  onEdit,
  selected,
  onToggle,
  onMenu,
}: {
  book: Book
  onEdit: (book: Book) => void
  selected: boolean
  onToggle: (id: number) => void
  onMenu: (book: Book, x: number, y: number) => void
}) {
  const location = useLocation()
  const label = book.title || book.filename || "未命名"
  return (
    <tr
      className={`group border-t border-ink/15 transition hover:bg-ink/[0.035] dark:hover:bg-white/[0.04] ${
        selected ? "bg-seal/[0.06]" : ""
      }`}
      onContextMenu={(event) => {
        event.preventDefault()
        onMenu(book, event.clientX, event.clientY)
      }}
    >
      <td className="px-2 py-2.5">
        <label className="-m-2 inline-flex cursor-pointer items-center justify-center p-2">
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggle(book.id)}
            aria-label={`选择 ${label}`}
            className="h-4 w-4 accent-seal sm:h-3.5 sm:w-3.5"
          />
        </label>
      </td>
      <th scope="row" className="max-w-0 px-3 py-2.5 text-left font-normal">
        <Link
          to={`/books/${book.id}`}
          state={{ from: `${location.pathname}${location.search}` }}
          title={`${label} · ${book.filename}`}
          className="block truncate font-medium text-ink"
        >
          {label}
        </Link>
        <div className="mt-1 flex min-w-0 items-center gap-2 sm:hidden">
          <span className="max-w-[7rem] truncate text-[16.5px] text-ink-soft">
            {formatAuthorName(book.author || "未知作者")}
          </span>
          <RatingStars rating={book.rating} />
          <span className="text-[15px] tabular-nums text-ink-soft/80">
            {book.rating > 0 ? book.rating : "—"}
          </span>
          {book.tags.length > 0 && (
            <span className="max-w-[6rem] truncate rounded-full bg-ink/5 px-1.5 py-0.5 text-[15px] text-ink-soft">
              #{book.tags[0]}
            </span>
          )}
        </div>
      </th>
      <td className="hidden px-3 py-2.5 text-ink-soft sm:table-cell">
        <Link
          to={authorPath(book.author)}
          className="block max-w-[10rem] truncate transition hover:text-seal hover:underline"
        >
          {formatAuthorName(book.author || "未知作者")}
        </Link>
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2.5 sm:table-cell">
        <div className="flex items-center gap-1.5">
          <RatingStars rating={book.rating} />
          <span className="text-[16.5px] tabular-nums text-ink-soft">
            {book.rating > 0 ? book.rating : "—"}
          </span>
        </div>
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft sm:table-cell">
        {book.pageCount} 页
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft sm:table-cell">
        {formatDate(book.addedAt)}
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2.5 text-xs tabular-nums text-ink-soft sm:table-cell">
        {formatBytes(book.size)}
      </td>
      <td className="px-2 py-2.5 text-right">
        <button
          type="button"
          onClick={() => onEdit(book)}
          aria-label={`编辑 ${label} 的元数据`}
          title="编辑元数据"
          className="rounded-md p-2.5 text-ink-soft opacity-100 transition hover:bg-ink/10 hover:text-ink focus-visible:opacity-100 focus-visible:ring-1 focus-visible:ring-seal/50 sm:p-1.5 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 sm:focus-visible:opacity-100"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 20h9" />
            <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
          </svg>
        </button>
      </td>
    </tr>
  )
}

function GroupSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="flex items-center justify-between px-1.5 pb-2">
        <div className="h-3 w-32 rounded bg-paper-deep" />
        <div className="h-6 w-16 rounded-full bg-paper-deep" />
      </div>
      <div className="divide-y divide-ink/10">
        {Array.from({ length: 5 }, (_, index) => (
          <div key={index} className="flex items-center gap-3 px-1.5 py-3">
            <div className="h-7 w-7 rounded-full bg-paper-deep/70" />
            <div className="h-3.5 w-24 rounded bg-paper-deep" />
            <div className="hidden items-center gap-1 sm:flex">
              {Array.from({ length: 4 }, (_, cover) => (
                <div key={cover} className="aspect-[182/257] w-7 rounded-[3px] bg-paper-deep/80" />
              ))}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <div className="h-3 w-8 rounded bg-paper-deep/70" />
              <div className="h-5 w-12 rounded-full bg-paper-deep/80" />
              <div className="h-5 w-14 rounded-full bg-paper-deep/60" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function GridSkeleton() {  return (
    <div className="grid grid-cols-2 gap-x-3.5 gap-y-[18px] sm:grid-cols-3 sm:gap-x-[22px] sm:gap-y-[30px] md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
      {Array.from({ length: GRID_SKELETON_COUNT }, (_, index) => (
        <div key={index} className="space-y-2.5">
          <div className="aspect-[182/257] animate-pulse rounded-[10px] bg-paper-deep" />
          <div className="h-3 w-4/5 animate-pulse rounded bg-paper-deep" />
          <div className="h-2.5 w-1/2 animate-pulse rounded bg-paper-deep/70" />
        </div>
      ))}
    </div>
  )
}

function ListSkeleton() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-ink/15 bg-paper-deep/80">
      <div className="flex animate-pulse items-center gap-4 border-b border-ink/15 px-3 py-3">
        <div className="h-3 w-24 rounded bg-paper-deep" />
        <div className="h-3 w-20 rounded bg-paper-deep/80" />
        <div className="h-3 w-20 rounded bg-paper-deep/80" />
        <div className="h-3 w-16 rounded bg-paper-deep/60" />
      </div>
      {Array.from({ length: LIST_SKELETON_COUNT }, (_, index) => (
        <div
          key={index}
          className="flex animate-pulse items-center gap-4 border-b border-ink/15 px-3 py-3 last:border-0"
        >
          <div className="h-12 w-[34px] rounded bg-paper-deep" />
          <div className="h-3.5 w-1/4 rounded bg-paper-deep/80" />
          <div className="h-3 w-1/6 rounded bg-paper-deep/60" />
          <div className="h-3 w-1/5 rounded bg-paper-deep/50" />
        </div>
      ))}
    </div>
  )
}
