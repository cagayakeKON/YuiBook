import { styled } from '@mui/material/styles'
import { useId } from 'react'
import { role } from '../../theme/index.ts'

const Landscape = styled('svg')({
  '--art-sky1': `light-dark(color-mix(in srgb, ${role('primary-container')} 85%, #d6cff6), color-mix(in srgb, ${role('hero')} 88%, #1e1c42))`,
  '--art-sky2': `light-dark(color-mix(in srgb, ${role('accent')} 26%, #ffe3d6), color-mix(in srgb, ${role('primary')} 42%, ${role('hero')}))`,
  '--art-sea': `light-dark(color-mix(in srgb, ${role('primary')} 34%, ${role('primary-container')}), color-mix(in srgb, ${role('hero')} 76%, #2a2852))`,
  '--art-veil': role('primary-container'),
  '--art-sun1': `light-dark(color-mix(in srgb, ${role('accent')} 65%, #ffad78), #fffbd6)`,
  '--art-sun2': `light-dark(color-mix(in srgb, ${role('accent')} 55%, #ff637c), color-mix(in srgb, ${role('primary')} 45%, #f5e6ff))`,
  '--art-glow': `light-dark(color-mix(in srgb, ${role('accent')} 40%, #ffe8b6), color-mix(in srgb, ${role('primary')} 65%, #ada2ff))`,
  '--art-lake1': `light-dark(color-mix(in srgb, ${role('accent')} 22%, #e6bad1), color-mix(in srgb, ${role('primary')} 38%, ${role('hero-2')}))`,
  '--art-lake2': `light-dark(color-mix(in srgb, ${role('primary')} 48%, ${role('primary-container')}), color-mix(in srgb, ${role('hero')} 92%, #1d1a3d))`,
  '--art-hill1': `light-dark(color-mix(in srgb, ${role('primary')} 34%, ${role('paper')}), color-mix(in srgb, ${role('primary')} 34%, ${role('hero')}))`,
  '--art-hill2': `light-dark(color-mix(in srgb, ${role('primary')} 52%, ${role('paper')}), color-mix(in srgb, ${role('hero-2')} 76%, ${role('hero')}))`,
  '--art-hill3': `light-dark(color-mix(in srgb, ${role('primary')} 72%, ${role('hero')}), color-mix(in srgb, ${role('hero')} 90%, #161430))`,
  '--art-near': `light-dark(${role('hero')}, color-mix(in srgb, ${role('hero')} 65%, #0d0c1e))`,
  '--art-shine': `light-dark(#fff0d3, #efe0ff)`,
  '--art-birds': `light-dark(${role('hero')}, transparent)`,
  '--art-stars': `light-dark(transparent, #fff5db)`,
})

export function LandscapeArt() {
  const id = useId().replace(/:/g, '')
  return (
    <Landscape aria-hidden="true" viewBox="0 0 362 129" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`${id}d`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop stopColor="var(--art-sky1)" />
          <stop offset=".62" stopColor="var(--art-sky2)" />
          <stop offset="1" stopColor="var(--art-sea)" />
        </linearGradient>
        <linearGradient id={`${id}f`}>
          <stop stopColor="var(--art-veil)" />
          <stop offset=".42" stopColor="var(--art-veil)" stopOpacity=".96" />
          <stop offset=".64" stopColor="var(--art-veil)" stopOpacity=".52" />
          <stop offset=".84" stopColor="var(--art-veil)" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--art-lake1)" />
          <stop offset="1" stopColor="var(--art-lake2)" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="var(--art-sun1)" />
          <stop offset="1" stopColor="var(--art-sun2)" />
        </linearGradient>
        <radialGradient id={`${id}g`}>
          <stop stopColor="var(--art-glow)" stopOpacity=".75" />
          <stop offset="1" stopColor="var(--art-glow)" stopOpacity="0" />
        </radialGradient>
        <path id={`${id}p`} d="M0 1l-1-8-6 1 4-5-3 1 4-5-3 1 4-6-2 1 3-10 4 10-3-1 4 7-3-1 4 5-3-1 5 6-7-2v8Z" />
      </defs>
      <path fill={`url(#${id}d)`} d="M0 0H362V129H0Z" />
      <ellipse cx="275" cy="61" rx="101" ry="78" fill={`url(#${id}g)`} />
      <g fill="var(--art-stars)">
        <circle cx="210" cy="32" r="1" />
        <circle cx="231" cy="12" r=".9" />
        <circle cx="340" cy="41" r="1.1" />
        <circle cx="309" cy="27" r="1.1" />
        <circle cx="187" cy="15" r="1.1" />
        <circle cx="326" cy="12" r=".8" />
        <circle cx="246" cy="26" r=".7" />
        <circle cx="221" cy="57" r=".7" />
        <path d="M318 33l1 3.4 3 1-3 1-1 3.4-1-3.4-3-1 3-1Z" />
      </g>
      <circle cx="275" cy="54" r="24" fill={`url(#${id}s)`} />
      <path d="M0 71Q82 41 132 58T210 73Q229 62 249 70T287 73Q317 58 334 65L362 52V129H0Z" fill="var(--art-hill1)" />
      <path d="M20 68Q114 40 201 75Q215 80 254 83H319L362 70V121H20Z" fill="var(--art-hill2)" />
      <path d="M278 85Q307 79 331 62T362 50V111H278Z" fill="var(--art-hill3)" />
      <path fill={`url(#${id}w)`} d="M0 83H362V129H0Z" />
      <g stroke="var(--art-shine)" strokeWidth="1.4" strokeLinecap="round">
        <path d="M253 85h41m-36 2.7h27m5 0h9m-30 3h18m-29 0h6m3 3h15m6 0h4m-30 3h19m-11 3h12m5 0h3m-24 4h9m4 0h6m-13 3h3m0 4h9m-12 6h4" />
      </g>
      <path opacity=".65" stroke="var(--art-hill2)" strokeLinecap="round" d="M178 88h58m5 0h9m-24 7h28m40-4h40m-27 5h34m-124 13h37m29 3h15m-46 8h28" />
      <path fill="var(--art-hill3)" d="M0 71L173 82 223 96 244 100 203 102 259 129H0Z" />
      <path fill="var(--art-near)" d="M362 76Q340 82 325 92L310 95 336 97Q324 99 321 103L337 104Q318 106 308 114L290 119 314 120 286 129H362Z" />
      <g fill="var(--art-near)">
        <use href={`#${id}p`} transform="translate(347 86) scale(1.12 1.5)" />
        <use href={`#${id}p`} transform="translate(336 89) scale(.76 1.04)" />
        <use href={`#${id}p`} transform="translate(358 82) scale(.8 1.19)" />
        <use href={`#${id}p`} transform="translate(329 92) scale(.48 .68)" />
      </g>
      <path fill={`url(#${id}f)`} d="M0 0H362V129H0Z" />
      <path stroke="var(--art-birds)" strokeWidth="1.35" strokeLinecap="round" fill="none" d="M212 43q5-1 8 4 2-6 8-7m-32-9q4 0 6 3 1-4 5-5" />
    </Landscape>
  )
}
