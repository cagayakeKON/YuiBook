import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { FavoriteView } from '../../data/index.ts'
import { tagDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, elevation, ellipsis, heroSurface, motion, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Pressable } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { favorites } from './store.ts'

const Bar = styled('div')(({ theme }) => ({
  ...heroSurface,
  position: 'sticky',
  bottom: 'calc(24px + var(--bar-space,0px))',
  zIndex: 6,
  marginTop: 'auto',
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 64,
  padding: '4px 8px',
  borderRadius: corner.large,
  boxShadow: elevation.float,
  animation: `enter .26s ${motion.ease}`,
  // 放不下时，三样操作一起换到下一行
  flexWrap: 'wrap',
  '& > b': { flex: '1 1 auto', fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500, paddingLeft: 4, fontVariantNumeric: 'tabular-nums', ...ellipsis },
  // 手机上，和 iPad 横屏左边的那一栏里，挤一点才写得下选了几条
  [theme.containerQueries('page').down(480)]: { gap: 0, '& > .all': { minWidth: 44, paddingInline: 8 } },
  [theme.breakpoints.down('sm')]: { bottom: `calc(80px + ${SAFE_BOTTOM} + var(--bar-space,0px))` },
}))

const Tools = styled('div')({ display: 'flex', width: '100%', justifyContent: 'space-around' })
/** 图标下面写着做什么。这几样都会改很多条，不能只靠猜 */
const Tool = styled(Pressable)({
  flex: 'none',
  display: 'grid',
  justifyItems: 'center',
  gap: 2,
  minWidth: 60,
  padding: '6px 6px 4px',
  borderRadius: corner.panel,
  fontSize: typeSize.captionSmall,
  lineHeight: '16px',
  whiteSpace: 'nowrap',
  '&.Mui-disabled': { opacity: 0.42 },
})

const Header = styled('div')({ display: 'flex', alignItems: 'center', gap: 8, position: 'sticky', top: 0, zIndex: 5, background: 'var(--ground)', minHeight: 60, '& h1': { flex: 1, fontSize: typeSize.body, margin: 0 } })
export function PickHead({ shown, picked }: { shown: FavoriteView[]; picked: FavoriteView[] }) {
  const { t } = useTranslation('favorites')
  const count = picked.length
  const every = shown.length > 0 && count === shown.length
  return (
    <Header>
      <IconButton testId={ids.favorites.pickExit} icon="close" label={t('pick.exit')} onClick={favorites.stopPicking} />
      <h1 aria-live="polite" aria-atomic="true" data-testid={ids.favorites.pickCount}>
        {count ? t('pick.count', { count }) : t('pick.none')}
      </h1>
      <Button className="all" testId={ids.favorites.pickAll} onClick={() => favorites.pickAll(every ? [] : shown.map((v) => v.id))}>
        {every ? t('pick.nothing') : t('pick.all')}
      </Button>
    </Header>
  )
}
/** 选择多条时，下面的操作栏 */
export function PickBar({ picked }: { picked: FavoriteView[] }) {
  const { t } = useTranslation('favorites')
  const { copyTable, removeAll } = useFavoriteActions()
  const count = picked.length
  const keys = picked.map((v) => v.id)
  return (
    <Bar role="toolbar" aria-label={t('pick.label')} data-testid={ids.favorites.pickBar}>
      {' '}
      <Tools>
        <Tool data-testid={ids.favorites.pickTag} aria-label={t('pick.tag')} disabled={!count} onClick={() => tagDialog.open({ ids: keys, onSaved: favorites.stopPicking })}>
          <Icon name="tag" />
          {t('pick.tagShort')}
        </Tool>
        <Tool data-testid={ids.favorites.pickCopy} aria-label={t('pick.copy')} disabled={!count} onClick={() => void copyTable(picked)}>
          <Icon name="copy" />
          {t('pick.copyShort')}
        </Tool>
        <Tool
          data-testid={ids.favorites.pickRemove}
          aria-label={t('pick.remove')}
          disabled={!count}
          onClick={() => {
            removeAll(keys)
            favorites.stopPicking()
          }}
        >
          <Icon name="delete" />
          {t('pick.removeShort')}
        </Tool>
      </Tools>
    </Bar>
  )
}
