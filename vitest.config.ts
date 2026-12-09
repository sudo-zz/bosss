import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.mjs', 'desk/src/**/*.test.ts'],
    environment: 'node',
    // desk 用 @/ 别名，解析到 desk/src
    alias: { '@': new URL('./desk/src/', import.meta.url).pathname },
    globals: false,
  },
});
