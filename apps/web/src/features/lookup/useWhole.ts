import type { ResultRef } from '@yuibook/shared'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type AnswerRow, cardIn, cardKey, cardOf, cardPrefix, contentStore, dataStore, explainTable, nativeOf, needsCard, type ResultView, withCard } from '../../data/index.ts'
import { answering, askCard, asking, askPicture, askText, forgetAnswer, keyFor, pictureIn } from '../../engine/explain/index.ts'
import { codeOf } from '../../engine/send.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { toast, withUndo } from '../../ui/index.ts'
import { type Trouble, troubleOf, useAutoAsk, useConnected, useRedoExplain, useSlow, whyNot } from '../explain/index.ts'
import { lookup, useLookup } from './store.ts'

/** 存着的词条或问答。还没有读出来是 null */
export function useAnswerRows(prefix: string | null): AnswerRow[] | null {
  const [found, setFound] = useState<{ prefix: string; rows: AnswerRow[] } | null>(null)
  useEffect(() => (prefix === null ? undefined : explainTable.watchAnswers(prefix, (rows) => setFound({ prefix, rows }))), [prefix])
  return found && found.prefix === prefix ? found.rows : null
}

/** 一个结果补全以后的样子，和还缺的那部分怎样了 */
export interface Whole {
  r: ResultView
  /** 手机学习区沿用查询页的原始词条和缓存订阅，不反复合并已经展开的例句。 */
  study?: { source: ResultView; rows: AnswerRow[] | null }
  /** 正在查“意思和例句”这些 */
  asking: boolean
  slow: boolean
  trouble: Trouble | null
  /** 只是显示出来的，不自己去查。点了才查 */
  offer: boolean
  /** 去查，或者再查一次 */
  ask(): void
  /** 最上面的意思还在写 */
  meaning: 'here' | 'waiting' | 'none'
}
/** 单词、词组、语法：存着词条就放进来，没有就去要。收藏列表不挂载详情，打开详情即表示要看完整词条 */
export function useCard(r: ResultView, localOnly = false): Whole {
  const name = cardOf(r)
  const prefix = name && cardPrefix(name)
  const key = name && cardKey(name)
  const rows = useAnswerRows(prefix)
  const connected = useConnected()
  const now = useStore(answering, (all) => (key ? all[key] : undefined))
  const need = needsCard(r)
  const row = name && rows ? cardIn(rows, name) : undefined
  // 自己带着例句的，只有另外查过的才换成新的
  const card = need || r.ref.type === 'free' ? ((now?.redo ? row?.result : undefined) ?? now?.part ?? row?.result) : null
  const auto = useAutoAsk(
    useLookup((s) => s.turn),
    r.place?.book,
  )
  const still = !auto || localOnly
  const loading = r.place?.book.explanationState
  const want = need && rows !== null && !row && !now && !still && !loading && connected === true
  // biome-ignore lint/correctness/useExhaustiveDependencies: 每次换了样子都是新的对象，只看是不是同一个词
  const ask = useCallback(() => void background(() => askCard(r), { area: 'lookup', level: 'error', code: 'lookup.failed', visible: true }), [key, r.place?.index])
  useEffect(() => {
    if (want) ask()
  }, [want, ask])
  // 离开以后不再记着没做成，下次重新查
  useEffect(() => () => void (key && forgetAnswer(key)), [key])

  // 那一句还在查的时候，最上面的意思等它
  const book = r.place?.book
  const s = r.place && book?.sentences[r.place.index]
  const sentence = useStore(asking, (all) => (r.here && book && s ? all[keyFor(book, s)] : undefined))
  const waitsFor = r.here && !r.meaning && !!sentence && sentence.state !== 'failed'

  const busy = !!now && !now.code && !now.done && !now.redo
  const merged = useMemo(() => (card ? withCard(r, waitsFor ? { ...card, meaning: '' } : card) : r), [r, card, waitsFor])
  const slow = useSlow(busy ? now.since : null)
  const missing = need && rows !== null && !card && !busy
  if (loading && r.place) {
    const id = r.place.book.id
    return { r, asking: loading === 'loading', slow: false, trouble: loading === 'failed' ? 'read' : null, offer: false, ask: () => void dataStore.retryExplanations(id), meaning: r.meaning ? 'here' : loading === 'loading' ? 'waiting' : 'none' }
  }
  return {
    r: merged,
    study: { source: r, rows },
    asking: busy || want,
    slow,
    trouble: now?.code && !now.redo ? troubleOf(now.code) : missing && (localOnly || !still) && connected === false ? 'key' : null,
    offer: missing && still && (!localOnly || connected === true) && !now?.code,
    ask,
    meaning: merged.meaning ? 'here' : waitsFor || busy || want ? 'waiting' : 'none',
  }
}

/** 能重新解释的：词条、打字查的句子、图片、书里的一句。做好以前还看旧的，能换回去 */
export function useRedoResult(r: ResultView): (() => void) | null {
  const { t } = useTranslation(['explain', 'common'])
  const connected = useConnected()
  const redoSentence = useRedoExplain()
  const name = cardOf(r)
  const place = r.kind === 'sentence' ? r.place : null
  const s = place?.book.sentences[place.index]
  const picture = r.kind === 'image' && r.image ? pictureIn(r.image) : null
  if (!connected || r.place?.book.explanationState) return null
  if (place && s) return s.explained === 'no' ? null : () => redoSentence(place.book, s)
  // 收藏里存着的结果是那时候的，不换
  if (r.ref.type === 'favorite' && !needsCard(r)) return null
  if (!name && r.ref.type !== 'free') return null
  if (r.kind === 'image' && !picture) return null
  const again = async (): Promise<() => Promise<void>> => {
    if (name) return (await askCard(r, true)).undo
    const { ref } = r
    const image = picture && String((await contentStore.read(picture)) ?? '')
    if (picture && !image) throw new Error('explain.bad')
    const { result, undo } = await (image ? askPicture(image, true, nativeOf(r)) : askText(r.query, null, true, nativeOf(r)))
    const next: ResultRef = { type: 'free', result }
    lookup.swap(ref, next)
    return async () => {
      await undo()
      lookup.swap(next, ref)
    }
  }
  return () => {
    toast(t('redoing'))
    void withUndo(again, t('redone'), t('common:action.undo'), (error) => ({ area: 'explain', level: 'error', code: 'explain.redo', message: t('redoFailed', { why: whyNot(codeOf(error), t) }) }))
  }
}

/** 用户在结果菜单明确选择后才重查。图片内的词和原书里的句子有确定类型。 */
export function useKindChoices(r: ResultView) {
  const { t } = useTranslation(['lookup', 'common'])
  const at = useLookup((s) => s.at)
  const connected = useConnected()
  if (!connected || r.kind === 'image' || r.kind === 'grammar' || r.origin || r.ref.type === 'favorite') return []
  return (['word', 'phrase', 'sentence'] as const)
    .filter((k) => k !== r.kind)
    .map((k) => ({
      testId: ids.lookup.kindChoose,
      id: k,
      icon: 'spark' as const,
      label: t('learn.edit') + ' · ' + t(`common:kind.${k}`),
      onSelect: () => void lookup.ask(r.query, { at, native: r.explainLang ?? nativeOf(r), forced: k }),
    }))
}
