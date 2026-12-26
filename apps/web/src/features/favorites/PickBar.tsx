import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { FavoriteView } from '../../data/index.ts'
import { tagDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Icon, Pressable } from '../../ui/index.ts'
import { useFavoriteActions } from './actions.ts'
import { RULE } from './look.ts'

/** 停在列表下面，占着自己的位置，不压住最后几条 */
const Root = styled('div')(({ theme }) => ({
  flex: 'none',
  background: role('paper'),
  borderTop: `1px solid ${RULE}`,
  [theme.breakpoints.down('sm')]: { margin: '0 -10px' },
}))
const Notice = styled('p')({
  margin: 0,
  padding: '6px 14px 0',
  textAlign: 'center',
  fontSize: typeSize.captionSmall,
  lineHeight: '18px',
  color: role('on-surface-variant'),
  '&[data-state=blocked]': { fontWeight: 500 },
})
const Bar = styled('div')(({ theme }) => ({
  display: 'flex',
  justifyContent: 'center',
  gap: 8,
  padding: '6px 10px',
  '& > button': { flex: '0 1 150px' },
  [theme.breakpoints.down('sm')]: { gap: 0, '& > button': { flex: 1 } },
}))
/** 图标旁边写着做什么。这几样都会改很多条，不能只靠猜 */
const Tool = styled(Pressable)(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  minHeight: 48,
  padding: '4px 8px',
  fontSize: typeSize.caption,
  lineHeight: '18px',
  fontWeight: 500,
  '& > svg': { width: 20, height: 20 },
  '&[data-danger]': { color: role('error') },
  '&.Mui-disabled': { opacity: 0.42 },
  [theme.breakpoints.down('sm')]: { flexDirection: 'column', gap: 2, fontSize: typeSize.captionSmall },
}))

/** 选了多条以后能做什么。选了几条、全选、退出在标题那一行 */
export function PickBar({ chosen, hidden = 0, onExit }: { /** 选中的，现在看不见的也算 */ chosen: FavoriteView[]; hidden?: number; onExit(): void }) {
  const { t } = useTranslation('favorites')
  const { copyTable, removeAll } = useFavoriteActions()
  const picked = chosen.map((v) => v.id)
  const none = !picked.length
  const hiddenOnly = chosen.length > 0 && hidden === chosen.length
  const blocked = none || hiddenOnly
  return (
    <Root>
      {hidden > 0 && (
        <Notice role="status" data-testid={ids.favorites.pickNotice} data-state={hiddenOnly ? 'blocked' : 'mixed'}>
          {hiddenOnly ? t('pick.allHidden', { count: chosen.length }) : t('pick.withHidden', { count: chosen.length, hidden })}
        </Notice>
      )}
      <Bar role="toolbar" aria-label={t('pick.actions')}>
        <Tool data-testid={ids.favorites.pickTag} disabled={blocked} onClick={() => tagDialog.open({ ids: picked, ...(hidden > 0 ? { hidden } : {}), onSaved: onExit })}>
          <Icon name="tag" />
          {t('pick.tag')}
        </Tool>
        <Tool data-testid={ids.favorites.pickCopy} disabled={blocked} onClick={() => void copyTable(chosen, hidden)}>
          <Icon name="copy" />
          {t('pick.copy')}
        </Tool>
        <Tool
          data-testid={ids.favorites.pickRemove}
          data-danger=""
          disabled={blocked}
          onClick={() => {
            removeAll(picked, hidden)
            onExit()
          }}
        >
          <Icon name="delete" />
          {t('pick.remove')}
        </Tool>
      </Bar>
    </Root>
  )
}
