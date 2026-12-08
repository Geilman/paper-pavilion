import type { AllBooksView } from "./prefs"

export type BooksOutletContext = {
  view: AllBooksView
  query: string
  setQuery: (query: string) => void
}
