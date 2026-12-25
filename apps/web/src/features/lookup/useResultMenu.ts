import { useTranslation } from 'react-i18next'
import { favoritePlace, forgetLookup, lookupId, type Place, type ResultView, run, type Sentence, useData } from '../../data/index.ts'
import { editFavoriteDialog, editSentenceDialog } from '../../dialogs.tsx'
import { paths, useGo } from '../../navigation.ts'
import { copyText } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { type ActionGroups, toast } from '../../ui/index.ts'
import { useIsSaved } from '../saving/index.ts'
import { lookup } from './store.ts'
import { useRedoResult } from './useWhole.ts'

interface ResultMenu {
  /** 在书里的哪一句。书移除了、不是从书里来的就没有 */
  source: { place: Place; sentence: Sentence } | null
  toBook(): void
  groups: ActionGroups
}
/** 一个结果的“更多”。toBook 是外面放不下“回到书里”，收进来 */
export function useResultMenu(r: ResultView, { toBook: inMenu = false }: { toBook?: boolean } = {}): ResultMenu {
  const { t } = useTranslation(['lookup', 'explain', 'common'])
  const go = useGo()
  const saved = useIsSaved(r.draft.id)
  const redo = useRedoResult(r)
  const history = lookupId(r.lang, r.query)
  const remembered = useData((s) => s.records.lookups.has(history))
  const record = useData((s) => (r.ref.type === 'favorite' ? s.records.favorites.get(r.ref.id) : undefined))
  const library = useData((s) => s.library)
  const place = r.place ?? (record && favoritePlace(library, record)) ?? null
  const sentence = place?.book.sentences[place.index]
  const source = place && sentence ? { place, sentence } : null
  const toBook = () => {
    if (source) go(paths.read(source.place.book.id), { state: { sentenceId: source.sentence.id } })
  }
  const copy = async () => {
    const head = r.reading ? t('copyWithReading', { text: r.query, reading: r.reading }) : r.query
    toast((await copyText([head, r.meaning, r.note].filter(Boolean).join('\n'))) ? t('common:message.copied') : t('common:message.copyFailed'))
  }
  return {
    source,
    toBook,
    groups: [
      [
        inMenu && source && { testId: ids.lookup.menuToBook, icon: 'book', label: t('action.toBook'), onSelect: toBook },
        r.place && source && r.kind === 'sentence'
          ? { testId: ids.lookup.menuEdit, icon: 'edit', label: t('action.editSentence'), onSelect: () => editSentenceDialog.open({ bookId: source.place.book.id, sentenceId: source.sentence.id }) }
          : {
              testId: ids.lookup.menuEdit,
              icon: 'edit',
              label: saved ? t('action.edit') : t('action.change'),
              onSelect: () => editFavoriteDialog.open({ draft: r.draft, onSaved: (id) => lookup.replace({ type: 'favorite', id }) }),
            },
        { testId: ids.lookup.menuCopy, icon: 'copy', label: t('action.copy'), onSelect: () => void copy() },
        redo && { testId: ids.lookup.menuRedo, icon: 'spark', label: t('explain:redo'), onSelect: redo },
      ],
      [
        remembered && {
          testId: ids.lookup.menuForget,
          icon: 'delete',
          label: t('action.forget'),
          danger: true,
          onSelect: () => toast(t('action.forgotten'), { label: t('common:action.undo'), run: run(forgetLookup({ id: history })) }),
        },
      ],
    ],
  }
}
