import BottomNavigation from '@mui/material/BottomNavigation'
import BottomNavigationAction from '@mui/material/BottomNavigationAction'
import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { ids } from '../testids.ts'
import { role } from '../theme/index.ts'
import { Icon } from '../ui/index.ts'
import { NAV } from './navigation.ts'
import { useNav } from './useNav.ts'

const Root = styled(BottomNavigation)(({ theme }) => ({ position: 'absolute', zIndex: 11, inset: 'auto 0 0', [theme.breakpoints.up('sm')]: { display: 'none' } }))
const Indicator = styled('span')({
  position: 'relative',
  isolation: 'isolate',
  display: 'grid',
  placeItems: 'center',
  width: 60,
  height: 30,
  '.Mui-selected > &': { color: role('on-secondary-container'), '& svg': { strokeWidth: 2.1 } },
  '.Mui-selected > &::before': { content: '""', position: 'absolute', inset: 0, zIndex: -1, borderRadius: 16, background: role('secondary-container'), animation: 'indicator .32s cubic-bezier(.2,0,0,1)' },
})

/** 手机下面的导航 */
export function Tabs() {
  const { t } = useTranslation()
  const nav = useNav()
  return (
    <Root role="navigation" showLabels value={nav.current} aria-label={t('nav.label')} data-testid={ids.app.tabs}>
      {NAV.map((n) => (
        <BottomNavigationAction
          key={n.key}
          value={n.key}
          data-testid={n.testId}
          label={t(`nav.${n.key}`)}
          aria-current={nav.current === n.key ? 'page' : undefined}
          onClick={() => nav.open(n.key)}
          icon={
            <Indicator>
              <Icon name={n.icon} />
            </Indicator>
          }
        />
      ))}
    </Root>
  )
}
