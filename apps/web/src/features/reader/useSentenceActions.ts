import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, deleteSentence, mergeSentence, run, type Sentence } from '../../data/index.ts'
import { copyText } from '../../platform/index.ts'
import { toast } from '../../ui/index.ts'
import { isPlaying, player } from '../player/index.ts'
import { reader, useReader } from './store.ts'

/** 正文变了：先停下声音，不然读的和看的对不上 */
export const quietFor = (book: Book): void => {
  if (isPlaying(book.id)) player.stop()
}
/** 改一句话的几种操作。阅读、逐句校对、收藏里用的是同一套 */
export function useSentenceActions() {
  const { t } = useTranslation(['reader', 'common'])
  return useMemo(() => {
    const undoable = (text: string, undo: () => void) => toast(text, { label: t('common:action.undo'), run: undo })
    return {
      merge(book: Book, s: Sentence) {
        quietFor(book)
        undoable(t('merged'), run(mergeSentence({ bookId: book.id, sentenceId: s.id })))
      },
      remove(book: Book, s: Sentence) {
        if (book.sentences.length < 2) return toast(t('keepOne'))
        quietFor(book)
        // 停在被删的那一句上时，移到旁边的一句
        const near = book.sentences[s.index + 1] ?? book.sentences[s.index - 1]
        const { at, open } = useReader.getState()
        if (open?.id === s.id) reader.close()
        if (at === s.id && near) reader.place(near.id)
        undoable(t('deleted'), run(deleteSentence({ bookId: book.id, sentenceId: s.id })))
      },
      async copy(s: Sentence) {
        toast((await copyText([s.text, s.translation].filter(Boolean).join('\n'))) ? t('common:message.copied') : t('common:message.copyFailed'))
      },
    }
  }, [t])
}
