import ButtonBase from '@mui/material/ButtonBase'
import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import type { MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { allFavorites, faceOf, percentOf, positionOf, recentBooks, setSettings, useData, useDataShallow, useSettings } from '../data/index.ts'
import { openImport } from '../features/import/index.ts'
import { openJobs, useJobsEntry } from '../features/jobs/index.ts'
import { installDialog, usePwa, usePwaController } from '../features/pwa/index.ts'
import { openRailSettings, setDark, useAttention, useDark } from '../features/settings/index.ts'
import { bookActions } from '../features/shelf/index.ts'
import { paths, useGo } from '../navigation.ts'
import { canShowInstallInvite } from '../platform/index.ts'
import { ids } from '../testids.ts'
import { ellipsis, hideScrollbar, hitArea, rail, role } from '../theme/index.ts'
import { BookText, holdable, Icon, IconButton, Ring, Seal, useLongPress, Wordmark } from '../ui/index.ts'
import { NAV } from './navigation.ts'
import { useNav } from './useNav.ts'

/** 展开的样子只在宽屏上有，用 data-wide 标出来；窄的样子是默认的 */
const wide = (theme: Theme, style: CSSObject): CSSObject => ({ '[data-wide] &': { [theme.breakpoints.up('lg')]: style } })

const Root = styled('nav')(({ theme }) => ({
  ...hideScrollbar,
  display: 'none',
  flex: 'none',
  flexDirection: 'column',
  // 没有标志那一行时，第一个图标和旁边画面的上边对齐
  padding: '24px 12px 12px',
  overflow: 'hidden auto',
  color: role('on-surface-variant'),
  background: role('surface'),
  [theme.breakpoints.up('sm')]: { display: 'flex', width: rail.narrow },
  [theme.breakpoints.up('lg')]: { width: rail.slim, paddingTop: 20, '&[data-wide]': { width: rail.wide } },
  '@media (max-height:560px)': { paddingTop: 10 },
}))
/** 标志和收窄的按钮。只有宽屏上有，别的时候整行都不占地方 */
const Head = styled('div')(({ theme }) => ({
  display: 'none',
  flex: 'none',
  alignItems: 'center',
  justifyContent: 'center',
  height: 40,
  marginBottom: 24,
  '& > [role=img]': { display: 'none' },
  [theme.breakpoints.up('lg')]: { display: 'flex' },
  '@media (max-height:560px)': { display: 'none' },
  ...wide(theme, { justifyContent: 'space-between', paddingLeft: 14, marginBottom: 28, '& > [role=img]': { display: 'revert' } }),
}))
const Links = styled('div')(({ theme }) => ({ display: 'flex', flexDirection: 'column', gap: 8, ...wide(theme, { gap: 2 }) }))
const LinkItem = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.caption,
  lineHeight: '16px',
  flexDirection: 'column',
  gap: 4,
  borderRadius: 16,
  backgroundImage: 'none',
  '& > small': { display: 'none' },
  '&[aria-current]': { color: role('on-surface'), '& svg': { strokeWidth: 2.1 } },
  ...wide(theme, {
    ...theme.typography.subtitle1,
    lineHeight: '20px',
    flexDirection: 'row',
    gap: 14,
    height: 48,
    padding: '0 16px',
    borderRadius: 24,
    '& > .label': { flex: 1, textAlign: 'left' },
    '& > small': { display: 'inline', fontSize: 13, fontVariantNumeric: 'tabular-nums', opacity: 0.9 },
    '&[aria-current]': { backgroundColor: role('secondary-container'), color: role('on-secondary-container') },
  }),
}))
/** 图标后面的一块底色，换画面时横着长开 */
const Indicator = styled('span')(({ theme }) => ({
  position: 'relative',
  isolation: 'isolate',
  display: 'grid',
  placeItems: 'center',
  width: 56,
  height: 32,
  '[aria-current] > &': { color: role('on-secondary-container') },
  '[aria-current] > &::before': { content: '""', position: 'absolute', inset: 0, zIndex: -1, borderRadius: 16, background: role('secondary-container'), animation: 'indicator .32s cubic-bezier(.2,0,0,1)' },
  ...wide(theme, { width: 24, '&&&::before': { display: 'none' } }),
}))
const Recent = styled('div')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  marginTop: 28,
  '& > h3': { ...theme.typography.caption, display: 'none', padding: '0 14px 6px' },
  '@media (max-height:560px)': { display: 'none' },
  ...wide(theme, { alignItems: 'stretch', marginTop: 32, gap: 2, '& > h3': { display: 'block' } }),
}))
const RecentItem = styled(ButtonBase)(({ theme }) => ({
  ...holdable,
  gap: 12,
  width: 48,
  minHeight: 48,
  borderRadius: 24,
  '--seal': '36px',
  '& > span': { display: 'none', alignItems: 'baseline', gap: 8, flex: 1, textAlign: 'left' },
  '& b': { fontWeight: 600, fontSize: 15, lineHeight: '22px', color: role('on-surface'), flex: 1, ...ellipsis },
  '& small': { ...theme.typography.caption, fontVariantNumeric: 'tabular-nums' },
  ...wide(theme, { width: 'auto', padding: '0 16px 0 14px', justifyContent: 'flex-start', '--seal': '28px', '& > span': { display: 'flex' } }),
}))
const Foot = styled('div')(({ theme }) => ({ marginTop: 'auto', paddingTop: 16, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, ...wide(theme, { flexFlow: 'row wrap', gap: 0 }) }))
/** 有任务、要重新登录时才出现。窄的时候只有一圈 */
const StateButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.subtitle1,
  lineHeight: '20px',
  gap: 10,
  width: 48,
  height: 48,
  borderRadius: 24,
  // 下面这几行的图标和字，和上面的导航在同两条竖线上
  '& > .text': { display: 'none' },
  '& small': { fontSize: 13, fontVariantNumeric: 'tabular-nums' },
  '&[data-state=stopped] small, &[data-state=expired], &[data-state=full]': { color: role('error') },
  ...wide(theme, { width: '100%', padding: '0 16px 0 12px', marginBottom: 4, '& > .text': { display: 'flex', flex: 1, justifyContent: 'space-between', alignItems: 'baseline' } }),
}))
/** 窄的时候和上面的导航一样，字写在图标下面。宽的时候只是一个图标 */
const SettingsButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.caption,
  lineHeight: '16px',
  flexDirection: 'column',
  gap: 4,
  width: 56,
  height: 56,
  borderRadius: 16,
  // 只有图标时和旁边的图标按钮一样大，点击范围也一样
  '@media (max-height:560px)': { height: 40, ...hitArea(4, 0), '& > .short': { display: 'none' } },
  ...wide(theme, { width: 40, height: 40, borderRadius: 20, ...hitArea(4), '& > .short': { display: 'none' } }),
}))
/** 窄的时候和上面的导航一样，字写在图标下面 */
const ImportButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.caption,
  lineHeight: '16px',
  flexDirection: 'column',
  gap: 4,
  width: 56,
  height: 56,
  borderRadius: 16,
  '& > .long': { display: 'none' },
  '@media (max-height:560px)': { display: 'none' },
  ...wide(theme, { ...theme.typography.subtitle1, lineHeight: '20px', flexDirection: 'row', gap: 15, width: 'auto', height: 48, borderRadius: 24, padding: '0 18px 0 17px', marginRight: 'auto', '& > .long': { display: 'inline' }, '& > .short': { display: 'none' } }),
}))

