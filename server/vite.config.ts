import { defineConfig } from 'vite'

// Baut den Sync-Dienst zu einer einzelnen Datei, die ohne node_modules läuft
export default defineConfig({
  build: {
    ssr: 'server/src/main.ts',
    outDir: 'server/dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    rollupOptions: { output: { entryFileNames: 'sync-server.mjs', format: 'es' } }
  },
  ssr: { noExternal: true }
})
