import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter, Link, Route, Routes } from "react-router-dom"
import Layout from "./components/Layout"
import AllBooks from "./pages/AllBooks"
import AuthorPage from "./pages/AuthorPage"
import BookDetail from "./pages/BookDetail"
import Bookshelf from "./pages/Bookshelf"
import Reader from "./pages/Reader"
import Settings from "./pages/Settings"

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

function NotFound() {
  return (
    <div className="py-24 text-center">
      <p className="font-serif text-5xl tracking-widest text-ink-soft/50">404</p>
      <p className="mt-4 text-sm text-ink-soft">页面不存在</p>
      <Link
        to="/"
        className="mt-6 inline-block rounded-full bg-ink px-5 py-2 text-sm text-paper transition hover:opacity-85"
      >
        回到书架
      </Link>
    </div>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="books/:id/read" element={<Reader />} />
          <Route element={<Layout />}>
            <Route index element={<Bookshelf />} />
            <Route path="books" element={<AllBooks />} />
            <Route path="books/:id" element={<BookDetail />} />
            <Route path="authors/:name" element={<AuthorPage />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
