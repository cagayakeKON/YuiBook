import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, dataStore, fill, type Sentence } from '../../data/index.ts'
import { asking, closeSentence, completeSentence, keyFor, openSentence, redoSentence, retrySentence, watchExplained } from '../../engine/explain/index.ts'
import { openrouter } from '../../engine/openrouter/index.ts'
import { codeOf } from '../../engine/send.ts'
import { background } from '../../errors.ts'
import { type Trouble, troubleOf, whyNot } from '../../i18n/trouble.ts'
import { toast, withUndo } from '../../ui/index.ts'

/** 等了这么久还没有好，就说一声比平时慢 */
const SLOW = 10_000
/** 从 since 起是不是等得太久了 */
export function useSlow(since: number | null): boolean {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    setSlow(false)
    if (since === null) return
    const timer = setTimeout(setSlow, Math.max(0, since + SLOW - Date.now()), true)
    return () => clearTimeout(timer)
  }, [since])
  return slow
}
/** 有没有接上 AI。刚打开、还不知道的是 null */
export const useConnected = (): boolean | null => useStore(openrouter.connection, (c) => (c.state === 'loading' ? null : c.state === 'on'))

const NONE: ReadonlySet<string> = new Set()
/** 一本书里有解释的句子，没有读进来的章也算。会跟着变 */
export function useExplanationProgress({ id, record }: Pick<Book, 'id' | 'record'>) {
  const [found, setFound] = useState<{ id: string; native: string; keys: ReadonlySet<string> } | null>(null)
  const native = record.explainLang
  useEffect(() => watchExplained(id, native, (keys) => setFound({ id, native, keys })), [id, native])
  return found?.id === id && found.native === native ? found.keys : null
}
export function useExplained(book: Pick<Book, 'id' | 'record'>): ReadonlySet<string> {
  return useExplanationProgress(book) ?? NONE
}

export interface Explaining {
  /** 存着的，加上已经写出来的 */
  s: Sentence
  /** 正在查：空着的地方画占位条 */
  asking: boolean
  slow: boolean
  trouble: Trouble | null
  /** 有译文，还缺几个词，可以补查 */
  gaps: boolean
  /** 看着这一句时收到了新的语言设置。等用户再点一次 */
  offer?: boolean
  /** 再查一次，或者补查 */
  retry(): void
}
/**
 * 看着一句的解释。没有就去要，写出来一点给一点。
 * how：read 正在读这一句；look 只查这句，不往后多准备；still 只看已有的；paused 换过语言，等人再点。
 */
export function useExplain(book: Book, s: Sentence, how: 'read' | 'look' | 'still' | 'paused'): Explaining {
  const { t } = useTranslation('explain')
  const key = keyFor(book, s)
  const now = useStore(asking, (all) => all[key])
  const connected = useConnected()
  const { explained } = s
  const idle = !now && !book.explanationState && how !== 'paused'
  // biome-ignore lint/correctness/useExhaustiveDependencies: 换了句子、接上了 AI、原因没有了，就再去要一次。书每做好一句就变，不能跟着它
  useEffect(() => {
    if (connected && idle && how !== 'still') openSentence(book, s, how === 'look')
  }, [key, connected, explained, idle, how])
  // 收起来以后不再记着没做成，下次点开重新问
  useEffect(() => () => closeSentence(key), [key])

  const busy = !!now && now.state !== 'failed'
  const failed = now?.state === 'failed' ? troubleOf(now.code ?? '') : null
  const wanted = explained === 'no' && connected !== false && !failed && how !== 'still' && how !== 'paused'
  const part = now?.part
  const slow = useSlow(busy ? now.since : null)
  const full = useMemo(() => {
    if (!part || explained === 'yes') return s
    // 重新切的词等整句存好了再换，和正文一起换。先换了，正文里点中的第几个词就对不上
    const { recuts: _, ...rest } = part
    return { ...s, ...fill(s, rest) }
  }, [s, part, explained])
  const again = busy && explained !== 'yes'
  const retry = useCallback(() => {
    if (book.explanationState) return void dataStore.retryExplanations(book.id)
    if (explained !== 'part' && explained !== 'refused') return retrySentence(book, s)
    void background(
      () => (explained === 'part' ? completeSentence(book, s) : redoSentence(book, s)),
      (error) => ({ area: 'explain', code: 'explain.redo', level: 'error', message: whyNot(codeOf(error), t) }),
    )
  }, [book, s, explained, t])
  if (book.explanationState) return { s, asking: book.explanationState === 'loading', slow: false, trouble: book.explanationState === 'failed' ? 'read' : null, gaps: false, retry }
  return {
    s: full,
    asking: wanted || again,
    slow,
    trouble: again ? null : (failed ?? (explained === 'refused' ? 'refused' : explained === 'no' && connected === false ? 'key' : null)),
    gaps: explained === 'part' && !again && connected === true,
    offer: how === 'paused' && explained === 'no' && connected === true && !now,
    retry,
  }
}

/** 重新解释：好了马上换上，能换回去；没做成还是原来的 */
export function useRedoExplain(): (book: Book, s: Sentence) => void {
  const { t } = useTranslation(['explain', 'common'])
  return useCallback(
    (book, s) => {
      toast(t('redoing'))
      void withUndo(
        () => redoSentence(book, s),
        t('redone'),
        t('common:action.undo'),
        (error) => ({ area: 'explain', level: 'error', code: 'explain.redo', message: t('redoFailed', { why: whyNot(codeOf(error), t) }) }),
      )
    },
    [t],
  )
}
