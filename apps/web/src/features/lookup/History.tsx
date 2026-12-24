import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { clearLookups, forgetLookup, getData, historyRef, lookupHistory, run, useDataShallow } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { BookText, Button, IconButton, IndexList, IndexRow, Section, SectionHead, toast } from '../../ui/index.ts'
import { lookup } from './store.ts'

const List = styled(IndexList)(({ theme }) => ({
  '& > li > .remove': { marginRight: -8 },
  // 用鼠标时，指着这一行才出现
  '@media (hover: hover)': { '& > li > .remove': { opacity: 0 }, '& > li:hover > .remove, & > li > .remove:focus-visible': { opacity: 1 } },
  [theme.containerQueries('page').up(1000)]: {
    columnCount: 2,
    columnGap: 56,
    '& > li': { breakInside: 'avoid', borderBottom: `1px solid ${role('outline-variant')}` },
    '& > li + li': { borderTop: 0 },
  },
}))
const SHORT = 12

/** 查过的。打字时只留对得上的 */
export function History({ query, few }: { query: string; few: number }) {
  const { t } = useTranslation(['lookup', 'common'])
  const [all, setAll] = useState(false)
  const list = useDataShallow((s) => lookupHistory(s, query))
  if (!list.length) return null
  const undo = (text: string, back: () => void) => toast(text, { label: t('common:action.undo'), run: back })
  return (
    <Section>
      <SectionHead>
        <h2>{query.trim() ? t('history.matching') : t('history.title')}</h2>
        {!query.trim() && (
          <Button testId={ids.lookup.historyClear} sx={{ mr: -3 }} onClick={() => undo(t('history.cleared', { count: list.length }), run(clearLookups({})))}>
            {t('history.clear')}
          </Button>
        )}
      </SectionHead>
      <List>
        {(all ? list : list.slice(0, few)).map((x) => (
          <li key={x.id}>
            <IndexRow look="history" data-testid={ids.lookup.history} data-id={x.query} onClick={() => lookup.open(historyRef(getData(), x), { history: x })}>
              <BookText as="b" lang={x.lang}>
                {x.query}
              </BookText>
              <span>{x.meaning}</span>
            </IndexRow>
            <IconButton
              className="remove"
              testId={ids.lookup.historyRemove}
              data-id={x.query}
              icon="close"
              iconSize={20}
              label={t('history.remove', { query: x.query })}
              hint={t('history.removeShort')}
              onClick={() => undo(t('history.removed', { query: x.query.length > SHORT ? `${x.query.slice(0, SHORT)}…` : x.query }), run(forgetLookup({ id: x.id })))}
            />
          </li>
        ))}
      </List>
      {!all && list.length > few && (
        <Button testId={ids.lookup.historyAll} sx={{ m: '12px 0 0 -12px' }} onClick={() => setAll(true)}>
          {t('history.all', { count: list.length })}
        </Button>
      )}
    </Section>
  )
}
