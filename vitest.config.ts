import { defineConfig } from 'vitest/config'
import { resolve } from 'path'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    coverage: {
      reporter: ['text', 'json', 'html'],
    },
  },
  resolve: {
    alias: {
      '@core': resolve(__dirname, 'core'),
      '@electron': resolve(__dirname, 'electron'),
      '~': resolve(__dirname, 'src'),
    },
  },
})
