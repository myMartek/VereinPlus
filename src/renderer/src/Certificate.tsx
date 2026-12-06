import type { ReactNode } from 'react'

/** Inhalt einer Urkunde; jeder Text ist vor dem Export änderbar. */
export interface CertData {
  id: string
  /** Zeile über dem Titel, in der Regel der Vereinsname */
  verein: string
  titel: string
  einleitung: string
  name: string
  /** Große Zahl im Kreis, leer lässt den Kreis weg */
  zahl: string
  einheit: string
  anlass: string
  text: string
  ortDatum: string
  name1: string
  rolle1: string
  name2: string
  rolle2: string
}

const BASE = (
  <>
    <path d="M10.5 41.2h19l-2.2-4.2H12.7z" />
    <path d="M7 47h26v-3.2c0-.9-.7-1.6-1.6-1.6H8.6C7.7 42.2 7 42.9 7 43.8z" />
  </>
)

/** Schlichte Figuren-Silhouetten, eigens für die Urkunde gezeichnet (Kasten 40 × 48) */
const PIECES: Record<string, ReactNode> = {
  rook: (
    <>
      <path d="M9.5 6h5v3.6h3.2V6h4.6v3.6h3.2V6h5v9.2h-21z" />
      <path d="M12 16.6h16l-1.2 3.6H13.2z" />
      <path d="M13.6 21.4h12.8l1.6 15.2H12z" />
    </>
  ),
  knight: (
    <>
      <path d="M12.4 36.6c.2-6 3.2-9.2 6-12.4-2.6.8-4.6 2.8-7 2.6-2.2-.2-3.4-2.4-2.4-4.6l6.2-9.2-.8-6.6 5 3.6c7.6 1 12.2 7.4 12.2 15.6 0 4.2-.8 8-2.2 11z" />
      <circle cx="17.2" cy="15.6" r="1.25" fill="#fff" />
      <path d="M9.8 23.2l1.6 1" stroke="#fff" strokeWidth="1" strokeLinecap="round" />
    </>
  ),
  bishop: (
    <>
      <circle cx="20" cy="4.6" r="2.3" />
      <path d="M20 7.4c6.8 4.4 8.4 12.8 4.2 18.4h-8.4C11.6 20.2 13.2 11.8 20 7.4z" />
      <path d="M22.6 11.6l-4.4 7.2" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M12.6 27.9c0-1.1.9-2 2-2h10.8c1.1 0 2 .9 2 2s-.9 2-2 2H14.6c-1.1 0-2-.9-2-2z" />
      <path d="M15.6 30.6h8.8c.2 2.6 1.4 4.6 3 6H12.6c1.6-1.4 2.8-3.4 3-6z" />
    </>
  ),
  queen: (
    <>
      <circle cx="7.6" cy="10.6" r="2.2" />
      <circle cx="14" cy="7.4" r="2.2" />
      <circle cx="20" cy="6" r="2.3" />
      <circle cx="26" cy="7.4" r="2.2" />
      <circle cx="32.4" cy="10.6" r="2.2" />
      <path d="M7.8 13l4.8 12.2h14.8L32.2 13l-5.6 7-.6-10-6 9.6-6-9.6-.6 10z" />
      <path d="M11.8 27.7c0-1 .8-1.8 1.8-1.8h12.8c1 0 1.8.8 1.8 1.8s-.8 1.8-1.8 1.8H13.6c-1 0-1.8-.8-1.8-1.8z" />
      <path d="M14.4 30.3h11.2c.2 2.6 1.3 4.8 2.6 6.3H11.8c1.3-1.5 2.4-3.7 2.6-6.3z" />
    </>
  ),
  king: (
    <>
      <path d="M18.6 1h2.8v3.2h3.4v2.8h-3.4v4h-2.8V7h-3.4V4.2h3.4z" />
      <path d="M10 15.4c0-2.2 4.4-4 10-4s10 1.8 10 4c0 3.4-1.6 6.8-3.6 9.8H13.6c-2-3-3.6-6.4-3.6-9.8z" />
      <path d="M11.8 27.7c0-1 .8-1.8 1.8-1.8h12.8c1 0 1.8.8 1.8 1.8s-.8 1.8-1.8 1.8H13.6c-1 0-1.8-.8-1.8-1.8z" />
      <path d="M14.4 30.3h11.2c.2 2.6 1.3 4.8 2.6 6.3H11.8c1.3-1.5 2.4-3.7 2.6-6.3z" />
    </>
  )
}

const BACK_RANK = ['rook', 'knight', 'bishop', 'queen', 'king', 'bishop', 'knight', 'rook']

const DARK_SQUARES = Array.from({ length: 64 }, (_, i) => ({ x: i % 8, y: Math.floor(i / 8) })).filter(
  (s) => (s.x + s.y) % 2 === 1
)

/** Eine Urkunde im Format A4 hochkant. */
export function Certificate({ data, logo }: { data: CertData; logo: string }) {
  const long = data.titel.length > 14
  return (
    <div className="urk">
      <div className="urk-frame">
        <div className="urk-inner">
          <svg className="urk-board" viewBox="0 0 8 8" fill="currentColor" aria-hidden>
            {DARK_SQUARES.map((s) => (
              <rect key={`${s.x}-${s.y}`} x={s.x} y={s.y} width="1" height="1" />
            ))}
            <rect x="0" y="0" width="8" height="8" fill="none" stroke="currentColor" strokeWidth=".06" />
          </svg>
          <div className="urk-band top" />
          <div className="urk-band bottom" />
          {logo ? <img className="urk-logo" src={logo} alt="" /> : <div className="urk-logo-gap" />}
          <div className="urk-kicker">{data.verein}</div>
          <h1 className={'urk-title' + (long ? ' long' : '')}>{data.titel}</h1>
          <div className="urk-row" aria-hidden>
            {BACK_RANK.map((piece, i) => (
              <svg key={i} className="urk-piece" viewBox="0 0 40 48" fill="currentColor">
                {PIECES[piece]}
                {BASE}
              </svg>
            ))}
          </div>
          <div className="urk-lead">{data.einleitung}</div>
          <div className="urk-name">{data.name}</div>
          {data.zahl && (
            <div className="urk-medal">
              <b>{data.zahl}</b>
              <span>{data.einheit}</span>
            </div>
          )}
          <div className="urk-reason">{data.anlass}</div>
          <div className="urk-text">{data.text}</div>
          <div className="urk-foot">
            <div className="urk-place">{data.ortDatum}</div>
            <div className="urk-signs">
              {[
                [data.name1, data.rolle1],
                [data.name2, data.rolle2]
              ]
                .filter(([name, role]) => name || role)
                .map(([name, role], i) => (
                  <div className="urk-sign" key={i}>
                    {name || ' '}
                    <small>{role}</small>
                  </div>
                ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
