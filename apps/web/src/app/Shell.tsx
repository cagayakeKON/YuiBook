import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { useData, useSettings } from '../data/index.ts'
import { openImport } from '../features/import/index.ts'
import { openJobs, useJobsEntry } from '../features/jobs/index.ts'
import { MiniPlayer, useMiniPlayer } from '../features/player/index.ts'
import { openSettings, useAttention } from '../features/settings/index.ts'
import { startShelfSearch } from '../features/shelf/index.ts'
import { ids } from '../testids.ts'
import { rail, role } from '../theme/index.ts'
import { IconButton, PhoneBar, Ring, useToastPlace, Wordmark } from '../ui/index.ts'
import { Rail } from './Rail.tsx'
import { Tabs } from './Tabs.tsx'

const Root = styled('div')(({ theme }) => ({
  position: 'relative',
  display: 'flex',
  height: '100%',
  overflow: 'hidden',
  background: role('surface'),
  '--rail': `${rail.wide}px`,
  '&[data-slim]': { '--rail': `${rail.slim}px` },
  // 播放条占的高度，画面下面要多留这么多空
  '&[data-bar]': { '--bar-space': '76px' },
  // 27 寸以上的屏幕坐得远，整体放大一点
  [theme.breakpoints.up('xl')]: { zoom: 1.15, '--zoom': 1.15 },
}))
const Main = styled('div')({ position: 'relative', flex: 1, height: '100%' })

/** 书架、收藏、查询共用的外壳。阅读画面不在里面，它占满整个屏幕 */
export function Shell() {
  const bar = useMiniPlayer()
  const slim = useSettings((s) => s.slimRail)
  useToastPlace(bar ? 'page-bar' : 'page')
  return (
    <Root data-bar={bar ? '' : undefined} data-slim={slim ? '' : undefined}>
      <Rail />
      <Main>
        <Outlet />
      </Main>
      {bar && <MiniPlayer />}
      <Tabs />
    </Root>
  )
}

export function ShelfBar() {
  const { t } = useTranslation(['common', 'shelf'])
  const hasBooks = useData((s) => s.library.books.length > 0)
  const jobs = useJobsEntry()
  const attention = useAttention()
  return (
    <PhoneBar>
      <Wordmark />
      {attention && <IconButton testId={attention.testId} label={attention.label} glyph={<Ring percent={100} icon={attention.icon} bad size={28} />} onClick={attention.open} />}
      {jobs && <IconButton testId={ids.jobs.open} data-state={jobs.state} label={jobs.label} glyph={<Ring {...jobs.ring} size={28} />} onClick={openJobs} />}
      <IconButton testId={ids.app.settings} icon="settings" label={t('nav.settings')} onClick={() => openSettings()} />
      {hasBooks && <IconButton testId={ids.shelf.phoneSearch} icon="search" label={t('shelf:search')} onClick={startShelfSearch} />}
      <IconButton testId={ids.app.import} icon="plus" label={t('nav.import')} onClick={() => openImport()} />
    </PhoneBar>
  )
}
