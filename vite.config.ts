import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { target: 'chrome90' },
  test: { include: ['test/**/*.test.ts'] },
})
