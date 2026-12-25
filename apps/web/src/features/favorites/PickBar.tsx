import { styled } from '@mui/material/styles'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { FavoriteView } from '../../data/index.ts'
import { tagDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, elevation, ellipsis, heroSurface, motion, SAFE_BOTTOM, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Pressable } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { favorites, useFavorites } from './store.ts'

/** 浮在列表上面，不占列表的位置，所以开始选、选完，列表一点都不动 */
const Float = styled('div')(({ theme }) => ({
  position: 'absolute',
  zIndex: 6,
  inset: 'auto 0 calc(24px + var(--bar-space,0px))',
  display: 'flex',
  justifyContent: 'center',
  padding: '0 16px',
  pointerEvents: 'none',
  [theme.breakpoints.down('sm')]: { bottom: `calc(80px + ${SAFE_BOTTOM} + var(--bar-space,0px))`, padding: '0 8px' },
}))
const Bar = styled('div')(({ theme }) => ({
  ...heroSurface,
  pointerEvents: 'auto',
  width: '100%',
  maxWidth: 620,
  display: 'grid',
  gridTemplateColumns: 'auto minmax(0,1fr) auto auto',
  alignItems: 'center',
  gap: '0 4px',
  padding: '6px 10px',
  borderRadius: corner.large,
  boxShadow: elevation.float,
  animation: `enter .26s ${motion.ease}`,
  '& > p': { margin: 0, fontSize: typeSize.bodySmall, lineHeight: '20px', fontWeight: 500, fontVariantNumeric: 'tabular-nums', '& > span': { display: 'block', ...ellipsis }, '& > small': { display: 'block', fontSize: typeSize.captionSmall, lineHeight: '18px', fontWeight: 400, opacity: 0.8, ...ellipsis } },
  '& > .tools': { display: 'flex' },
  // 手机上三样操作一起到第二行，每样都宽一点
  [theme.breakpoints.down('sm')]: { gridTemplateColumns: 'auto minmax(0,1fr) auto', padding: '4px 6px 6px', '& > .tools': { gridColumn: '1/-1', '& > *': { flex: 1 } } },
}))
/** 图标下面写着做什么。这几样都会改很多条，不能只靠猜 */
const Tool = styled(Pressable)({
  display: 'grid',
  justifyItems: 'center',
  gap: 2,
  minWidth: 68,
  padding: '6px 6px 4px',
  borderRadius: corner.panel,
  fontSize: typeSize.captionSmall,
  lineHeight: '16px',
  whiteSpace: 'nowrap',
  '&.Mui-disabled': { opacity: 0.42 },
})

interface PickBarProps {
  /** 画面上现在有的，从上到下 */
  keys: readonly string[]
  /** 选中的，筛掉了的也算 */
  chosen: FavoriteView[]
  onExit(): void
}
/** 选择多条：选了几条、全选、能做什么、退出，都在这一条里 */
export function PickBar({ keys, chosen, onExit }: PickBarProps) {
  const { t } = useTranslation('favorites')
  const { copyTable, removeAll } = useFavoriteActions()
  const exit = useRef<HTMLButtonElement>(null)
  // 从“更多”菜单开始选的，那个按钮已经收起来了，焦点接到这里
  useEffect(() => {
    if (useFavorites.getState().last === null) exit.current?.focus({ preventScroll: true })
  }, [])
  const count = chosen.length
  const picked = chosen.map((v) => v.id)
  const seen = keys.filter((id) => picked.includes(id)).length
  const every = keys.length > 0 && seen === keys.length
  return (
    <Float>
      <Bar role="toolbar" aria-label={t('pick.label')} data-testid={ids.favorites.pickBar}>
        <IconButton ref={exit} testId={ids.favorites.pickExit} icon="close" size="medium" label={t('pick.exit')} onClick={onExit} />
        <p aria-live="polite" aria-atomic="true" data-testid={ids.favorites.pickCount}>
          <span>{count ? t('pick.count', { count }) : t('pick.none')}</span>
          {count > seen && <small>{t('pick.hidden', { count: count - seen })}</small>}
        </p>
        <Button testId={ids.favorites.pickAll} disabled={!keys.length} onClick={() => favorites.pickAll(keys, !every)}>
          {every ? t('pick.nothing') : t('pick.all')}
        </Button>
        <div className="tools">
          <Tool data-testid={ids.favorites.pickTag} aria-label={t('pick.tag')} disabled={!count} onClick={() => tagDialog.open({ ids: picked, onSaved: onExit })}>
            <Icon name="tag" />
            {t('pick.tagShort')}
          </Tool>
          <Tool data-testid={ids.favorites.pickCopy} aria-label={t('pick.copy')} disabled={!count} onClick={() => void copyTable(chosen)}>
            <Icon name="copy" />
            {t('pick.copyShort')}
          </Tool>
          <Tool
            data-testid={ids.favorites.pickRemove}
            aria-label={t('pick.remove')}
            disabled={!count}
            onClick={() => {
              removeAll(picked)
              onExit()
            }}
          >
            <Icon name="delete" />
            {t('pick.removeShort')}
          </Tool>
        </div>
      </Bar>
    </Float>
  )
}
