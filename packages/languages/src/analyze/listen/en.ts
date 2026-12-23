import type { Listener, Sounds } from './types.ts'

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = ' ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
const under100 = (n: number): string => (n < 20 ? (ONES[n] ?? '') : `${TENS[Math.floor(n / 10)]}${n % 10 ? ONES[n % 10] : ''}`)
const under1000 = (n: number): string => (n < 100 ? under100(n) : `${ONES[Math.floor(n / 100)]}hundred${n % 100 ? under100(n % 100) : ''}`)
/** 21 → twentyone，1865 → eighteensixtyfive，写成 1,865 就不是年份。电话号码这类太长的，一个一个念 */
export function sayNumber(written: string): string {
  const digits = written.replace(/\D/g, '')
  const n = Number(digits)
  if (digits.length > 6 || (digits.length > 1 && digits.startsWith('0'))) return [...digits].map((d) => ONES[Number(d)]).join('')
  if (n >= 1100 && n < 2000 && digits === written) return n % 100 ? `${under100(Math.floor(n / 100))}${n % 100 < 10 ? 'oh' : ''}${under100(n % 100)}` : `${under100(n / 100)}hundred`
  if (n < 1000) return under1000(n)
  return `${under1000(Math.floor(n / 1000))}thousand${n % 1000 ? under1000(n % 1000) : ''}`
}
const ORDINAL: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' }
/** 21st → twentyfirst */
function sayOrdinal(written: string): string {
  const said = sayNumber(written)
  const last = Object.keys(ORDINAL).find((w) => said.endsWith(w))
  if (last) return said.slice(0, -last.length) + ORDINAL[last]
  return said.endsWith('y') ? `${said.slice(0, -1)}ieth` : `${said}th`
}
/** 写的是缩写，念的是全的 */
const FULL: Record<string, string> = { mr: 'mister', mrs: 'missus', dr: 'doctor', st: 'saint', vs: 'versus', etc: 'etcetera' }

/** 只留字母。空格、标点、撇号都不念 */
function letters(text: string): Sounds {
  let out = ''
  const from: number[] = []
  for (const m of text.matchAll(/\d+(?:,\d{3})*(st|nd|rd|th)?(?![a-z])|\d+|(?:\p{L}|(?<=\p{L})['’](?=\p{L}))+|&/giu)) {
    const [word, ordinal] = m
    const lower = word
      .normalize('NFD')
      .replace(/[\p{M}'’]/gu, '')
      .toLowerCase()
    const digits = /^[\d,]+/.exec(word)?.[0]
    const said = digits ? (ordinal ? sayOrdinal(digits) : sayNumber(digits)) : word === '&' ? 'and' : (FULL[lower] ?? lower)
    for (let i = 0; i < said.length; i++) {
      out += said[i]
      from.push(m.index + Math.floor((i * word.length) / said.length))
    }
  }
  return { text: out, from }
}
export const listenEnglish = (): Listener => ({
  // 英语一个音节要两三个字母，所以比日语长一倍
  anchor: 24,
  enough: 12,
  learn() {},
  read: ({ text }) => letters(text),
  hear: letters,
})
