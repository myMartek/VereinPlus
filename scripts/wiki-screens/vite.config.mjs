// Vorschau der Desktop-Oberfläche mit erfundenen Daten: npm run wiki:preview  (http://localhost:5224)
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const here = path.dirname(fileURLToPath(import.meta.url))
const repo = path.resolve(here, '../..')

export default {
  root: here,
  server: { port: 5224, strictPort: true, fs: { allow: [repo] } },
  esbuild: { jsx: 'automatic' },
  resolve: { dedupe: ['react', 'react-dom'] },
  cacheDir: path.join(here, '.cache/vite'),
  plugins: [
    {
      name: 'renderer-entry',
      transformIndexHtml: (html) => html.replace('%RENDERER%', '/@fs' + path.join(repo, 'src/renderer/src/main.tsx'))
    }
  ]
}
