import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'

export default defineConfig({
  main: {
    build: {
      // Bibliotheken (xlsx, fflate, chess.js) gehören in das Bündel; die App liefert keinen node_modules-Ordner mit
      externalizeDeps: false,
      rolldownOptions: {
        // boot.js startet die App: den eingebauten Code oder ein neueres Code-Update aus dem Benutzerordner
        input: { boot: 'src/main/boot.ts', index: 'src/main/index.ts' }
      }
    }
  },
  preload: {
    build: { externalizeDeps: false }
  },
  renderer: {
    plugins: [react()]
  }
})
