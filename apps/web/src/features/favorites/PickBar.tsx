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
const Bar = styled('div')(({ theme }) => ({
  flex: 'none',
  display: 'flex',
  justifyContent: 'center',
  gap: 8,
  padding: '6px 10px',
  background: role('paper'),
  borderTop: `1px solid ${RULE}`,
  '& > button': { flex: '0 1 150px' },
  [theme.breakpoints.down('sm')]: { gap: 0, margin: '0 -10px', '& > button': { flex: 1 } },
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
export function PickBar({ chosen, onExit }: { /** 选中的，现在看不见的也算 */ chosen: FavoriteView[]; onExit(): void }) {
  const { t } = useTranslation('favorites')
  const { copyTable, removeAll } = useFavoriteActions()
  const picked = chosen.map((v) => v.id)
  const none = !picked.length
  return (
    <Bar role="toolbar" aria-label={t('pick.actions')}>
      <Tool data-testid={ids.favorites.pickTag} disabled={none} onClick={() => tagDialog.open({ ids: picked, onSaved: onExit })}>
        <Icon name="tag" />
        {t('pick.tag')}
      </Tool>
      <Tool data-testid={ids.favorites.pickCopy} disabled={none} onClick={() => void copyTable(chosen)}>
        <Icon name="copy" />
        {t('pick.copy')}
      </Tool>
      <Tool
        data-testid={ids.favorites.pickRemove}
        data-danger=""
        disabled={none}
        onClick={() => {
          removeAll(picked)
          onExit()
        }}
      >
        <Icon name="delete" />
        {t('pick.remove')}
      </Tool>
    </Bar>
  )
}
