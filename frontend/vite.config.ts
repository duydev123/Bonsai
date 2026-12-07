import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
// Dùng Vite với plugin React để xử lý TSX và plugin Tailwind CSS để dựng kiểu giao diện.
export default defineConfig({
  plugins: [react(), tailwindcss()],
})
