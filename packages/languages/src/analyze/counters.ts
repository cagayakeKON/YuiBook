/** 数字后面接量词时的读法。词典只会一个字一个字地读：一人 いちにん、一匹 いちひき */
const DIGITS: Record<string, string> = Object.fromEntries(
  '〇一二三四五六七八九十'.split('').flatMap((c, i) =>
    i < 10
      ? [
          [c, String(i)],
          [String(i), String(i)],
          [String.fromCharCode(0xff10 + i), String(i)],
        ]
      : [[c, '10']],
  ),
)
const PLAIN: Record<string, string> = { 1: 'いち', 2: 'に', 3: 'さん', 4: 'よん', 5: 'ご', 6: 'ろく', 7: 'なな', 8: 'はち', 9: 'きゅう', 10: 'じゅう' }

const WHOLE: Record<string, string[]> = {
  人: ['ひとり', 'ふたり', 'さんにん', 'よにん', 'ごにん', 'ろくにん', 'しちにん', 'はちにん', 'きゅうにん', 'じゅうにん'],
  日: ['いちにち', 'ふつか', 'みっか', 'よっか', 'いつか', 'むいか', 'なのか', 'ようか', 'ここのか', 'とおか'],
  つ: ['ひとつ', 'ふたつ', 'みっつ', 'よっつ', 'いつつ', 'むっつ', 'ななつ', 'やっつ', 'ここのつ', 'とお'],
}
const SPECIAL: Record<string, Record<string, string>> = { 時: { 4: 'よ', 7: 'しち', 9: 'く' }, 月: { 4: 'し', 7: 'しち', 9: 'く' }, 年: { 4: 'よ' }, 円: { 4: 'よ' } }
/** 三本 さんぼん、三階 さんがい */
const AFTER_THREE: Record<string, string> = { 本: 'ぼん', 匹: 'びき', 杯: 'ばい', 階: 'がい', 分: 'ぷん', 百: 'びゃく', 千: 'ぜん' }
const HARD: Record<string, string> = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' }

/** digits 是量词前面最后一位数字，more 表示前面还有别的数字 */
export function countReading(digits: string, counter: string, reading: string): string | null {
  const last = [...digits].at(-1) ?? ''
  const n = DIGITS[last]
  if (!n || n === '0') return null
  const alone = [...digits].length === 1
  const whole = alone ? WHOLE[counter]?.[Number(n) - 1] : undefined
  if (whole) return whole
  if (counter === '人' && n === '4') return 'よにん'
  if (n === '3' && AFTER_THREE[counter]) return PLAIN[3] + AFTER_THREE[counter]
  const special = SPECIAL[counter]?.[n]
  if (special) return special + reading
  const row = reading[0] ?? ''
  const h = 'はひふへほ'.includes(row)
  const hard = h ? (HARD[row] ?? '') + reading.slice(1) : reading
  const k = 'かきくけこ'.includes(row)
  const st = 'さしすせそたちつてと'.includes(row)
  if ((n === '1' || n === '8' || n === '10') && (h || k || st)) return `${{ 1: 'いっ', 8: 'はっ', 10: 'じゅっ' }[n]}${hard}`
  if (n === '6' && (h || k)) return `ろっ${hard}`
  if (n === '4' && counter === '分') return 'よんぷん'
  return `${PLAIN[n]}${reading}`
}
