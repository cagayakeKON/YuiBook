import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { allTags, type FavoriteFilter, useData } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, Nothing } from '../../ui/index.ts'
import { useAsk } from '../lookup/index.ts'
import { favorites } from './store.ts'

const Blank = styled(Nothing)({
  gap: 0,
  padding: '30px 5px 28px',
  '& > small': { marginTop: 6, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 20 },
})

/** 这样筛下来一条都没有。说清楚是哪一种，再给出能走的几步。others 是别的种类里找到了几条 */
export function NothingFound({ filter, others }: { filter: FavoriteFilter; others: number }) {
  const { t } = useTranslation(['favorites', 'common'])
  const tag = useData((s) => allTags(s.records).find((x) => x.id === filter.tagId))
  const ask = useAsk()
  const query = filter.query.trim()
  const narrowed = !!(query || filter.mine || filter.tagId || filter.bookId || filter.from || filter.by)
  return (
    <Blank data-testid={ids.favorites.none}>
      <p>{query ? t('notFound', { query }) : filter.mine ? t('nothingMine') : tag ? t(`none.tag.${filter.kind}`, { tag: tag.name }) : filter.bookId ? t(`none.book.${filter.kind}`) : t(`none.any.${filter.kind}`)}</p>
      {query && <small>{t('searchScope')}</small>}
      <div>
        {others > 0 && (
          <Button testId={ids.favorites.others} variant="tonal" onClick={() => favorites.kind('all')}>
            {t('others', { count: others })}
          </Button>
        )}
        {narrowed && (
          <Button testId={ids.favorites.reset} variant={others > 0 ? 'text' : 'tonal'} onClick={favorites.clear}>
            {t('reset')}
          </Button>
        )}
        <Button testId={ids.favorites.write} icon="plus" onClick={() => editFavoriteDialog.open({ text: query, ...(filter.kind === 'all' ? {} : { kind: filter.kind }), onSaved: favorites.added })}>
          {t('empty.add')}
        </Button>
        {query && (
          <Button testId={ids.favorites.lookUp} icon="ask" onClick={() => ask(query)}>
            {t('common:action.lookUp')}
          </Button>
        )}
      </div>
    </Blank>
  )
}
