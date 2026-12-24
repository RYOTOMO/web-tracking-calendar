import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // 本地开发时把 /api 反代到本机调试端口（与生产 nginx 行为一致，保留 /api 前缀）。
    // 不改写 Host，确保后端基于 Origin/Host 主机名的 CSRF 校验能通过。
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8081',
      },
    },
  },
})
