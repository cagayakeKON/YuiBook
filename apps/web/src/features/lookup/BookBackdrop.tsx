import { type Book, pieces, savedWords, useData, useDataShallow, wordSaved } from '../../data/index.ts'
import { bookFont } from '../../theme/index.ts'
import { Backdrop } from '../../ui/index.ts'

const SENTENCES = 34
const LEVEL = { writingMode: 'horizontal-tb', lineHeight: 1.7, letterSpacing: 0 } as const
/** 正在读的这本书的正文当背景，收藏过的词亮着。日语竖排，英语竖排不好看，照书上的样子横着排。没有在读的书时，用一本日语书 */
export function BookBackdrop({ book, className }: { book: Book | undefined; className?: string }) {
  const books = useData((s) => s.library.books)
  const shown = book ?? books.find((b) => b.lang.verticalTitle)
  const saved = useDataShallow((s) => savedWords(s, shown?.lang.code ?? ''))
  if (!shown) return null
  // 翻到哪里就用哪里的，别的章可能还没有读进来
  const lines = shown.sentences.filter((s) => s !== undefined).slice(0, SENTENCES)
  return (
    <Backdrop aria-hidden="true" data-backdrop="" lang={shown.lang.code} className={className} style={{ fontFamily: bookFont(shown.lang), ...(shown.lang.verticalTitle ? {} : LEVEL) }}>
      {lines.map((s, i) => (
        <span key={s.id}>
          {i > 0 && s.opens && (
            <>
              <br />
              {shown.lang.verticalTitle && '　'}
            </>
          )}
          {pieces(s).map((p) => (p.word && wordSaved(saved, p.word) ? <mark key={p.n}>{p.text}</mark> : p.text))}
          {shown.lang.space}
        </span>
      ))}
    </Backdrop>
  )
}
