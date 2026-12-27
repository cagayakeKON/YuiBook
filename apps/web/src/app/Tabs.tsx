import BottomNavigation from '@mui/material/BottomNavigation'
import BottomNavigationAction from '@mui/material/BottomNavigationAction'
import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { useSettingsAlert } from '../features/settings/index.ts'
import { ids } from '../testids.ts'
import { role } from '../theme/index.ts'
import { Icon } from '../ui/index.ts'
import { NAV } from './navigation.ts'
import { useNav } from './useNav.ts'

const Root = styled(BottomNavigation)(({ theme }) => ({
  position: 'absolute',
  zIndex: 11,
  inset: 'auto 0 0',
  [theme.breakpoints.up('sm')]: { display: 'none' },
}))
const Indicator = styled('span')({
  position: 'relative',
  isolation: 'isolate',
  display: 'grid',
  placeItems: 'center',
  width: 60,
  height: 30,
  '&[data-alert]::after': { content: '""', position: 'absolute', top: 2, right: 15, width: 8, height: 8, borderRadius: '50%', background: role('error'), boxShadow: `0 0 0 2px ${role('paper')}` },
  '.Mui-selected > &': { color: role('on-secondary-container'), '& svg': { strokeWidth: 2.1 } },
  '.Mui-selected > &::before': { content: '""', position: 'absolute', inset: 0, zIndex: -1, borderRadius: 16, background: role('secondary-container'), animation: 'indicator .32s cubic-bezier(.2,0,0,1)' },
})

/** 手机一级页面共用图标底栏，栏目名称供读屏使用。 */
export function Tabs({ onNavigate }: { onNavigate?(): void } = {}) {
  const { t } = useTranslation()
  const nav = useNav()
  const current = onNavigate ? 'settings' : nav.current
  const alert = useSettingsAlert()
  return (
    <Root role="navigation" value={current} aria-label={t('nav.label')} data-testid={ids.app.tabs} data-phone-tabs="">
      {NAV.map((n) => (
        <BottomNavigationAction
          key={n.key}
          value={n.key}
          data-testid={n.testId}
          aria-label={n.key === 'settings' && alert ? `${t('nav.settings')} · ${alert}` : t(`nav.${n.key}`)}
          aria-current={current === n.key ? 'page' : undefined}
          onClick={() => {
            onNavigate?.()
            nav.open(n.key)
          }}
          icon={
            <Indicator data-alert={n.key === 'settings' && alert ? '' : undefined}>
              <Icon name={n.icon} />
            </Indicator>
          }
        />
      ))}
    </Root>
  )
}
