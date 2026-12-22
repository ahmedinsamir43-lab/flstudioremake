import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative URLs, so the same build runs from a web server and inside Tauri or Electron.
  base: './',
  // One bundle of about 190 kB gzipped. Later editors are split off with React.lazy.
  build: { chunkSizeWarningLimit: 800 },
  plugins: [react(), tailwindcss()],
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
})
