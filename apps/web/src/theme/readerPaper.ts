import type { CSSProperties } from 'react'
import { role } from './roles.ts'

/** 纸面和预览共用。跟随主题时直接继承应用的颜色，切书取色也能即时生效。 */
export const paperInk = {
  light: { backgroundColor: '#DCD7D1', color: '#000000' },
  dark: { backgroundColor: '#3A3A3A', color: '#CCCCCC' },
  theme: { backgroundColor: role('surface'), color: role('on-surface') },
  white: { backgroundColor: '#FFFFFF', color: '#000000' },
}

export function paperStyle(mode: keyof typeof paperInk): CSSProperties {
  if (mode === 'theme') return {}
  const night = mode === 'dark'
  const ink = paperInk[mode]
  return {
    colorScheme: night ? 'dark' : 'light',
    '--surface': ink.backgroundColor,
    '--paper': ink.backgroundColor,
    '--surface-container-low': ink.backgroundColor,
    '--surface-container': night ? '#484848' : mode === 'white' ? '#f3f4f4' : '#eae6e1',
    '--surface-container-high': night ? '#525252' : mode === 'white' ? '#e9eaea' : '#ede9e4',
    '--surface-container-highest': night ? '#595959' : mode === 'white' ? '#dfe6e4' : '#c6c1bb',
    '--outline': night ? '#adb7b5' : '#716961',
    '--error': night ? '#ffbab4' : '#8f1423',
    '--on-error': night ? '#54121b' : '#ffffff',
    '--secondary': night ? '#c4dfd6' : '#244e43',
    '--on-secondary-container': night ? '#e9f8ee' : '#1f3028',
    '--on-accent': night ? '#241600' : '#ffffff',
    '--noun-container': night ? '#244359' : '#b9d9f4',
    '--verb-container': night ? '#61283a' : '#f3c1c6',
    '--adjective-container': night ? '#394e31' : '#c5deba',
    '--adverb-container': night ? '#64411e' : '#f4d8b3',
    '--on-surface': ink.color,
    '--on-surface-variant': night ? '#C4C4C4' : '#47413D',
    '--outline-variant': night ? '#A1ABA9' : '#736A60',
    '--primary': night ? '#95DBD1' : '#125756',
    '--on-primary': night ? '#162D2B' : '#FFFFFF',
    '--accent': night ? '#EDC686' : '#8A580C',
    '--primary-container': night ? '#264D4D' : '#B3D1C8',
    '--on-primary-container': night ? '#E4F5F1' : '#0D3433',
    '--secondary-container': night ? '#494E49' : '#C7CDBE',
    '--noun': night ? '#ABD8FF' : '#164572',
    '--verb': night ? '#FFBDBF' : '#842138',
    // 和词表、标签里的形容词一样是绿色。偏黄一点，和选中用的青绿分得开
    '--adjective': night ? '#B8E0A0' : '#2A5A1E',
    '--adverb': night ? '#FFD596' : '#70400A',
  } as CSSProperties
}
