// Der Rechenteil von pdf.js bringt keine Typen mit; gebraucht wird nur das Modul selbst (siehe pdf.ts)
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs' {
  export const WorkerMessageHandler: unknown
}
