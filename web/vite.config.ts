/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Общая логика (shared/) лежит рядом с web/ и functions/ — подключаем её как @shared
const shared = fileURLToPath(new URL('../shared', import.meta.url));

export default defineConfig({
  plugins: [react()],
  // .env с VITE_FIREBASE_* лежит в корне проекта
  envDir: '..',
  resolve: { alias: { '@shared': shared } },
  server: { port: 5180, fs: { allow: ['..'] } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: './src/setupTests.ts',
    include: ['src/**/*.test.{ts,tsx}', '../shared/**/*.test.ts'],
  },
});
