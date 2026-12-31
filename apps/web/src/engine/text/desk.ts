import { type BookImage, formatOf, ImportProblem, type Manuscript, OBJECT, PDF_DEFAULTS, type PdfOptions, type PdfReport, type PdfSource, readBook, type Tally } from '@yuibook/importer'
import type { arrange, PdfCover } from '@yuibook/importer/pdf'
import { type Language, language } from '@yuibook/languages'
import { type Analyzer, analyzer, type Dictionary } from '@yuibook/languages/analyze'
import { type ChapterKind, type FindPack, type OutlineChapter, type TextPack, tokenHashOf } from '@yuibook/shared'
import { guess, likenessOf } from './guess.ts'
import { type Draft, draftChapters } from './split.ts'

/** 读取规则的版本。改了会影响分章分句的地方就加一 */
export const PARSER = 3

/** 选好文件马上看到的样子 */
export interface Preview {
  title: string
  author: string
  /** 看起来是哪种语言。看不出来是 null */
  language: string | null
  /** 每种语言像不像，选的和内容差太多时提醒 */
  likeness: Record<string, number>
  chapters: { title: string; kind: ChapterKind; characters: number }[]
  /** 正文的开头几行 */
  opening: string[]
  characters: number
  images: number
  hasCover: boolean
  /** 有没有丢东西：原文件里的数量和读出来的不一样 */
  lost: { characters: number; ruby: number; images: number }
  /** 只有 PDF 有：用的选项，和要请用户看一眼的地方 */
  pdf?: PdfReport
}
/** PDF 读到第几页 */
export type Progress = (now: { done: number; total: number }) => void
/** 读 PDF 的那一份代码。用到时才载入，见 workers/pdf.ts */
export interface PdfReader {
  read(bytes: Uint8Array<ArrayBuffer>, progress?: Progress): Promise<{ source: PdfSource; cover: PdfCover | null }>
  arrange: typeof arrange
}
export interface Picture {
  file: string
  type: string
  width: number
  height: number
  bytes: Uint8Array<ArrayBuffer>
}
/** 一本书摊开在桌上，一章一章做。放在后台线程里，测试时直接用 */
export interface Desk {
  /** bytes 交出去就不能再用。options 和 progress 只有 PDF 用得到 */
  open(bytes: Uint8Array<ArrayBuffer>, options?: PdfOptions, progress?: Progress): Promise<Preview>
  /** 换一套选项重新排，不用再读一遍文件。只有 PDF 能用，要在 plan 以前 */
  arrange(options: PdfOptions): Promise<Preview>
  cover(): Promise<Picture | null>
  /** 分好句，看一遍全书的人名。做完就知道每章有几句 */
  plan(lang: string): Promise<OutlineChapter[]>
  chapter(index: number): Promise<{ text: TextPack; find: FindPack }>
  images(): Promise<string[]>
  image(file: string): Promise<Picture | null>
}

const textOf = (c: { blocks: Manuscript['chapters'][number]['blocks'] }): string => c.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('\n')
const lettersIn = (text: string) => text.replaceAll(OBJECT, '').replace(/\s/g, '').length
const missing = (t: Tally) => Math.max(0, t.source - t.read)

/** 从正文中间取一段来认语言：开头常是书名和出版社，不能算数 */
function likeness(book: Manuscript): Record<string, number> {
  const body = book.chapters.filter((c) => c.kind === 'body')
  return likenessOf((body.length ? body : book.chapters).map(textOf).join('\n'))
}

