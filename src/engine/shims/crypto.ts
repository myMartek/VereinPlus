/** Kryptografie für die iOS-App: zufällige IDs vom Browser, Prüfsummen nur zum Erkennen von Änderungen */

export function randomUUID(): string {
  return crypto.randomUUID()
}

export function randomBytes(n: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(n))
}

/** 64-Bit-Prüfsumme (cyrb53, zweimal mit verschiedenem Startwert); genügt, um Änderungen zu erkennen */
function cyrb(text: string, seed: number): string {
  let h1 = 0xdeadbeef ^ seed
  let h2 = 0x41c6ce57 ^ seed
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

export function createHash(_algorithm: string) {
  let text = ''
  const api = {
    update(data: string | Uint8Array) {
      text += typeof data === 'string' ? data : new TextDecoder().decode(data)
      return api
    },
    digest(_encoding?: string) {
      return cyrb(text, 1) + cyrb(text, 2)
    }
  }
  return api
}

export default { randomUUID, randomBytes, createHash }
