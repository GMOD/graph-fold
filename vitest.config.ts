import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // the 5 s default is under what a test of many graphs takes on a busy machine
    testTimeout: 60_000,
    exclude: [...configDefaults.exclude, '**/.claude/**'],
  },
})
