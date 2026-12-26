import type { ChapterBlock } from '../../data/index.ts'
import { imageOf, measureImage } from './images.ts'

/** 字符去重（避免对整章数万字做 flatMap + join + Array 扩散） */
function uniqueTextInRange(blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number, headingOnly: boolean): string {
  const seen = new Set<string>()
  let out = ''
  const end = Math.min(blocks.length, toBlock)
  for (let i = Math.max(0, fromBlock); i < end; i++) {
    const b = blocks[i]
    if (b?.type !== 'text' || (headingOnly && b.style !== 'heading')) continue
    for (let j = 0; j < b.sentences.length; j++) {
      const text = b.sentences[j]?.text
      if (!text) continue
      for (const ch of text) {
        if (!seen.has(ch)) {
          seen.add(ch)
          out += ch
        }
      }
    }
  }
  return out || ' '
}

const loadedFontChars = new Map<string, Set<string>>()
/** 哪种样子用的是哪种字体。日语、英语的书字体不一样，所以 key 里要有书的语言 */
const fontFamilyByStyle = new Map<string, string>()

function missingFontText(fontKey: string, text: string): string {
  const seen = loadedFontChars.get(fontKey)
  if (!seen) return text
  let out = ''
  for (const ch of text) if (!seen.has(ch)) out += ch
  return out
}

function recordLoadedFont(fontKey: string, text: string): void {
  let seen = loadedFontChars.get(fontKey)
  if (!seen) {
    seen = new Set()
    loadedFontChars.set(fontKey, seen)
  }
  for (const ch of text) seen.add(ch)
}

const missing = (family: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number) => ({
  body: missingFontText(`500:${family}`, uniqueTextInRange(blocks, fromBlock, toBlock, false)),
  head: missingFontText(`700:${family}`, uniqueTextInRange(blocks, fromBlock, toBlock, true)),
})

/** 这几块用到的字形，这次打开应用以后都取过了没有。不碰页面，画之前就能问 */
export function fontsReady(styleKey: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number): boolean {
  const family = fontFamilyByStyle.get(styleKey)
  if (!family) return false
  const { body, head } = missing(family, blocks, fromBlock, toBlock)
  return !body && !head
}

/** 先取当前可见范围用到的字形，避免首屏等待整章数万字去重；会话内已载入的字形与字体名直接跳过 */
export async function loadFontsForRange(article: Element, styleKey: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number): Promise<void> {
  let family = fontFamilyByStyle.get(styleKey)
  if (!family) {
    family = getComputedStyle(article).fontFamily.split(',')[0] ?? ''
    if (family) fontFamilyByStyle.set(styleKey, family)
  }
  if (!family) return
  const { body, head } = missing(family, blocks, fromBlock, toBlock)
  if (!body && !head) return
  const tasks: Promise<unknown>[] = []
  if (body) tasks.push(document.fonts.load(`500 20px ${family}`, body).then(() => recordLoadedFont(`500:${family}`, body)))
  if (head) tasks.push(document.fonts.load(`700 20px ${family}`, head).then(() => recordLoadedFont(`700:${family}`, head)))
  await Promise.all(tasks)
}

/** 取这几块里的图。inline 只取夹在字里的：插图占多大书里写着，不影响排版，整章离屏测算时不用把每张都读进来 */
export async function loadImagesForRange(bookId: string, blocks: readonly ChapterBlock[], fromBlock: number, toBlock: number, { inline = false } = {}): Promise<void> {
  const figures: string[] = []
  const letters = new Set<string>()
  const end = Math.min(blocks.length, toBlock)
  for (let i = Math.max(0, fromBlock); i < end; i++) {
    const b = blocks[i]
    if (!b) continue
    if (b.type === 'image') figures.push(b.file)
    else if (b.type === 'text') {
      for (const s of b.sentences) {
        for (const m of s.marks) if (m.type === 'image' && m.value) letters.add(m.value)
      }
    }
  }
  if (inline) figures.length = 0
  if (!figures.length && !letters.size) return
  await Promise.allSettled([
    ...figures.map((file) => imageOf(bookId, file)),
    ...[...letters].map(async (file) => {
      const url = await imageOf(bookId, file)
      if (url) await measureImage(url)
    }),
  ])
}
