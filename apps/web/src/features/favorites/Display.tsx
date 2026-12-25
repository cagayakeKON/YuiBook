import type { Theme } from '@mui/material/styles'
import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { useLayoutEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Columns, setSettings, useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { IconButton, Popup, Segmented, useMenu } from '../../ui/index.ts'
import { shownColumns } from './place.ts'

const Row = styled('div')({
  '& > h2': { margin: '0 0 8px', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 600 },
  '& + &': { marginTop: 16 },
  '& > .MuiToggleButtonGroup-root': { display: 'flex', '& > *': { flex: 1 } },
  '& > p': { margin: '8px 0 0', fontSize: typeSize.caption, lineHeight: '18px', color: role('on-surface-variant') },
})
const ALL: readonly Columns[] = [1, 2, 3]

/** 收藏列表的样子：栏数、密度、先后，各管各的，选过的都记着 */
export function Display() {
  const { t } = useTranslation('favorites')
  const compact = useSettings((s) => s.compactFavorites)
  const wanted = useSettings((s) => s.favoriteColumns)
  const order = useSettings((s) => s.favoriteOrder)
  // 手机的宽度最多两栏
  const phone = useMediaQuery((theme: Theme) => theme.breakpoints.down('sm'))
  const choices = phone ? ALL.slice(0, 2) : ALL
  const menu = useMenu()
  const open = menu.place !== null
  // 眼前真的排了几栏。旁边开着详情时，可能放不下选的那么多
  const [real, setReal] = useState(1)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 选了别的就重新看一次
  useLayoutEffect(() => {
    if (open) setReal(shownColumns())
  }, [open, wanted, compact])
  const most = choices.at(-1) ?? 1
  const chosen = Math.min(wanted ?? real, most) as Columns
  return (
    <>
      <IconButton testId={ids.favorites.display} icon="columns" size="medium" label={t('display.title')} aria-haspopup="dialog" aria-expanded={open} onClick={menu.open} />
      <Popup control={menu} testId={ids.favorites.displayPanel} label={t('display.title')}>
        <Row>
          <h2>{t('display.columns')}</h2>
          <Segmented testId={ids.favorites.columns} label={t('display.columns')} value={chosen} options={choices.map((n) => ({ value: n, label: n }))} onChange={(n) => setSettings({ favoriteColumns: n })} />
          {real < chosen ? <p role="status">{t('display.fewer', { count: real })}</p> : phone && chosen > 1 && <p>{t('display.long')}</p>}
        </Row>
        <Row>
          <h2>{t('display.density')}</h2>
          <Segmented testId={ids.favorites.density} label={t('display.density')} value={compact ? 'compact' : 'standard'} options={(['standard', 'compact'] as const).map((v) => ({ value: v, label: t(`display.${v}`) }))} onChange={(v) => setSettings({ compactFavorites: v === 'compact' })} />
        </Row>
        <Row>
          <h2>{t('display.order')}</h2>
          <Segmented testId={ids.favorites.order} label={t('display.order')} value={order} options={(['recent', 'book'] as const).map((v) => ({ value: v, label: t(`display.${v}`) }))} onChange={(v) => setSettings({ favoriteOrder: v })} />
        </Row>
      </Popup>
    </>
  )
}
