import { type Book, pieces, savedWords, useData, useDataShallow, wordSaved } from '../../data/index.ts'
import { bookFont } from '../../theme/index.ts'
import { Backdrop } from '../../ui/index.ts'

const SENTENCES = 34
/** 竖排的正文当背景，收藏过的词亮着。英语竖排不好看，换成一本日语书 */
export function BookBackdrop({ book, className }: { book: Book | undefined; className?: string }) {
  const books = useData((s) => s.library.books)
  const shown = book?.lang.verticalTitle ? book : books.find((b) => b.lang.verticalTitle)
  const saved = useDataShallow((s) => savedWords(s, shown?.lang.code ?? ''))
  if (!shown) return null
  // 翻到哪里就用哪里的，别的章可能还没有读进来
  const lines = shown.sentences.filter((s) => s !== undefined).slice(0, SENTENCES)
  return (
    <Backdrop aria-hidden="true" data-backdrop="" lang={shown.lang.code} className={className} style={{ fontFamily: bookFont(shown.lang) }}>
      {lines.map((s) => (
        <span key={s.id}>
          {s.opens && (
            <>
              <br />
              {'　'}
            </>
          )}
          {pieces(s).map((p) => (p.word && wordSaved(saved, p.word) ? <mark key={p.n}>{p.text}</mark> : p.text))}
        </span>
      ))}
    </Backdrop>
  )
}
