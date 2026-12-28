import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type FavoriteColumns, type FavoriteLayout, type FavoriteOrder, favoriteQuoteKey, setFavoriteDisplay, useFavoriteDisplay } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, elevation, phonePaper, role, SAFE_BOTTOM, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, typeSize, wellColor } from '../../theme/index.ts'
import { Button, FullPageDialog, IconButton, Leaving, type MenuControl, Popup, Segmented, Switch } from '../../ui/index.ts'

const Page = styled('div')({
  ...phonePaper(252),
  color: role('on-surface'),
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  '--edge': 'clamp(17px,5.5vw,24px)',
  paddingInline: `${SAFE_LEFT} ${SAFE_RIGHT}`,
  '& > header': { display: 'flex', alignItems: 'center', gap: 2, flex: 'none', padding: `calc(6px + ${SAFE_TOP}) var(--edge) 2px calc(var(--edge) - 13px)`, minHeight: `calc(60px + ${SAFE_TOP})`, background: 'var(--phone-header, transparent)' },
  '& > section': { padding: `0 var(--edge) calc(24px + ${SAFE_BOTTOM})`, overflowY: 'auto', minHeight: 0, overscrollBehavior: 'contain', scrollbarWidth: 'thin' },
  '& .MuiToggleButtonGroup-root > .MuiToggleButton-root': { whiteSpace: 'normal', overflowWrap: 'anywhere', height: 'auto', minHeight: 44, lineHeight: 1.4, minWidth: 0 },
  // 限制 MUI 隐形输入框的横向溢出，保留开关上下的扩展点击区。
  '& .MuiSwitch-root': { overflow: 'clip', overflowClipMargin: '6px' },
  '& h1': { flex: 1, minWidth: 0, fontSize: typeSize.title, margin: 0, fontWeight: 650, lineHeight: 1.3, overflowWrap: 'anywhere' },
  '& h2': { display: 'flex', alignItems: 'center', gap: 12, fontSize: typeSize.captionSmall, color: role('primary'), margin: '22px 0 5px', fontWeight: 600, lineHeight: '22px', '&::after': { content: '""', flex: 1, height: 1, background: `color-mix(in srgb,${role('outline-variant')} 54%,transparent)` } },
  '& h2:first-child': { marginTop: 12, marginBottom: 11 },
  '& > section > div': { background: 'transparent', padding: 0, borderRadius: 0, '& > div': { minHeight: 56, flexWrap: 'wrap', gap: 6, paddingBlock: 8, fontSize: typeSize.body } },
  '& > section .MuiToggleButtonGroup-root': { padding: 3 },
  '& > section .MuiToggleButton-root': { fontSize: typeSize.captionSmall, fontWeight: 500, minHeight: 40, '&[aria-pressed=true]': { fontWeight: 600 } },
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
const SortBlock = styled(Block)({
  padding: 8,
  '& .MuiToggleButtonGroup-root': { width: '100%', maxWidth: 'none' },
  '& .MuiToggleButton-root': { flex: 1, paddingInline: 6, minHeight: 42, fontSize: typeSize.caption },
})
const Panel = styled('div')({
  '& > h2': { margin: '0 0 8px', fontSize: typeSize.bodyLarge, fontWeight: 600 },
  '& > h3': { fontSize: typeSize.caption, color: role('primary'), margin: '14px 0 4px' },
  '& > div': { background: 'none', padding: 0, '& > div': { minHeight: 48, paddingBlock: 2 } },
  '& small': { display: 'block', color: role('on-surface-variant'), fontSize: typeSize.captionSmall },
})
const Columns = styled('div')({
  display: 'flex',
  width: '65%',
  maxWidth: 196,
  gap: 2,
  padding: 3,
  borderRadius: corner.panel,
  background: wellColor,
  '& > button': { flex: 1, height: 36, borderRadius: corner.control, '--icon-fg': role('on-surface-variant'), '&::after': { inset: '-4px -1px' } },
  '& > button[aria-pressed=true]': { '--pressed-fg': role('primary'), backgroundColor: `light-dark(${role('paper')},${role('surface-container-highest')})`, boxShadow: elevation.low },
  '& > button[data-kept]': { '--icon-fg': role('primary') },
})
interface DisplayProps {
  control: MenuControl
  layout: FavoriteLayout
  chosen: FavoriteColumns
  columns: FavoriteColumns
  order: FavoriteOrder
  onColumns(n: FavoriteColumns): void
  onOrder(order: FavoriteOrder): void
}
export function DisplaySettings({ control, layout, chosen, columns, order, onColumns, onOrder }: DisplayProps) {
  const { t } = useTranslation(['favorites', 'common'])
  const display = useFavoriteDisplay((state) => state[layout])
  const quote = favoriteQuoteKey(columns)
  const phone = layout === 'phone'
  const kept = chosen !== columns ? t('columns.kept', { name: t(`columns.${chosen}`) }) : ''
  const controls = (
    <>
      <Block>
        <div>
          {t('columns.label')}
          {phone ? (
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
          ) : (
            <Columns role="group" aria-label={t('columns.label')}>
              {([1, 2, 3] as const).map((n) => (
                <IconButton
                  key={n}
                  testId={ids.favorites.columns}
                  data-id={n}
                  data-kept={chosen === n && kept ? '' : undefined}
                  icon={n === 1 ? 'oneColumn' : n === 2 ? 'twoColumns' : 'threeColumns'}
                  iconSize={18}
                  pressed={columns === n}
                  label={chosen === n && kept ? kept : t(`columns.${n}`)}
                  onClick={() => onColumns(n)}
                />
              ))}
            </Columns>
          )}
        </div>
        {!phone && kept && <small>{kept}</small>}
        <div>
          {t('practice.flags')}
          <Segmented testId={ids.favorites.reviewDisplay} label={t('practice.flags')} value={display.flags ?? 'auto'} onChange={(flags) => setFavoriteDisplay(layout, { flags })} options={(['auto', 'always', 'never'] as const).map((value) => ({ value, label: t(`practice.${value}`) }))} />
        </div>
        <div>
          {t('display.density')}
          <Segmented
            testId={ids.favorites.density}
            label={t('display.density')}
            value={display.compact ? 'compact' : 'normal'}
            onChange={(n) => setFavoriteDisplay(layout, { compact: n === 'compact' })}
            options={[
              { value: 'normal', label: t('display.normal') },
              { value: 'compact', label: t('display.compact') },
            ]}
          />
        </div>
      </Block>
      {phone ? <h2>{t('display.content')}</h2> : <h3>{t('display.content')}</h3>}
      <Block>
        {(
          [
            ['reading', ids.favorites.showReading, t('display.reading')],
            ['meaning', ids.favorites.showMeaning, t('display.meaning')],
            ['tags', ids.favorites.showTags, t('display.tags')],
            [quote, ids.favorites.showQuote, t('display.quote')],
          ] as const
        ).map(([k, testId, label]) => (
          <div key={testId}>
            {label}
            <Switch testId={testId} label={label} checked={display[k]} onChange={(v) => setFavoriteDisplay(layout, { [k]: v })} />
          </div>
        ))}
      </Block>
    </>
  )
  if (!phone)
    return (
      <Popup control={control} testId={ids.favorites.displayPage} label={t('display.title')} width={332}>
        <Panel>
          <h2>{t('display.title')}</h2>
          {controls}
        </Panel>
      </Popup>
    )
  return (
    <Leaving>
      {control.place && (
        <FullPageDialog label={t('display.settingsTitle')} onClose={control.close} testId={ids.favorites.displayPage}>
          <Page>
            <header>
              <IconButton testId={ids.favorites.displayBack} icon="back" label={t('common:action.back')} onClick={control.close} />
              <h1>{t('display.settingsTitle')}</h1>
              <Button testId={ids.favorites.displayDone} onClick={control.close}>
                {t('display.done')}
              </Button>
            </header>
            <section>
              <h2>{t('order.title')}</h2>
              <SortBlock>
                <Segmented<FavoriteOrder>
                  testId={ids.favorites.sort}
                  label={t('order.title')}
                  value={order}
                  onChange={onOrder}
                  options={[
                    { value: 'recent', label: t('order.recent') },
                    { value: 'oldest', label: t('order.oldest') },
                    { value: 'book', label: t('order.book') },
                  ]}
                />
              </SortBlock>
              <h2>{t('display.title')}</h2>
              {controls}
            </section>
          </Page>
        </FullPageDialog>
      )}
    </Leaving>
  )
}