const noPdf = (): never => {
  throw new ImportProblem('format')
}
export function createDesk(dictionary: () => Promise<Dictionary>, pdf: () => Promise<PdfReader> = noPdf): Desk {
  let book: Manuscript | null = null
  let pages: { source: PdfSource; reader: PdfReader; cover: PdfCover | null } | null = null
  let drafts: Draft[] = []
  let words: Analyzer | null = null
  let lang: Language | null = null
  const opened = () => {
    if (!book) throw new Error('import.closed')
    return book
  }
  const take = async (image: BookImage | undefined): Promise<Picture | null> => {
    const bytes = await image?.read()
    return image && bytes ? { file: image.file, type: image.type, width: image.width, height: image.height, bytes } : null
  }
  /** 选好的书换成这一本，从头开始 */
  const show = (next: Manuscript): Preview => {
    book = next
    drafts = []
    words = null
    const scores = likeness(next)
    const first = next.chapters.find((c) => c.kind === 'body') ?? next.chapters[0]
    return {
      title: next.title,
      author: next.authors.join('、'),
      language: guess(scores),
      likeness: scores,
      chapters: next.chapters.map((c) => ({ title: c.title, kind: c.kind, characters: lettersIn(textOf(c)) })),
      opening: (first?.blocks ?? []).flatMap((b) => (b.type === 'text' && b.style !== 'heading' ? [b.text.replaceAll(OBJECT, '')] : [])).slice(0, 4),
      characters: next.chapters.reduce((n, c) => n + lettersIn(textOf(c)), 0),
      images: next.images.length,
      hasCover: next.cover !== null || !!pages?.cover,
      lost: { characters: missing(next.tally.characters), ruby: missing(next.tally.ruby), images: missing(next.tally.images) },
    }
  }
  const arranged = (options: PdfOptions): Preview => {
    if (!pages) throw new Error('import.closed')
    const { book: next, report } = pages.reader.arrange(pages.source, options)
    return { ...show(next), pdf: report }
  }
  return {
    async open(bytes, options = PDF_DEFAULTS, progress) {
      pages = null
      if (formatOf(bytes) !== 'pdf') return show(readBook(bytes))
      const reader = await pdf()
      pages = { ...(await reader.read(bytes, progress)), reader }
      return arranged(options)
    },
    arrange: async (options) => arranged(options),
    async cover() {
      const { cover, images } = opened()
      return pages?.cover ? { file: '', ...pages.cover } : take(images.find((i) => i.file === cover))
    },
    async plan(code) {
      const l = language(code)
      lang = l
      drafts = draftChapters(opened().chapters, l)
      // 选好了就不再重排，位置占的内存先还回去
      pages = null
      words = await analyzer(code, dictionary)
      words.learn(drafts.flatMap((d) => d.sentences.map(lineOf)))
      return drafts.map((d) => ({
        id: d.id,
        title: d.title,
        kind: d.kind,
        characters: d.sentences.reduce((n, s) => n + lettersIn(s.text), 0),
        images: d.blocks.filter((b) => b.type === 'image').length,
        ruby: d.sentences.reduce((n, s) => n + s.marks.filter((m) => m.type === 'ruby').length, 0),
        seconds: d.sentences.map((s) => Math.round(l.seconds(s.text) * 10) / 10),
        done: false,
      }))
    },
    async chapter(index) {
      const d = drafts[index]
      if (!d || !words || !lang) throw new Error('import.closed')
      const analyzed = words
      const found: Record<string, number[]> = Object.create(null)
      const sentences = d.sentences.map((s, n) => {
        const list = analyzed.words(lineOf(s))
        for (const w of list) {
          const places = found[w.lemma]
          if (!places) found[w.lemma] = [n]
          else if (places.at(-1) !== n) places.push(n)
        }
        return { id: s.id, paragraph: s.paragraph, text: s.text, words: list, tokenHash: tokenHashOf(list), ...(s.marks.length ? { marks: s.marks } : {}) }
      })
      return {
        text: { version: 1, chapter: d.id, title: d.title, kind: d.kind, sentences, blocks: d.blocks },
        find: { version: 1, chapter: d.id, texts: d.sentences.map((s) => s.text), words: { ...found } },
      }
    },
    images: async () => opened().images.map((i) => i.file),
    image: async (file) => take(opened().images.find((i) => i.file === file)),
  }
}
const lineOf = (s: Draft['sentences'][number]) => ({ text: s.text, ruby: s.marks.flatMap((m) => (m.type === 'ruby' && m.value ? [{ at: m.at, value: m.value }] : [])) })
