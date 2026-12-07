/** Was der gemeinsame Code von Electron braucht, in der iOS-App: Pfade, Version und Netzabrufe über fetch der App */
declare const __APP_VERSION__: string

export const app = {
  isPackaged: true,
  getVersion: () => __APP_VERSION__,
  getPath: (name: string) => `/${name}`
}

export const net = { fetch: (url: string, init?: RequestInit) => fetch(url, init) }
export const shell = {}
export const dialog = {}
export default { app, net, shell, dialog }
