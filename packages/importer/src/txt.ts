import type { Block, Chapter, Manuscript, Mark } from './types.ts'
import { ImportProblem } from './types.ts'

const ENCODINGS = ['shift_jis', 'euc-jp', 'windows-1252'] as const

/** 旧的日语文件常是 Shift_JIS。先试能不能完整读出来，再看假名多不多 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // 只有 UTF-8 解不开时才需要比较旧编码。
  }
  const tries = ENCODINGS.flatMap((name) => {
    try {
      return [{ name, text: new TextDecoder(name, { fatal: true }).decode(bytes) }]
    } catch {
      return []
    }
  })
  const kana = (s: string) => (s.slice(0, 20_000).match(/[\u3040-\u30fe]/g)?.length ?? 0) / Math.min(s.length || 1, 20_000)
  const japanese = tries.filter((t) => kana(t.text) > 0.1).sort((a, b) => kana(b.text) - kana(a.text))[0]
  return (japanese ?? tries.find((t) => t.name === 'windows-1252') ?? tries[0])?.text ?? new TextDecoder().decode(bytes)
}

const KANJI = '々〇〻\\u3400-\\u9fff\\uf900-\\ufaff'
/** 青空文库的写法：漢字《かんじ》，｜ 标出从哪里开始，［＃…］是排版说明 */
const AOZORA = new RegExp(`｜([^｜《》\\n]+)《([^《》\\n]+)》|([${KANJI}]+)《([\\u3040-\\u30ff・]+)》|※?［＃([^］]*)］`, 'g')

function readLine(line: string): { text: string; marks: Mark[]; heading: boolean } {
  let text = ''
  const marks: Mark[] = []
  let heading = false
  let at = 0
  for (const m of line.matchAll(AOZORA)) {
    text += line.slice(at, m.index)
    at = m.index + m[0].length
    const base = m[1] ?? m[3]
    if (base) {
      marks.push({ at: [text.length, text.length + base.length], type: 'ruby', value: m[2] ?? m[4] ?? '' })
      text += base
    } else if (/見出し/.test(m[5] ?? '')) heading = true
    else {
      const dotted = /^「([^」]+)」に(?:白ゴマ|丸|二重丸|蛇の目|ばつ)?傍点/.exec(m[5] ?? '')?.[1]
      if (dotted && text.endsWith(dotted)) marks.push({ at: [text.length - dotted.length, text.length], type: 'em' })
    }
  }
  text += line.slice(at)
  const from = /^[\s\u3000]*/.exec(text)?.[0].length ?? 0
  const body = text.trim()
  return { text: body, marks: marks.map((m) => ({ ...m, at: [Math.max(0, m.at[0] - from), Math.min(body.length, m.at[1] - from)] as [number, number] })).filter((m) => m.at[1] > m.at[0]), heading }
}

const TITLE = /^(?:第[〇一二三四五六七八九十百千\d０-９]+[章話部編篇回幕節巻夜](?:[\s\u3000].*)?|プロローグ|エピローグ|序章|終章|幕間|あとがき|(?:chapter|part|book|act|letter)\s+(?:[\divxlc]+|one|two|three|four|five|six|seven|eight|nine|ten)\b.{0,60}|prologue|epilogue)$/i
const BREAK = /^[\s\u3000]*(?:[×✕＊*◇◆☆★○●※§~]|-{3,})(?:[\s\u3000]*[×✕＊*◇◆☆★○●※§~-])*[\s\u3000]*$/

/** Gutenberg 的说明和许可不是正文 */
const trimGutenberg = (text: string) => {
  const start = /^\*{3}\s*START OF TH.*$/im.exec(text)
  const end = /^\*{3}\s*END OF TH.*$/im.exec(text)
  return text.slice(start ? start.index + start[0].length : 0, end?.index)
}

/** 一段话被硬切成很多短行的英语文件：空行才是分段 */
function paragraphs(text: string): string[] {
  const lines = text.split(/\r\n?|\n/)
  const full = lines.filter((l) => l.trim())
  const long = full.filter((l) => l.length >= 50 && l.length <= 90).length
  const wrapped = full.length > 8 && long / full.length > 0.5 && !full.some((l) => l.length > 120) && !/[\u3040-\u30ff]/.test(text.slice(0, 4000)) && full.length < lines.length
  if (!wrapped) return lines
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((p) => p.split('\n').join(' ').replace(/ {2,}/g, ' '))
}

export function readTxt(raw: string): Manuscript {
  const text = trimGutenberg(raw.replace(/^\ufeff/, '')).normalize('NFC')
  const lines = paragraphs(text)
  let title = ''
  const authors: string[] = []
  // 青空文库：开头是书名和作者，然后是两条横线夹着的说明；末尾从“底本：”开始是来源
  const divider = (line: string) => /^-{10,}$/.test(line.trim())
  const rule = lines.findIndex(divider)
  const second = rule > 0 && rule < 12 ? lines.findIndex((line, i) => i > rule && divider(line)) : -1
  if (second > rule && lines.slice(rule + 1, second).some((line) => line.trim() === '【テキスト中に現れる記号について】')) {
    const head = lines.slice(0, rule).filter((l) => l.trim())
    title = readLine(head[0] ?? '').text
    if (head.length > 1) authors.push(readLine(head.at(-1) ?? '').text)
    lines.splice(0, second + 1)
    const source = lines.findIndex((l) => /^底本：/.test(l.trim()))
    if (source > 0) lines.splice(source)
  }
  const chapters: Chapter[] = []
  let blocks: Block[] = []
  let name = ''
  let blank = 0
  let characters = 0
  let ruby = 0
  const close = () => {
    while (blocks.at(-1)?.type === 'break') blocks.pop()
    if (blocks.length) chapters.push({ title: name, kind: 'body', blocks })
    blocks = []
  }
  for (const line of lines) {
    const read = readLine(line)
    if (!read.text) {
      blank++
      continue
    }
    characters += read.text.replace(/[\s\u3000]/g, '').length
    ruby += read.marks.filter((m) => m.type === 'ruby').length
    if (BREAK.test(read.text)) blocks.push({ type: 'break' })
    else if (read.heading || (read.text.length <= 60 && TITLE.test(read.text))) {
      close()
      name = read.text
      blocks.push({ type: 'text', style: 'heading', text: read.text, marks: read.marks, indented: false })
    } else {
      if (blank >= 3 && blocks.length && blocks.at(-1)?.type !== 'break') blocks.push({ type: 'break' })
      blocks.push({ type: 'text', style: 'body', text: read.text, marks: read.marks, indented: /^\u3000/.test(line) })
    }
    blank = 0
  }
  close()
  if (!chapters.length) throw new ImportProblem('empty')
  const tally = (n: number) => ({ source: n, read: n })
  return { format: 'txt', title, authors, language: null, cover: null, chapters, images: [], outline: 'titles', tally: { characters: tally(characters), ruby: tally(ruby), images: tally(0) } }
}
