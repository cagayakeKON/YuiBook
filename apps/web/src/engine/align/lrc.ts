/** 歌词文件里的一行。没有字的行，是前一句的结束时间 */
export interface LyricLine {
  /** 在文件里是第几行，告诉用户哪一行有问题时用 */
  n: number
  at: number
  text: string
  /** 是哪一句。只有我们自己存出去的歌词才写着 */
  id?: string
}

/** [分:秒.百分秒]。分钟可以超过 60；也有人写成 [时:分:秒.百分秒] 或 [分:秒:百分秒] */
const TIME = /\s*\[(\d{1,4}):(\d{1,2})(?::(\d{1,2}))?(?:\.(\d{1,3}))?\]/y
const OFFSET = /^\s*\[offset:\s*([+-]?\d{1,7})\s*\]/i
/** 我们自己写的说明，单独占一行：[yui:v1 指纹] 在开头，[yui:句子的编号] 说的是下一行。别的播放器不认识，会跳过 */
const OWN = /^\s*\[yui:\s*([^\]]*?)\s*\]\s*$/i
const MARK = /^v1 ([0-9a-f]+)$/
/** 夹在字中间、标出每个词时间的写法，只要字 */
const WORD_TIME = /<\d{1,4}:\d{1,2}(?:[.:]\d{1,3})?>/g

function secondsOf([, a = '0', b = '0', c, fraction = '']: RegExpMatchArray): number {
  if (c === undefined) return Number(a) * 60 + Number(`${b}.${fraction || 0}`)
  return fraction ? Number(a) * 3600 + Number(b) * 60 + Number(`${c}.${fraction}`) : Number(a) * 60 + Number(`${b}.${c.padStart(2, '0')}`)
}

/** 读出带时间的行，按文件里的顺序。书名、作者这类说明，和没有时间的行都跳过 */
export function readLrc(source: string): LyricLine[] {
  const out: LyricLine[] = []
  let offset = 0
  /** 一行写了好几个时间：同一句话出现好几次，要按时间重新排 */
  let shared = false
  let id: string | undefined
  source.split(/\r\n|\r|\n/).forEach((line, i) => {
    const shift = OFFSET.exec(line)
    if (shift) offset = Number(shift[1]) / 1000
    const own = OWN.exec(line)?.[1]
    if (own) id = own
    const times: number[] = []
    let end = 0
    TIME.lastIndex = 0
    for (let m = TIME.exec(line); m; m = TIME.exec(line)) {
      times.push(secondsOf(m))
      end = TIME.lastIndex
    }
    const text = line.slice(end).replace(WORD_TIME, '').trim()
    for (const at of times) out.push({ n: i + 1, at, text, ...(id ? { id } : {}) })
    if (times.length > 1) shared = true
    if (times.length) id = undefined
  })
  // 写正数是歌词要早一点出来
  const lines = offset ? out.map((l) => ({ ...l, at: Math.max(0, l.at - offset) })) : out
  return shared ? lines.sort((a, b) => a.at - b.at) : lines
}

/** 是我们存出去的，就读出原文的指纹 */
export function readMark(source: string): string | null {
  for (const line of source.split(/\r\n|\r|\n/)) {
    const mark = MARK.exec(OWN.exec(line)?.[1] ?? '')
    if (mark) return mark[1] ?? null
  }
  return null
}

const stamp = (seconds: number): string => {
  const two = (n: number) => String(n).padStart(2, '0')
  const c = Math.round(seconds * 100)
  return `[${two(Math.floor(c / 6000))}:${two(Math.floor((c % 6000) / 100))}.${two(c % 100)}]`
}
interface Timed {
  title: string
  author: string
  sentences: readonly ({ id: string; until: string; text: string } | undefined)[]
  recording: { starts: readonly number[]; stops: readonly number[]; timed: readonly boolean[]; duration: number } | null
}
/**
 * 写成歌词文件。没有时间的句子不写；后面隔了一段没有字的声音，就写上这句到哪里结束。
 * 每行前面写着是哪一句，mark 是原文的指纹：拿回来时不用比文字，改过原文也认得。
 */
export function writeLrc({ title, author, sentences, recording }: Timed, mark: string): string {
  const lines = [`[ti:${title}]`, `[ar:${author}]`, `[yui:v1 ${mark}]`]
  if (!recording) return lines.join('\n')
  const { starts, stops, timed, duration } = recording
  const known = sentences.flatMap((s, i) => (s && timed[i] ? [{ id: s.id, until: s.until, text: s.text.replace(/\s*\n\s*/g, ' '), from: starts[i] ?? 0, to: stops[i] ?? duration }] : []))
  known.forEach((s, i) => {
    lines.push(`[yui:${s.id}]`, `${stamp(s.from)}${s.text}`)
    if (s.to < (known[i + 1]?.from ?? duration)) lines.push(`[yui:${s.until}]`, stamp(s.to))
  })
  return lines.join('\n')
}
/** 存成文件时的名字。系统不许用的符号换掉 */
export function lrcName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').trim()
  return `${name.slice(0, 80) || 'lyrics'}.lrc`
}
