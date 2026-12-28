import { styled } from '@mui/material/styles'

const PATHS = {
  updates: 'M20 11a8 8 0 1 0-1.9 6.3M20 5v6h-6',
  link: 'M10 13a4 4 0 0 0 6 .4l4-4a4 4 0 0 0-5.7-5.7L12 6M14 11a4 4 0 0 0-6-.4l-4 4a4 4 0 0 0 5.7 5.7L12 18',
  cloud: 'M7 19a5 5 0 1 1-.4-10 6 6 0 0 1 11.7 1.1A4.5 4.5 0 0 1 17 19H7Z',
  contrast: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 2.5v19M15 4v16M18 5.4v13.2',
  globe: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM2.5 12h19M12 2.5c5.5 5.3 5.5 13.7 0 19-5.5-5.3-5.5-13.7 0-19Z',
  palette: 'M12 3C7 3 3 7 3 12s4 9 9 9c1.2 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.3c2 0 3.7-1.6 3.7-3.6C21 6.5 17 3 12 3ZM7.5 11.5h.01M9.5 7.5h.01M14.5 7.5h.01M16.5 11h.01',
  language: 'M2 5h12M7 2v3m4.5 0C10 11 7 14 2.5 16M5 8c1 3 3 5 6 6.5M12 21l4.5-12 4.7 12M13.5 17h6',
  book: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14M6 9h3M6 12h2',
  person: 'M4 21a8 8 0 0 1 16 0M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
  models: 'M11 5Q12 13 20 14Q12 15 11 23Q10 15 2 14Q10 13 11 5ZM19 2V8M16 5H22M5 3V7M3 5H7',
  key: 'M15 15a6 6 0 1 0-6-6 6 6 0 0 0 6 6Zm-4.5-1.5-8 8m3-3 2 2m.8-4.8 2 2M16.5 7.5h.01',
  usage: 'M3 20h18M6 16v-6m6 6V4m6 12V8',
  logs: 'M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 3v5h5M8.5 12h7m-7 4h5',
  store: 'M3 4h18v5H3zM5 9v10q0 1 1 1h12q1 0 1-1V9m-9 4h4',
  voice: 'M3 9v6h4l5 4V5L7 9H3ZM16 9a4.5 4.5 0 0 1 0 6m3-9a9 9 0 0 1 0 12',
  align: 'M3 10v4m4-8v12m5-15v18m5-14v10m4-7v4',
  ask: 'M4.5 4h15q2 0 2 2v10q0 2-2 2h-8l-5 4v-4h-2q-2 0-2-2V6q0-2 2-2ZM10 9a2 2 0 1 1 3 1.7q-1 .5-1 1.3m0 2h.01',
  right: 'm9 5 7 7-7 7',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  ok: 'm4 12 5 5L20 6',
  back: 'M20 12H4m7-7-7 7 7 7',
  close: 'm6 6 12 12M18 6 6 18',
  install: 'M12 3.8v9.4M8.5 9.8 12 13.3l3.5-3.5M5.5 14.5v3.2a2.3 2.3 0 0 0 2.3 2.3h8.4a2.3 2.3 0 0 0 2.3-2.3v-3.2',
} as const

export type PhoneIconName = keyof typeof PATHS

const Svg = styled('svg')({
  width: 21,
  height: 21,
  flex: 'none',
  display: 'block',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
})

export function PhoneIcon({ name, size, className }: { name: PhoneIconName; size?: number; className?: string }) {
  return (
    <Svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className={className} {...(size ? { style: { width: size, height: size } } : {})}>
      <path d={PATHS[name]} />
    </Svg>
  )
}
