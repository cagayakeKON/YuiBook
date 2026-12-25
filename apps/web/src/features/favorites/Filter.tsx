import { styled } from '@mui/material/styles'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, type FavoriteFilter, type FavoriteView, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { ellipsis, role, typeSize } from '../../theme/index.ts'
import { Button, IconButton, Popup, ToggleChip, useMenu } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { favorites } from './store.ts'

const Group = styled('div')({
  '& > h2': { margin: '0 0 8px', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 600 },
  '& + &': { marginTop: 18 },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8 },
  '& .MuiChip-root': { maxWidth: '100%' },
})
/** 能按什么看：哪本书、什么标签、谁存的。几样可以一起用 */
type Part = 'bookId' | 'tagId' | 'by'
interface Choice {
  part: Part
  id: string
  label: string
}
const NAMES = { bookId: 'book', tagId: 'tag', by: 'by' } as const
const nameOf = ({ part, id }: Choice) => `${NAMES[part]}:${id}`
function useChoices(all: FavoriteView[]): { title: string; options: Choice[] }[] {
  const { t } = useTranslation('favorites')
  const records = useData((s) => s.records)
  return useMemo(
    () => [
      { title: t('books'), options: [...new Map(all.flatMap((v) => (v.book ? [[v.book.id, v.book.title]] : []) as [string, string][]))].map(([id, label]) => ({ part: 'bookId' as const, id, label })) },
      { title: t('tags'), options: allTags(records).map((x) => ({ part: 'tagId' as const, id: x.id, label: x.name })) },
      { title: t('apps'), options: [...new Set(all.flatMap((v) => v.record.by ?? []))].map((by) => ({ part: 'by' as const, id: by, label: t('fromApp', { by }) })) },
    ],
    [all, records, t],
  )
}

/** 搜索旁边的筛选。点了马上生效，再点一下去掉 */
export function FilterButton({ all, filter }: { all: FavoriteView[]; filter: FavoriteFilter }) {
  const { t } = useTranslation('favorites')
  const menu = useMenu()
  const groups = useChoices(all).filter((g) => g.options.length)
  const on = !!(filter.bookId || filter.tagId || filter.by)
  if (!groups.length) return null
  return (
    <>
      <IconButton testId={ids.favorites.filter} icon="filter" size="medium" tone={on ? 'tonal' : 'plain'} label={t('filter')} aria-haspopup="dialog" aria-expanded={menu.place !== null} onClick={menu.open} />
      <Popup control={menu} testId={ids.favorites.filterPanel} label={t('filter')}>
        {groups.map((g) => (
          <Group key={g.title}>
            <h2>{g.title}</h2>
            <div>
              {g.options.map((o) => (
                <ToggleChip key={o.id} testId={ids.favorites.filterOption} id={nameOf(o)} label={o.label} pressed={filter[o.part] === o.id} onClick={() => favorites.filter({ [o.part]: filter[o.part] === o.id ? '' : o.id })} />
              ))}
            </div>
          </Group>
        ))}
      </Popup>
    </>
  )
}

const Line = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0 4px',
  minHeight: 56,
  margin: '0 4px',
  padding: '4px 0 8px',
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  '& > span': { marginRight: 8 },
  // 示例的两个动作和筛选无关，放在另一头
  '& > .samples': { display: 'flex', marginLeft: 'auto', marginRight: -12 },
})
const Chosen = styled(Button)({ height: 36, minHeight: 36, minWidth: 0, maxWidth: 'min(100%,280px)', marginRight: 4, paddingInline: '14px 8px', '& > .label': ellipsis, '& > .MuiButton-endIcon': { marginLeft: 4, '& > svg': { width: 18, height: 18 } } })

interface NarrowedProps {
  all: FavoriteView[]
  filter: FavoriteFilter
  shown: number
  samples: number
}
/** 标题栏下面的一行小字：现在只看着什么、找到几条、示例怎么办。没什么要说的就没有这一行 */
export function Narrowed({ all, filter, shown, samples }: NarrowedProps) {
  const { t } = useTranslation('favorites')
  const { clearSamples } = useFavoriteActions()
  const chosen = useChoices(all).flatMap((g) => g.options.filter((o) => filter[o.part] === o.id))
  const narrowed = chosen.length > 0 || !!filter.query.trim() || !!filter.mine
  if (!narrowed && !samples) return null
  return (
    <Line>
      {chosen.map((o) => (
        <Chosen key={o.part} testId={ids.favorites.filterChip} data-id={nameOf(o)} variant="tonal" iconEnd="close" aria-label={t('unfilter', { name: o.label })} onClick={() => favorites.filter({ [o.part]: '' })}>
          <span className="label">{o.label}</span>
        </Chosen>
      ))}
      {narrowed && shown > 0 && <span data-testid={ids.favorites.scope}>{t('scope', { count: shown, total: all.length })}</span>}
      {chosen.length > 1 && shown > 0 && (
        <Button testId={ids.favorites.reset} onClick={favorites.reset}>
          {t('reset')}
        </Button>
      )}
      {(samples > 0 || filter.mine) && (
        <span className="samples">
          <Button testId={ids.favorites.mine} onClick={() => favorites.filter({ mine: !filter.mine })}>
            {filter.mine ? t('showAll') : t('mine')}
          </Button>
          {!filter.mine && (
            <Button testId={ids.favorites.clearSamples} onClick={clearSamples}>
              {t('clearSamples', { count: samples })}
            </Button>
          )}
        </span>
      )}
    </Line>
  )
}
