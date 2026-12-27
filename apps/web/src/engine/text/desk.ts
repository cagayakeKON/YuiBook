import { type BookImage, type Manuscript, OBJECT, readBook, type Tally } from '@yuibook/importer'
import { type Language, language } from '@yuibook/languages'
import { type Analyzer, analyzer, type Dictionary } from '@yuibook/languages/analyze'
import { type ChapterKind, type FindPack, type OutlineChapter, type TextPack, tokenHashOf } from '@yuibook/shared'
import { guess, likenessOf } from './guess.ts'
import { type Draft, draftChapters } from './split.ts'

/** 读取规则的版本。改了会影响分章分句的地方就加一 */
export const PARSER = 2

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
  open(bytes: Uint8Array<ArrayBuffer>): Promise<Preview>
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

export function createDesk(dictionary: () => Promise<Dictionary>): Desk {
  let book: Manuscript | null = null
  let drafts: Draft[] = []
  let words: Analyzer | null = null
  let lang: Language | null = null
  const opened = () => {
    if (!book) throw new Error('import.closed')
    return book
  }
  const take = (image: BookImage | undefined): Picture | null => (image ? { file: image.file, type: image.type, width: image.width, height: image.height, bytes: image.read() } : null)
  return {
    async open(bytes) {
      book = readBook(bytes)
      drafts = []
      words = null
      const scores = likeness(book)
      const first = book.chapters.find((c) => c.kind === 'body') ?? book.chapters[0]
      return {
        title: book.title,
        author: book.authors.join('、'),
        language: guess(scores),
        likeness: scores,
        chapters: book.chapters.map((c) => ({ title: c.title, kind: c.kind, characters: lettersIn(textOf(c)) })),
        opening: (first?.blocks ?? []).flatMap((b) => (b.type === 'text' && b.style !== 'heading' ? [b.text.replaceAll(OBJECT, '')] : [])).slice(0, 4),
        characters: book.chapters.reduce((n, c) => n + lettersIn(textOf(c)), 0),
        images: book.images.length,
        hasCover: book.cover !== null,
        lost: { characters: missing(book.tally.characters), ruby: missing(book.tally.ruby), images: missing(book.tally.images) },
      }
    },
    async cover() {
      const { cover, images } = opened()
      return take(images.find((i) => i.file === cover))
    },
    async plan(code) {
      const l = language(code)
      lang = l
      drafts = draftChapters(opened().chapters, l)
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
