import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
// #546：代理目标可被 API_PORT 覆盖（dev.py 按线隔离端口时透传）；缺省仍指本地默认 8100。
const apiTarget = process.env.API_PORT ? `http://127.0.0.1:${process.env.API_PORT}` : 'http://127.0.0.1:8100'
export default defineConfig({ plugins: [react()], server: { port: 5173, proxy: { '/api/v2': apiTarget } }, test: { environment: 'jsdom', setupFiles: ['./src/setupTests.ts'], css: true, exclude: ['**/node_modules/**', '**/dist/**', '**/e2e/**'] } })
