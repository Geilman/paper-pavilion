import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom"
import AuthGate from "./components/AuthGate"
import Layout from "./components/Layout"
import AllBooks from "./pages/AllBooks"
import AuthorDetail from "./pages/AuthorDetail"
import BookDetail from "./pages/BookDetail"
import Reader from "./pages/Reader"
import Settings from "./pages/Settings"
import { appBasePath } from "./lib/base"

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
      <p className="font-display text-5xl tracking-widest text-ink-soft/50">404</p>
      <p className="mt-4 text-sm text-ink-soft">页面不存在</p>
      <Link
        to="/"
        className="mt-6 inline-block rounded-full bg-seal px-5 py-2 text-sm font-medium text-[#0e0e10] transition hover:opacity-90"
      >
        回到书库
      </Link>
    </div>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={appBasePath()}>
        <AuthGate>
          <Routes>
          <Route path="books/:id/read" element={<Reader />} />
          <Route element={<Layout />}>
            <Route index element={<AllBooks />} />
            <Route path="books" element={<Navigate to="/" replace />} />
            <Route path="books/:id" element={<BookDetail />} />
            <Route path="authors/:name" element={<AuthorDetail />} />
            <Route path="settings" element={<Settings />} />
            <Route path="*" element={<NotFound />} />
          </Route>
          </Routes>
        </AuthGate>
      </BrowserRouter>
    </QueryClientProvider>
  )
}
