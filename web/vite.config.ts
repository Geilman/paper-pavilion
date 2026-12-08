import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

export default defineConfig({
  // Relative asset URLs plus the runtime <base href> let the same build run at
  // / or under any BASE_PATH.
  base: "./",
  plugins: [react(), tailwindcss()],
  build: { outDir: "../internal/webui/dist", emptyOutDir: true },
  server: { proxy: { "/api": "http://localhost:8080" } },
})
