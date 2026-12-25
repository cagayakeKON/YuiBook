import { language } from '@yuibook/languages'
import { useTranslation } from 'react-i18next'
import { around, type FavoriteView, type favoriteMatch, markText } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { BookText, Icon, Marked } from '../../ui/index.ts'
import { SpeakButton } from '../player/index.ts'
import { clipFor } from './actions.ts'

/** 一条够宽，词头和意思左右排 */
export const WIDE = '@container favorite (min-width: 620px)'
/** 更宽：标签也排到意思的那一行去，每一条一样高 */
export const BROAD = '@container favorite (min-width: 860px)'
/** 手机上排两栏那么窄：「详情」单独在最下面一行 */
export const SMALL = '@container favorite (max-width: 299px)'
/** 小一号的字。选中时跟着底色变 */
export const quiet = `var(--quiet, ${role('on-surface-variant')})`

/** 三种条目都要的 */
export interface EntryProps {
  v: FavoriteView
  compact: boolean
  /** 正在找的字，没有在找就是空的 */
  query: string
  /** 是在哪里找到的 */
  match: ReturnType<typeof favoriteMatch>
  /** 正在选多条：整条是一个按钮，里面不再放按钮，它们的位置照样空着，字就不会动 */
  picking: boolean
  /** 这张纸上有自己存的，也有示例 */
  mixed: boolean
}

/** 找到的几个字标出来 */
export function Found({ text, query }: { text: string; query: string }) {
  return query ? <Marked parts={markText(text, query)} /> : text
}

/** 原句。前面的三角只念这一句，念完就停 */
export function Example({ v, query, match, picking }: Pick<EntryProps, 'v' | 'query' | 'match' | 'picking'>) {
  const lang = language(v.lang)
  const hit = match === 'sentence'
  return (
    <span className="example">
      {!picking && <SpeakButton testId={ids.favorites.itemPlay} clip={clipFor(v)} sentence iconSize={18} />}
      <BookText className="line" lang={lang} data-hit={hit || undefined}>
        <Marked parts={around(hit ? markText(v.sentence, query) : v.line, lang.space)} />
      </BookText>
    </span>
  )
}

/** 最下面一行小字：在第几句、标签、笔记。紧凑时只留找到的那一样 */
export function Tail({ v, query, match, mixed, compact, position = false }: Omit<EntryProps, 'picking'> & { position?: boolean }) {
  const { t } = useTranslation(['favorites', 'common'])
  const tags = compact && match !== 'tag' ? [] : v.tags
  const note = compact && match !== 'note' ? '' : v.note
  const place = !compact && position && v.place
  const sample = !compact && mixed && v.record.sample
  return (
    <>
      {(place || sample || tags.length > 0 || (v.notesDiffer && !compact)) && (
        <span className="tail">
          {place && <span>{t('common:sentenceNumber', { n: place.index + 1 })}</span>}
          {sample && <span>{t('sample')}</span>}
          {tags.map((tag) => (
            <i key={tag.id}>
              <Found text={tag.name} query={query} />
            </i>
          ))}
          {v.notesDiffer && !compact && <b>{t('note.twoShort')}</b>}
        </span>
      )}
      {note && (
        <span className="note">
          <Icon name="note" size={15} />
          <span>
            <Found text={note} query={query} />
          </span>
        </span>
      )}
    </>
  )
}
