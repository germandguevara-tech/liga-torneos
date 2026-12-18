import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, readFileSync, existsSync } from 'fs'

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      {
        name: 'inject-sw-version',
        closeBundle() {
          const swPath = 'dist/sw.js';
          if (existsSync(swPath)) {
            const content = readFileSync(swPath, 'utf-8');
            writeFileSync(swPath, content.replace("'__BUILD_TIME__'", Date.now().toString()));
          }
        },
      },
    ],
    server: {
      hmr: { port: 5173 },
    },
  }
})
