import ButtonBase from '@mui/material/ButtonBase'
import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import type { MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { bookVolume, faceOf, percentOf, positionOf, recentBooks, setSettings, useCurrentBook, useData, useDataShallow, useSettings, volumeTitle } from '../data/index.ts'
import { openImport } from '../features/import/index.ts'
import { openJobs, useJobsEntry } from '../features/jobs/index.ts'
import { useSettingsAlert } from '../features/settings/index.ts'
import { bookActions } from '../features/shelf/index.ts'
import { paths, useGo } from '../navigation.ts'
import { ids } from '../testids.ts'
import { ellipsis, hideScrollbar, rail, role, stateLayer } from '../theme/index.ts'
import { BookText, holdable, Icon, IconButton, Ring, Seal, useLongPress, Wordmark } from '../ui/index.ts'
import { NAV } from './navigation.ts'
import { useNav } from './useNav.ts'

/** 展开的样子只在宽屏上有，用 data-wide 标出来；窄的样子是默认的 */
const wide = (theme: Theme, style: CSSObject): CSSObject => ({ '[data-wide] &': { [theme.breakpoints.up('lg')]: style } })
/** 侧栏左右的空。展开时每一行的图标中线离左边 40，字从 66 开始 */
const SIDE = 12
const ICON_CENTER = 40
const TEXT_START = 66
/** 展开时的一行：图标、印记、进度圈大小不同，也都在同两条竖线上 */
const onGrid = (iconSize: number): CSSObject => ({ justifyContent: 'flex-start', gap: TEXT_START - ICON_CENTER - iconSize / 2, padding: `0 16px 0 ${ICON_CENTER - SIDE - iconSize / 2}px` })
/** 矮的窗口：只留导航、任务和导入 */
const SHORT = '@media (max-height:560px)'

const Root = styled('nav')(({ theme }) => ({
  ...hideScrollbar,
  display: 'none',
  flex: 'none',
  flexDirection: 'column',
  // 没有标志那一行时，第一个图标和旁边画面的上边对齐
  padding: `24px ${SIDE}px 12px`,
  overflow: 'hidden auto',
  color: role('on-surface-variant'),
  background: role('surface'),
  [theme.breakpoints.up('sm')]: { display: 'flex', width: rail.narrow },
  [theme.breakpoints.up('lg')]: { width: rail.slim, paddingTop: 20, '&[data-wide]': { width: rail.wide } },
  [SHORT]: { paddingTop: 10 },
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
  [SHORT]: { display: 'none' },
  ...wide(theme, { justifyContent: 'space-between', paddingLeft: 14, marginBottom: 28, '& > [role=img]': { display: 'revert' } }),
}))
const Links = styled('div')(({ theme }) => ({ flex: 'none', display: 'flex', flexDirection: 'column', gap: 8, [SHORT]: { gap: 4 }, ...wide(theme, { gap: 2 }) }))
/** 书架、收藏、查询、设置都用它。前三个是链接，设置打开弹窗，样子和手感一样 */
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
    ...onGrid(24),
    lineHeight: '20px',
    flexDirection: 'row',
    height: 48,
    borderRadius: 24,
    backgroundImage: stateLayer.backgroundImage,
    '& > .label': { flex: 1, textAlign: 'left' },
    '& > small': { display: 'inline', fontSize: 13, fontVariantNumeric: 'tabular-nums', opacity: 0.9 },
    '&[aria-current]': { backgroundColor: role('secondary-container'), color: role('on-secondary-container') },
  }),
}))
/** 图标后面的一块底色，换画面时横着长开。窄的时候，指着和按下的颜色也只在这一块上 */
const Indicator = styled('span')(({ theme }) => ({
  position: 'relative',
  isolation: 'isolate',
  display: 'grid',
  placeItems: 'center',
  width: 56,
  height: 32,
  borderRadius: 16,
  backgroundImage: stateLayer.backgroundImage,
  '[aria-current] > &': { color: role('on-secondary-container') },
  '[aria-current] > &::before': { content: '""', position: 'absolute', inset: 0, zIndex: -1, borderRadius: 16, background: role('secondary-container'), animation: 'indicator .32s cubic-bezier(.2,0,0,1)' },
  // 账号或同步有事要用户处理：图标右上角一个小红点
  '[data-alert] > &::after': { content: '""', position: 'absolute', top: 3, right: 'calc(50% - 15px)', width: 8, height: 8, borderRadius: '50%', background: role('error'), boxShadow: `0 0 0 2px ${role('surface')}` },
  ...wide(theme, { width: 24, backgroundImage: 'none' }),
  // 展开时整行垫底色，图标后面不再单独垫一块
  '[data-wide] [aria-current] > &::before': { [theme.breakpoints.up('lg')]: { display: 'none' } },
}))
/** 最近在读。窗口不够高时先缩这一段，自己滚，下面的导入一直看得见 */
const Recent = styled('div')(({ theme }) => ({
  flex: '0 1 auto',
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  marginTop: 12,
  '&::before': { content: '""', flex: 'none', height: 1, margin: '0 16px', background: role('outline-variant') },
  '& > h3': { ...theme.typography.caption, display: 'none', flex: 'none', padding: '14px 16px 0' },
  [SHORT]: { display: 'none' },
  ...wide(theme, { marginTop: 14, '& > h3': { display: 'block' } }),
}))
const RecentList = styled('div')(({ theme }) => ({
  ...hideScrollbar,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  // 占满侧栏的宽度，键盘停在一行上时，外面那一圈不被切掉
  margin: `0 -${SIDE}px`,
  padding: `12px ${SIDE}px`,
  overflow: 'hidden auto',
  ...wide(theme, { alignItems: 'stretch', gap: 2, paddingTop: 6 }),
}))
const MiniBook = styled('i')({
  position: 'relative',
  display: 'grid',
  placeItems: 'center',
  flex: 'none',
  borderRadius: 5,
  '&[data-current]': { outline: '2px solid ' + role('primary'), outlineOffset: 2 },
  '& img': { width: 'var(--seal)', height: 'calc(var(--seal) * 1.25)', borderRadius: 5, objectFit: 'cover', boxShadow: '0 1px 3px #0003' },
  '& strong': { position: 'absolute', bottom: -2, right: -5, background: role('primary'), color: role('on-primary'), border: '1px solid ' + role('surface'), borderRadius: 12, minWidth: 19, padding: '0 3px', font: 'bold 12px/18px system-ui', textAlign: 'center' },
})
const RecentItem = styled(ButtonBase)(({ theme }) => ({
  ...holdable,
  flex: 'none',
  gap: 12,
  width: 48,
  minHeight: 48,
  borderRadius: 24,
  '--seal': '36px',
  '& > span': { display: 'none', alignItems: 'baseline', gap: 8, flex: 1, textAlign: 'left' },
  '& b': { fontWeight: 600, fontSize: 15, lineHeight: '22px', color: role('on-surface'), flex: 1, ...ellipsis },
  '& small': { ...theme.typography.caption, fontVariantNumeric: 'tabular-nums' },
  ...wide(theme, { ...onGrid(28), width: 'auto', '--seal': '28px', '& > span': { display: 'flex' } }),
}))
/** 一直在最下面：有任务时是进度，然后是导入 */
const Foot = styled('div')(({ theme }) => ({
  position: 'relative',
  flex: 'none',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 8,
  marginTop: 'auto',
  paddingTop: 12,
  // 最近在读放不下时，在这里慢慢变淡，不把一行切成两半
  '&::before': { content: '""', position: 'absolute', inset: 'auto 0 100%', height: 16, pointerEvents: 'none', background: `linear-gradient(transparent,${role('surface')})`, [SHORT]: { display: 'none' } },
  ...wide(theme, { alignItems: 'stretch', gap: 4 }),
}))
/** 有任务时才出现。窄的时候只有一圈 */
const JobsButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.subtitle1,
  lineHeight: '20px',
  width: 48,
  height: 48,
  borderRadius: 24,
  '& > .text': { display: 'none' },
  '& small': { fontSize: 13, fontVariantNumeric: 'tabular-nums' },
  '&[data-state=stopped] small': { color: role('error') },
  ...wide(theme, { ...onGrid(32), width: 'auto', '& > .text': { display: 'flex', flex: 1, justifyContent: 'space-between', alignItems: 'baseline' } }),
}))
/** 侧栏里唯一有底色的操作，颜色比选中的栏目淡。窄的时候和上面的导航一样，字写在图标下面 */
const ImportButton = styled(ButtonBase)(({ theme }) => ({
  ...theme.typography.caption,
  lineHeight: '16px',
  flexDirection: 'column',
  gap: 4,
  width: '100%',
  height: 56,
  borderRadius: 16,
  color: role('on-primary-container'),
  backgroundColor: `color-mix(in srgb, ${role('primary')} 10%, ${role('surface')})`,
  '& > svg': { color: role('primary') },
  '& > .long': { display: 'none' },
  ...wide(theme, { ...theme.typography.subtitle1, ...onGrid(24), lineHeight: '20px', flexDirection: 'row', height: 48, borderRadius: 24, '& > .long': { display: 'inline' }, '& > .short': { display: 'none' } }),
}))