/** 低强调的安装入口：展开时在底栏上方占满一行，收窄时保留带提示和无障碍名称的 48×48 图标 */
const InstallButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.subtitle1,
  lineHeight: '20px',
  gap: 12,
  width: 48,
  height: 48,
  borderRadius: 24,
  color: role('on-surface-variant'),
  '& > .text': { display: 'none', ...ellipsis },
  '@media (max-height:560px)': { display: 'none' },
  ...wide(theme, { width: '100%', minHeight: 44, height: 'auto', padding: '10px 16px 10px 14px', marginBottom: 4, justifyContent: 'flex-start', '& > .text': { display: 'block', flex: 1, textAlign: 'left' } }),
}))

/** iPad 和电脑左边的导航栏 */
export function Rail() {
  const { t } = useTranslation(['common', 'pwa'])
  const go = useGo()
  const nav = useNav()
  const slim = useSettings((s) => s.slimRail)
  const isDark = useDark()
  const jobs = useJobsEntry()
  const attention = useAttention()
  const pwaState = usePwa()
  const pwaController = usePwaController()
  const showInstall = canShowInstallInvite(pwaState)
  const installLabel = pwaState.canPrompt ? t('pwa:rail.install') : t('pwa:rail.howTo')
  const onInstallClick = () => {
    if (pwaState.canPrompt) void pwaController.triggerInstall()
    else installDialog.open(null)
  }
  const saved = useData((s) => allFavorites(s).length)
  const hideSamples = useSettings((s) => s.hideSampleBooks)
  const recent = useDataShallow((s) =>
    recentBooks(s)
      .filter((b) => !hideSamples || !b.record.sample)
      .slice(0, 4),
  )
  const percent = useDataShallow((s) => recent.map((b) => percentOf(b, positionOf(s, b))))
  const hold = useLongPress()
  return (
    <Root data-testid={ids.app.rail} data-wide={slim ? undefined : ''} aria-label={t('nav.label')}>
      <Head>
        <Wordmark />
        <IconButton testId={ids.app.slim} icon="menu" label={slim ? t('nav.expand') : t('nav.collapse')} onClick={() => setSettings({ slimRail: !slim })} />
      </Head>
      <Links>
        {NAV.map((n) => (
          <LinkItem
            key={n.key}
            {...link(n.path)}
            data-testid={n.testId}
            aria-current={nav.current === n.key ? 'page' : undefined}
            onClick={(e: MouseEvent) => {
              e.preventDefault()
              nav.open(n.key)
            }}
          >
            <Indicator>
              <Icon name={n.icon} />
            </Indicator>
            <span className="label">{t(`nav.${n.key}`)}</span>
            {n.key === 'favorites' && saved > 0 && <small>{saved}</small>}
          </LinkItem>
        ))}
      </Links>
      {recent.length > 0 && (
        <Recent>
          <h3>{t('nav.recent')}</h3>
          {recent.map((b, i) => (
            <RecentItem key={b.id} data-testid={ids.app.recent} data-id={b.id} title={b.title} aria-label={`${b.title} ${percent[i]}% ${t('nav.continue')}`} onClick={() => go(paths.read(b.id), { book: b.id })} {...hold(bookActions.at(b.id))}>
              <Seal face={faceOf(b)} size="var(--seal)" />
              <span>
                <BookText as="b" lang={b.lang}>
                  {b.title}
                </BookText>{' '}
                <small>{percent[i]}%</small>
              </span>
            </RecentItem>
          ))}
        </Recent>
      )}
      <Foot>
        {attention && (
          <StateButton data-testid={attention.testId} data-state={attention.state} title={attention.label} aria-label={attention.label} onClick={attention.open}>
            <Ring percent={100} icon={attention.icon} bad />
            <span className="text">{attention.label}</span>
          </StateButton>
        )}
        {jobs && (
          <StateButton data-testid={ids.jobs.open} data-state={jobs.state} aria-label={jobs.label} title={jobs.label} onClick={openJobs}>
            <Ring {...jobs.ring} />
            <span className="text">
              {jobs.title}
              <small>{jobs.short}</small>
            </span>
          </StateButton>
        )}
        {showInstall && (
          <InstallButton data-testid={ids.pwa.railInstall} data-state={pwaState.canPrompt ? 'prompt' : 'guide'} title={installLabel} aria-label={installLabel} onClick={onInstallClick}>
            <Icon name="install" size={22} />
            <span className="text">{installLabel}</span>
          </InstallButton>
        )}
        <ImportButton data-testid={ids.app.import} aria-label={t('nav.import')} onClick={() => openImport()}>
          <Icon name="plus" />
          <span className="short">{t('nav.importShort')}</span>
          <span className="long">{t('nav.import')}</span>
        </ImportButton>
        <SettingsButton data-testid={ids.app.settings} aria-label={t('nav.settings')} title={t('nav.settings')} onClick={openRailSettings}>
          <Icon name="settings" />
          <span className="short">{t('nav.settings')}</span>
        </SettingsButton>
        <IconButton testId={ids.app.theme} icon={isDark ? 'sun' : 'moon'} label={isDark ? t('nav.toLight') : t('nav.toDark')} onClick={() => setDark(!isDark)} />
      </Foot>
    </Root>
  )
}
/** 真的链接，可以在新标签页里打开；点下去时由应用自己换画面 */
const link = (href: string) => ({ component: 'a' as const, href })
