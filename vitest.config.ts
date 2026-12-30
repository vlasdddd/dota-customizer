import { defineConfig } from 'vitest/config'

// Тесты каталога и установки собирают каталог из VPK установленной Dota 2 в beforeAll:
// при параллельном запуске нескольких таких файлов сборка может занять больше 10 секунд.
export default defineConfig({
  test: {
    hookTimeout: 120000,
    testTimeout: 120000
  }
})
