import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, readFileSync, existsSync } from 'fs'

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      {
        // En las pruebas locales, /api/escudo funciona igual que en Vercel (ver api/escudo.js)
        name: 'api-escudo-local',
        configureServer(server) {
          server.middlewares.use('/api/escudo', async (req, res) => {
            const { default: handler } = await server.ssrLoadModule('/api/escudo.js');
            const query = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
            const r = {
              setHeader: (k, v) => res.setHeader(k, v),
              status(c) { res.statusCode = c; return r; },
              send(d) { res.end(d); },
            };
            await handler({ query }, r);
          });
        },
      },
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
      // Modo de prueba con los emuladores de Firebase (?emulador, ver src/firebase.js):
      // la app les habla a través de este mismo servidor.
      proxy: {
        '/google.firestore.v1.Firestore': { target: 'http://127.0.0.1:8080', ws: true },
        '/identitytoolkit.googleapis.com': 'http://127.0.0.1:9099',
        '/securetoken.googleapis.com':     'http://127.0.0.1:9099',
        '/emulator':                       'http://127.0.0.1:9099',
        '/demo-ligas':                     'http://127.0.0.1:5001',
      },
    },
  }
})
