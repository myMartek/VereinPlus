import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url))
const version = JSON.parse(readFileSync(here('./package.json'), 'utf8')).version

// Baut die Engine der iOS-App: eine einzige Skriptdatei für JavaScriptCore, ohne Oberfläche.
// Der gemeinsame Code aus src/main läuft mit; Node und Electron ersetzen kleine Stellvertreter aus src/engine.
export default defineConfig({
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
    lib: { entry: here('./src/engine/main.ts'), formats: ['iife'], name: 'SchachvereinEngine', fileName: () => 'engine.js' },
    outDir: here('./ios/Schachverein/Resources/Engine'),
    emptyOutDir: true,
    target: 'es2022',
    minify: true,
    sourcemap: false,
    reportCompressedSize: false
  }
})
