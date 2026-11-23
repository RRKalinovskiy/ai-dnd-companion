import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  // Component mount tests render TSX in the node environment; use the same
  // automatic JSX runtime as the web tsconfig instead of classic `React.*`.
  esbuild: {
    jsx: 'automatic',
    jsxImportSource: 'react'
  },
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@core': resolve('src/core'),
      '@storage': resolve('src/storage'),
      '@ai': resolve('src/ai'),
      '@content': resolve('src/content')
    }
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    passWithNoTests: true
  }
})
