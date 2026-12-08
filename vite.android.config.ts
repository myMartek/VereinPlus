import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const version = JSON.parse(readFileSync(here('./package.json'), 'utf8')).version

// Baut die Android-App: Oberfläche der Desktop-App plus Engine der iOS-App als Web-Seite in den Assets der App.
// Node und Electron ersetzen dieselben Stellvertreter wie in der iOS-Engine (vite.engine.config.ts).
export default defineConfig({
  root: here('./android/web'),
  base: './',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version), 'process.env.NODE_ENV': '"production"' },
  resolve: {
    alias: [
      { find: /^electron$/, replacement: here('./src/engine/electron.ts') },
      { find: /^node:fs$/, replacement: here('./src/engine/shims/fs.ts') },
      { find: /^node:path$/, replacement: 'path-browserify' },
      { find: /^node:crypto$/, replacement: here('./src/engine/shims/crypto.ts') }
    ]
  },
  build: {
    outDir: here('./android/app/src/main/assets/web'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    reportCompressedSize: false
  }
})