/** iPad 和电脑左边的导航栏 */
export function Rail() {
  const { t } = useTranslation()
  const go = useGo()
  const nav = useNav()
  const slim = useSettings((s) => s.slimRail)
  const jobs = useJobsEntry()
  const alert = useSettingsAlert()
  const settingsLabel = alert ? `${t('nav.settings')} · ${alert}` : undefined
  const saved = useData((s) => s.records.favorites.size)
  const hideSamples = useSettings((s) => s.hideSampleBooks)
  const current = useCurrentBook()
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
            {...(n.key === 'settings' && alert && { 'data-alert': '', 'aria-label': settingsLabel, title: settingsLabel })}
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
          <RecentList>
            {recent.map((b, i) => {
              const face = faceOf(b)
              const volume = bookVolume(b)
              const label = volumeTitle(b, volume)
              return (
                <RecentItem key={b.id} data-testid={ids.app.recent} data-id={b.id} title={label} aria-label={`${label} ${percent[i]}% ${t('nav.continue')}`} onClick={() => go(paths.read(b.id), { book: b.id })} {...hold(bookActions.at(b.id))}>
                  <MiniBook aria-hidden="true" data-current={current?.id === b.id ? '' : undefined}>
                    {face.cover !== 'title' && face.image ? <img src={face.image} alt="" draggable={false} /> : <Seal face={face} size="var(--seal)" />}
                    {volume && <strong style={{ fontSize: volume.length > 2 ? 10 : 12 }}>{volume}</strong>}
                  </MiniBook>
                  <span>
                    <BookText as="b" lang={b.lang}>
                      {b.title}
                    </BookText>{' '}
                    <small>{percent[i]}%</small>
                  </span>
                </RecentItem>
              )
            })}
          </RecentList>
        </Recent>
      )}
      <Foot>
        {jobs && (
          <JobsButton data-testid={ids.jobs.open} data-state={jobs.state} aria-label={jobs.label} title={jobs.label} onClick={openJobs}>
            <Ring {...jobs.ring} />
            <span className="text">
              {jobs.title}
              <small>{jobs.short}</small>
            </span>
          </JobsButton>
        )}
        <ImportButton data-testid={ids.app.import} aria-label={t('nav.import')} onClick={() => openImport()}>
          <Icon name="plus" />
          <span className="short">{t('nav.importShort')}</span>
          <span className="long">{t('nav.import')}</span>
        </ImportButton>
      </Foot>
    </Root>
  )
}
/** 真的链接，可以在新标签页里打开；点下去时由应用自己换画面 */
const link = (href: string) => ({ component: 'a' as const, href })
