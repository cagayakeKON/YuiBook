import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteView, setFavoriteDisplay, useFavoriteDisplay } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, FullPageDialog, IconButton, Segmented, Switch } from '../../ui/index.ts'
import { Grid } from './Grid.tsx'

const Page = styled('div')({
  background: role('surface'),
  color: role('on-surface'),
  minHeight: '100%',
  padding: '0 14px',
  paddingBottom: `calc(24px + ${SAFE_BOTTOM})`,
  '& > header': { position: 'sticky', top: 0, zIndex: 1, background: 'inherit', display: 'flex', alignItems: 'center', gap: 6, paddingBlock: 8, marginInline: -6 },
  '& h1': { flex: 1, fontSize: typeSize.titleMedium, margin: 0, fontWeight: 600 },
  '& > h2': { fontSize: typeSize.caption, color: role('primary'), margin: '20px 14px 7px' },
  '& [inert]': { marginBottom: 16 },
})
const Block = styled('div')({
  background: role('paper'),
  padding: '0 16px',
  borderRadius: corner.inner,
  '& > div': { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 60, fontWeight: 500, fontSize: typeSize.bodySmall, paddingBlock: 6 },
  '& > div + div': { borderTop: `1px solid ${role('outline-variant')}` },
  '& .MuiToggleButtonGroup-root': { width: '65%', maxWidth: 196 },
  '& .MuiToggleButton-root': { flex: 1, paddingInline: 4, minHeight: 42, fontSize: typeSize.caption },
})
const noop = () => undefined
export function DisplaySettings({ list, columns, onColumns, onClose }: { list: FavoriteView[]; columns: FavoriteColumns; onColumns(n: FavoriteColumns): void; onClose(): void }) {
  const { t } = useTranslation(['favorites', 'common'])
  const display = useFavoriteDisplay()
  const quote = columns === 1 ? 'quote' : 'pairQuote'
  const first = list.find((v) => v.kind === 'word')
  const rows = first ? list.filter((v) => v.kind === 'word' && v.bookTitle === first.bookTitle).slice(0, columns * 2) : list.slice(0, columns)
  return (
    <FullPageDialog label={t('display.title')} onClose={onClose} testId={ids.favorites.displayPage}>
      <Page>
        <header>
          <IconButton testId={ids.favorites.displayBack} icon="back" label={t('common:action.back')} onClick={onClose} />
          <h1>{t('display.title')}</h1>
          <Button testId={ids.favorites.displayDone} onClick={onClose}>
            {t('display.done')}
          </Button>
        </header>
        <div inert aria-hidden="true">
          <Grid mobile={display} list={rows} columns={columns} origin={display[quote]} mixed={false} current={null} picked={null} query="" onOpen={noop} onMenu={noop} onRemove={noop} />
        </div>
        <Block>
          <div>
            {t('columns.label')}
            <Segmented
              testId={ids.favorites.columns}
              label={t('columns.label')}
              value={columns}
              onChange={onColumns}
              options={[
                { value: 1, label: t('columns.1') },
                { value: 2, label: t('columns.2') },
              ]}
            />
          </div>
          <div>
            {t('display.density')}
            <Segmented
              testId={ids.favorites.density}
              label={t('display.density')}
              value={display.compact ? 'compact' : 'normal'}
              onChange={(n) => setFavoriteDisplay({ compact: n === 'compact' })}
              options={[
                { value: 'normal', label: t('display.normal') },
                { value: 'compact', label: t('display.compact') },
              ]}
            />
          </div>
        </Block>
        <h2>{t('display.content')}</h2>
        <Block>
          {(
            [
              ['reading', ids.favorites.showReading, t('display.reading')],
              ['meaning', ids.favorites.showMeaning, t('display.meaning')],
              ['tags', ids.favorites.showTags, t('display.tags')],
              [quote, ids.favorites.showQuote, t('display.quote')],
            ] as const
          ).map(([k, testId, label]) => (
            <div key={k}>
              {label}
              <Switch testId={testId} label={label} checked={display[k]} onChange={(v) => setFavoriteDisplay({ [k]: v })} />
            </div>
          ))}
        </Block>
      </Page>
    </FullPageDialog>
  )
}
