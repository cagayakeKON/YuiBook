import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { FavoriteView } from '../../data/index.ts'
import { tagDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, elevation, ellipsis, heroSurface, motion, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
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
  minHeight: 60,
  padding: '0 10px',
  borderRadius: corner.large,
  boxShadow: elevation.float,
  animation: `enter .26s ${motion.ease}`,
  '& > b': { flex: 1, fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500, paddingLeft: 4, fontVariantNumeric: 'tabular-nums', ...ellipsis },
  [theme.breakpoints.down('sm')]: { bottom: `calc(80px + ${SAFE_BOTTOM} + var(--bar-space,0px))` },
}))

/** 选择多条时，下面的操作栏 */
export function PickBar({ shown, picked }: { shown: FavoriteView[]; picked: FavoriteView[] }) {
  const { t } = useTranslation('favorites')
  const { copyTable, removeAll } = useFavoriteActions()
  const count = picked.length
  const every = shown.length > 0 && shown.every((v) => picked.includes(v))
  const keys = picked.map((v) => v.id)
  return (
    <Bar role="toolbar" aria-label={t('pick.label')} data-testid={ids.favorites.pickBar}>
      <IconButton testId={ids.favorites.pickExit} icon="close" label={t('pick.exit')} onClick={favorites.stopPicking} />
      <b role="status" data-testid={ids.favorites.pickCount}>
        {count ? t('pick.count', { count }) : t('pick.none')}
      </b>
      <Button testId={ids.favorites.pickAll} onClick={() => favorites.pickAll(every ? [] : shown.map((v) => v.id))}>
        {every ? t('pick.nothing') : t('pick.all')}
      </Button>
      <IconButton testId={ids.favorites.pickTag} icon="tag" label={t('pick.tag')} disabled={!count} onClick={() => tagDialog.open({ ids: keys, onSaved: favorites.stopPicking })} />
      <IconButton testId={ids.favorites.pickCopy} icon="copy" label={t('pick.copy')} disabled={!count} onClick={() => void copyTable(picked)} />
      <IconButton
        testId={ids.favorites.pickRemove}
        icon="delete"
        label={t('pick.remove')}
        disabled={!count}
        onClick={() => {
          removeAll(keys)
          favorites.stopPicking()
        }}
      />
    </Bar>
  )
}
