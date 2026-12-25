import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { allTags, type FavoriteFilter, useData } from '../../data/index.ts'
import { editFavoriteDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, Nothing } from '../../ui/index.ts'
import { useAsk } from '../lookup/index.ts'
import { favorites } from './store.ts'

/** 还是那张白纸，只是上面没有字 */
const Blank = styled(Nothing)({
  gap: 0,
  padding: '32px 24px 28px',
  borderRadius: radius.inner,
  background: role('paper'),
  '& > small': { marginTop: 6, fontSize: typeSize.caption, lineHeight: '22px', color: role('on-surface-variant') },
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 20 },
})

/** 这样筛下来一条都没有。说清楚是哪一种，再给出能走的几步 */
export function NothingFound({ filter }: { filter: FavoriteFilter }) {
  const { t } = useTranslation(['favorites', 'common'])
  const tag = useData((s) => allTags(s.records).find((x) => x.id === filter.tagId))
  const ask = useAsk()
  const query = filter.query.trim()
  return (
    <Blank data-testid={ids.favorites.none}>
      <p>{query ? t('notFound', { query }) : filter.mine ? t('nothingMine') : tag ? t(`none.tag.${filter.kind}`, { tag: tag.name }) : filter.bookId ? t(`none.book.${filter.kind}`) : t(`none.any.${filter.kind}`)}</p>
      {query && <small>{t('searchScope')}</small>}
      <div>
        <Button testId={ids.favorites.reset} variant="tonal" onClick={favorites.reset}>
          {t('reset')}
        </Button>
        <Button testId={ids.favorites.write} icon="plus" onClick={() => editFavoriteDialog.open({ text: query, onSaved: favorites.reset })}>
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
