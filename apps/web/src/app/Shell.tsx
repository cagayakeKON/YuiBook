import Modal from '@mui/material/Modal'
import { styled } from '@mui/material/styles'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { useData, useSettings } from '../data/index.ts'
import { openImport } from '../features/import/index.ts'
import { openJobs, useJobsEntry } from '../features/jobs/index.ts'
import { MiniPlayer, useMiniPlayer } from '../features/player/index.ts'
import { usePwa, usePwaController } from '../features/pwa/index.ts'
import { closeKeyShortcut, openInstallGuide, PhoneSettingsPage, settingsVisible, useAttention, useKeyShortcut } from '../features/settings/index.ts'
import { startPhoneSearch } from '../features/shelf/index.ts'
import { ids } from '../testids.ts'
import { miniPlayerSpace, rail, role } from '../theme/index.ts'
import { IconButton, PhoneBar, Ring, toast, toastOpen, useToastPlace, Wordmark } from '../ui/index.ts'
import { Rail } from './Rail.tsx'
import { Tabs } from './Tabs.tsx'
import { useSoftKeyboard } from './useSoftKeyboard.ts'

const Root = styled('div')(({ theme }) => ({
  position: 'relative',
  display: 'flex',
  height: '100%',
  overflow: 'hidden',
  background: role('surface'),
  '--rail': `${rail.wide}px`,
  '&[data-slim]': { '--rail': `${rail.slim}px` },
  // 播放条占的高度，画面下面要多留这么多空（和 MiniPlayer 共用尺寸，含安全区）
  '&[data-bar]': {
    '--bar-space': miniPlayerSpace.phone,
    [theme.breakpoints.up('sm')]: { '--bar-space': miniPlayerSpace.wide },
    '@media (max-height:560px) and (min-width:600px)': { '--bar-space': miniPlayerSpace.short },
  },
  // 手机软键盘展开时收起底部导航与迷你播放条占位，不中断播放，关闭后自动恢复
  '&[data-keyboard]': {
    '--phone-tabs-space': '0px',
    '--bar-space': '0px',
    '& [data-phone-tabs], & [data-mini-player-wrap]': { display: 'none' },
  },
  // 27 寸以上的屏幕坐得远，整体放大一点
  [theme.breakpoints.up('xl')]: { zoom: 1.15, '--zoom': 1.15 },
}))
const Main = styled('div')({ position: 'relative', flex: 1, minWidth: 0, height: '100%' })

/** 一级栏目共用的外壳。阅读画面不在里面，它占满整个屏幕 */
export function Shell() {
  const bar = useMiniPlayer()
  const slim = useSettings((s) => s.slimRail)
  const shortcut = useKeyShortcut()
  const keyboard = useSoftKeyboard(!shortcut)
  useToastPlace(bar ? 'page-bar' : 'page')
  return (
    <Root data-bar={bar ? '' : undefined} data-slim={slim ? '' : undefined} data-keyboard={keyboard ? '' : undefined}>
      <Rail />
      <Main>
        <Outlet />
      </Main>
      {bar && (
        <div data-mini-player-wrap="">
          <MiniPlayer />
        </div>
      )}
      {!shortcut && <Tabs />}
    </Root>
  )
}

/** 保留来源画面和焦点，尤其是书里的面板及尚未提交的对齐、提前准备窗口。
 * Modal 只隔离焦点和触摸，手机设置页自己处理唯一一层系统返回。 */
export function PhoneKeyShortcut() {
  const shortcut = useKeyShortcut()
  if (!shortcut) return null
  return (
    <KeyPage
      onNavigate={() => {
        closeKeyShortcut()
        shortcut.onNavigate?.()
      }}
    />
  )
}

function KeyPage({ onNavigate }: { onNavigate(): void }) {
  const { t } = useTranslation('settings')
  const keyboard = useSoftKeyboard()
  useToastPlace('page')
  return (
    <Modal open onClose={closeKeyShortcut}>
      <Root role="dialog" aria-modal="true" aria-label={t('phone.keys.serviceKeys')} data-keyboard={keyboard ? '' : undefined} sx={{ outline: 'none' }}>
        <Main>
          <PhoneSettingsPage open shortcut />
        </Main>
        <Tabs onNavigate={onNavigate} />
      </Root>
    </Modal>
  )
}

/** 只在书架空闲时提示一次，跳转到阅读页时收起，不挤走撤销、错误或登录提示。 */
function useInstallHint() {
  const { t } = useTranslation('pwa')
  const controller = usePwaController()
  const { canPrompt, standalone, installed, secureContext, nativeShell } = usePwa()
  useEffect(() => {
    if (nativeShell || standalone || installed || !secureContext) return
    let close: (() => void) | undefined
    const offer = () => {
      if (document.hidden || settingsVisible() || toastOpen() || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      if (!controller.takeInstallHint()) return
      const safari = controller.getSnapshot().guide === 'ios-safari'
      // 和 Safari 的首次导入引导共用一次提醒，仍可从设置里了解独立书架与账号同步。
      if (safari) controller.dismissImportGuide()
      close = toast(safari ? t('safariHint') : t('installHint'), {
        label: canPrompt ? t('action.install') : t('action.howToShort'),
        passing: true,
        aside: true,
        run: () => {
          if (controller.getSnapshot().canPrompt) void controller.triggerInstall()
          else openInstallGuide()
        },
      })
    }
    const timer = window.setTimeout(offer, 1200)
    document.addEventListener('visibilitychange', offer)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', offer)
      close?.()
    }
  }, [controller, canPrompt, standalone, installed, secureContext, nativeShell, t])
}

export function ShelfBar() {
  useInstallHint()
  const { t } = useTranslation(['common', 'shelf'])
  const hasBooks = useData((s) => s.library.books.length > 0)
  const jobs = useJobsEntry()
  const attention = useAttention()
  return (
    <PhoneBar>
      <Wordmark />
      {attention && <IconButton testId={attention.testId} label={attention.label} glyph={<Ring percent={100} icon={attention.icon} bad size={28} />} onClick={attention.open} />}
      {jobs && <IconButton testId={ids.jobs.open} data-state={jobs.state} label={jobs.label} glyph={<Ring {...jobs.ring} size={28} />} onClick={openJobs} />}
      {hasBooks && <IconButton testId={ids.shelf.phoneSearch} icon="search" label={t('shelf:search')} onClick={startPhoneSearch} />}
      <IconButton testId={ids.app.import} icon="plus" label={t('nav.import')} onClick={() => openImport()} />
    </PhoneBar>
  )
}
