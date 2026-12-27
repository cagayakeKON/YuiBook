import { detectLanguage, NATIVE } from '@yuibook/languages'
import { atSource, type FavoriteKind, type FavoriteRecord, hasSource, lookupResult, sourceKey } from '@yuibook/shared'
import type { FavoriteDraft } from '../commands/favorites.ts'
import type { DataState } from '../store.ts'
import { favoriteView, resultDraft, wordDraft } from './favorites.ts'

type State = Pick<DataState, 'library' | 'records'>
/** 新增和编辑收藏时填的内容 */
export interface FavoriteForm {
  kind: FavoriteKind
  text: string
  reading: string
  meaning: string
  /** 语法怎么用。书里来的语法不在这里改 */
  detail: string
  example: string
  translation: string
}
export const isFromBook = (draft: FavoriteDraft | undefined): boolean => draft?.source.from === 'book'

const asRecord = (d: FavoriteDraft): FavoriteRecord => ({ reading: '', meaning: '', detail: '', pos: 'X', sentence: null, result: null, own: {}, tags: [], sample: false, ...d, v: 1, createdAt: 0, updatedAt: 0 }) as FavoriteRecord

/** 书里的这个词本来是什么样，不算用户自己改过的 */
const original = (state: State, draft: FavoriteDraft) => favoriteView(state, { ...asRecord(draft), own: {} })

export function selectedDraft(state: State, draft: FavoriteDraft) {
  const saved = state.records.favorites.get(draft.id)
  return saved && hasSource(saved, draft) ? atSource(saved, sourceKey(draft)) : draft
}

export function formOf(state: State, draft: FavoriteDraft): FavoriteForm {
  const v = favoriteView(state, asRecord(selectedDraft(state, draft)))
  const own = !isFromBook(draft) && v.kind !== 'sentence'
  return { kind: v.kind, text: v.text, reading: v.reading, meaning: v.meaning, detail: own && v.kind === 'grammar' ? v.detail : '', example: own ? v.sentence : '', translation: own ? v.translation : '' }
}

/** 书里有没有这个词。有就用它的原句、读音和意思 */
export function knownWord(state: State, text: string, reading = '', native: string = NATIVE): FavoriteDraft | null {
  const entry = text.trim() ? state.library.find(null, text.trim()) : undefined
  const choices = entry?.places.filter((p) => p.book.record.explainLang === native && (!reading || !p.word.lemmaReading || reading === p.word.lemmaReading))
  const at = choices?.find((p) => p.word.meaning) ?? choices?.[0]
  return at ? wordDraft(state.library, { book: at.book, index: at.index }, at.word) : null
}

/** 填好的内容 → 要存的收藏。base 是正在改的那一条，没有就是新增 */
export function draftOf(state: State, form: FavoriteForm, base?: FavoriteDraft, native: string = NATIVE): FavoriteDraft {
  const text = form.text.replace(/\s*\n\s*/g, ' ').trim()
  const reading = form.kind === 'word' ? form.reading.trim() : ''
  const meaning = form.meaning.trim()
  const known = base ? (isFromBook(base) ? base : null) : form.kind === 'word' ? knownWord(state, text, reading, native) : null
  if (known) {
    const o = original(state, known)
    return {
      ...known,
      own: { ...(meaning && meaning !== o.meaning ? { meaning } : {}), ...(reading && reading !== o.reading ? { reading } : {}) },
    }
  }
  const example = { meaning: '', text: form.example.trim(), translation: form.translation.trim() }
  // 编辑已有收藏只替换表单可见字段。不要通过空查询结果重建 AI 释义、句子结构或词性。
  if (base && !base.result && text === base.text && form.kind === base.kind && reading === (base.own?.reading ?? base.reading ?? '')) {
    return { ...base, meaning, ...(form.kind === 'grammar' && { detail: form.detail.trim() }), ...(form.kind !== 'sentence' && { sentence: example.text ? { text: example.text, translation: example.translation } : null }) }
  }
  const old = base?.text === text ? (base.result ?? null) : null
  const senses = old?.senses ?? []
  const result = lookupResult.parse({
    ...(old ?? { kind: form.kind }),
    explainLang: base ? (base.explainLang ?? NATIVE) : native,
    lang: base?.text === text ? base.lang : detectLanguage(text).code,
    query: text,
    reading,
    meaning,
    ...(form.kind === 'grammar' ? { note: form.detail.trim() } : {}),
    // 换了例句就放在最前面
    senses: form.kind === 'sentence' || !example.text || senses[0]?.text === example.text ? senses : [example, ...senses].slice(0, 3),
  })
  const locked = !!base && (!!base.otherSources?.length || (base.source.from === 'lookup' && !!base.source.image))
  const draft = resultDraft(result, base?.source.from === 'lookup' ? 'lookup' : 'own')
  return {
    ...(base?.text === text ? base : {}),
    ...draft,
    ...(locked && { id: base.id, reading: base.reading ?? '', own: reading && reading !== base.reading ? { reading } : {} }),
    ...(base?.text === text && { source: base.source }),
    manual: !base || base.meaning !== meaning || !!base.manual,
    ...(base?.type && { type: base.type }),
    ...(base?.pos && { pos: base.pos }),
    ...(base?.detail && form.kind !== 'grammar' && { detail: base.detail }),
    sentence: form.kind === 'sentence' || !example.text ? null : { text: example.text, translation: example.translation },
  }
}
