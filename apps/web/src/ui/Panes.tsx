import MuiDialog from '@mui/material/Dialog'
import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type ReactNode, useEffect, useId, useRef } from 'react'
import { ellipsis, fadeBelow, motion, PHONE_TABS_HEIGHT, radius, role, visuallyHidden } from '../theme/index.ts'
import { IconButton } from './buttons.tsx'
import { Icon, type IconName } from './Icon.tsx'
import { Pressable } from './rows.tsx'
import { useToastOpen } from './Toast.tsx'
import { useBackLayers } from './useBackLayer.ts'
import { useToastPlace } from './useToastPlace.ts'

export interface Pane<K extends string> {
  id: K
  icon: IconName
  title: string
  /** 现在是什么样，不用点进去就知道。一项一项写，换行时不会从中间断开；bad 是要用户处理的 */
  summary: { text: string; bad?: boolean }[]
}
interface PaneDialogProps<K extends string> {
  /** 独立页面由路由负责退出，分类和详情仍然逐层返回。 */
  page?: boolean
  testIds: { page?: string; dialog: string; pane: string; back: string; close: string }
  labels: { back: string; close: string }
  open: boolean
  title: string
  panes: Pane<K>[]
  /** 现在看的是哪一类。null 是还没选：宽的时候显示第一类，窄的时候显示分类 */
  pane: K | null
  onPane(pane: K | null): void
  onClose(): void
  /** 从这一类再点进去的一层 */
  inner?: { title: string; onBack(): void } | undefined
  children(pane: K): ReactNode
}

/** 分很多类的弹窗。宽的时候左边是分类，右边是内容；窄的时候占满屏幕，先看分类，再点进去 */
export function PaneDialog<K extends string>({ page = false, testIds, labels, open, title, panes, pane, onPane, onClose, inner, children }: PaneDialogProps<K>) {
  const id = useId()
  const withToast = useToastOpen()
  const wide = useMediaQuery(TWO, { noSsr: true })
  const now = panes.find((p) => p.id === pane) ?? (wide ? panes[0] : undefined)
  const back = inner ? inner.onBack : !wide && now ? () => onPane(null) : undefined
  useBackLayers(open ? (page ? 0 : 1) + (!wide && now ? 1 : 0) + (inner ? 1 : 0) : 0, back ?? onClose)
  // 换了一层，原来的按钮没有了。让键盘停在“返回”上，没有“返回”就停在内容上，不然按 Esc 没有反应
  const backButton = useRef<HTMLButtonElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const depth = `${now?.id}/${inner?.title}`
  const seen = useRef(depth)
  useEffect(() => {
    if (seen.current !== depth && !document.activeElement?.closest('nav')) (backButton.current ?? body.current)?.focus({ preventScroll: true })
    seen.current = depth
  }, [depth])

  const list = (
    <Nav aria-label={title}>
      {panes.map((p) => (
        <Pressable key={p.id} data-testid={testIds.pane} data-id={p.id} aria-current={wide && p.id === now?.id ? 'true' : undefined} onClick={() => onPane(p.id)}>
          <span className="icon">
            <Icon name={p.icon} size={22} />
          </span>
          <span className="text">
            <b>{p.title}</b>
            <small>
              {p.summary.map(({ text, bad }) => (
                <span key={text} data-bad={bad ? '' : undefined}>
                  {`${text} `}
                </span>
              ))}
            </small>
          </span>
          {!wide && <Icon name="chevronRight" size={20} />}
        </Pressable>
      ))}
    </Nav>
  )
  const header = (
    <header>
      {/* 整页点进某一类以后，大标题只给读屏听 */}
      {page && back && <HiddenTitle>{title}</HiddenTitle>}
      {back && <IconButton ref={backButton} testId={testIds.back} icon="back" label={labels.back} onClick={back} />}
      {page && !back ? <PageTitle id={id}>{title}</PageTitle> : wide ? <h3>{inner?.title ?? now?.title}</h3> : <h2 id={id}>{inner?.title ?? now?.title ?? title}</h2>}
      {!page && <IconButton testId={testIds.close} icon="close" label={labels.close} onClick={onClose} />}
    </header>
  )
  const content = (
    <Body as={page ? 'main' : 'div'} aria-labelledby={page ? id : undefined} data-toast={withToast ? '' : undefined} key={depth} ref={body} tabIndex={-1}>
      {now ? children(now.id) : list}
    </Body>
  )
  if (page) {
    return (
      <Root
        data-testid={testIds.page}
        data-page=""
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || e.defaultPrevented || !back || !e.currentTarget.contains(e.target as Node)) return
          e.preventDefault()
          back()
        }}
      >
        {header}
        {content}
      </Root>
    )
  }
  return (
    <MuiDialog open={open} onClose={(_, why) => (why === 'escapeKeyDown' && back ? back() : onClose())} size="panes" aria-labelledby={id} data-testid={testIds.dialog} transitionDuration={{ enter: 0, exit: 120 }}>
      <Root>
        <ToastPlace />
        {wide && (
          <aside>
            <h2 id={id}>{title}</h2>
            {list}
          </aside>
        )}
        <main>
          {header}
          {content}
        </main>
      </Root>
    </MuiDialog>
  )
}

/** 打开着的时候，提示放在弹窗里面的下边 */
function ToastPlace() {
  useToastPlace('dialog')
  return null
}

const TWO = '(min-width:720px)'
const PageTitle = styled('h1')(({ theme }) => ({ ...theme.typography.h1, flex: 1, ...ellipsis }))
const HiddenTitle = styled('h1')(visuallyHidden)
const Root = styled('div')({
  display: 'flex',
  flex: 1,
  minHeight: 0,
  '& > aside': { width: 'clamp(232px, 26%, 280px)', flex: 'none', padding: '28px 12px 16px', background: role('surface-container'), overflow: 'hidden auto', '& > h2': { fontSize: 24, lineHeight: '32px', fontWeight: 500, padding: '0 16px 20px' } },
  '&:not([data-page]) > main': { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: role('surface-container-low') },
  '&[data-page]': {
    // 底栏和播放器不覆盖可滚动区域，键盘聚焦的按钮也要完整可见。
    height: `calc(100% - ${PHONE_TABS_HEIGHT} - var(--bar-space, 0px))`,
    flexDirection: 'column',
    background: role('surface'),
    color: role('on-surface'),
    '& > header': {
      padding: 'env(safe-area-inset-top,0px) 16px 0',
      minHeight: 'calc(60px + env(safe-area-inset-top,0px))',
      '&:has(> button)': { paddingLeft: 8 },
      '&::after': fadeBelow(role('surface')),
    },
    '& > main': {
      padding: '8px 16px 24px',
      '&[data-toast]': { paddingBottom: 108, scrollPaddingBottom: 108 },
    },
  },
  '& header': {
    position: 'relative',
    zIndex: 1,
    '&::after': fadeBelow(role('surface-container-low')),
    display: 'flex',
    alignItems: 'center',
    gap: 4,
    flex: 'none',
    padding: 'calc(8px + env(safe-area-inset-top,0px)) 8px 0 24px',
    minHeight: 56,
    '&:has(> button:first-of-type:not(:last-of-type))': { paddingLeft: 8 },
    '& > :is(h2,h3)': { flex: 1, fontSize: 20, lineHeight: '28px', fontWeight: 500, ...ellipsis },
    [`@media ${TWO}`]: { padding: '20px 16px 0 28px', '&:has(> button:first-of-type:not(:last-of-type))': { paddingLeft: 16 } },
  },
})
const Body = styled('div')({
  flex: 1,
  minHeight: 0,
  overflow: 'hidden auto',
  outline: 'none',
  scrollbarWidth: 'thin',
  // 最下面留出提示的位置，盖不住按钮
  padding: '12px 16px calc(88px + env(safe-area-inset-bottom,0px))',
  '&[data-toast]': { paddingBottom: 'calc(132px + env(safe-area-inset-bottom,0px))', scrollPaddingBottom: 124 },
  container: 'pane / inline-size',
  animation: `enter .24s ${motion.ease}`,
  [`@media ${TWO}`]: { padding: '12px 28px 88px' },
})
const Nav = styled('nav')({
  display: 'grid',
  gap: 4,
  '& > button': { display: 'flex', alignItems: 'center', gap: 14, width: '100%', minHeight: 64, padding: '10px 16px', borderRadius: radius.inner },
  '& .icon': { display: 'grid', placeItems: 'center', flex: 'none', color: role('on-surface-variant') },
  '& .text': { flex: 1, minWidth: 0 },
  '& > [data-id=account] small > span': ellipsis,
  '& b': { display: 'block', fontSize: 16, lineHeight: '24px', fontWeight: 500 },
  // 每一项前面都有间隔点，排在一行开头的那个正好被裁掉，换行以后不会多出一个点
  '& small': {
    display: 'flex',
    flexWrap: 'wrap',
    marginLeft: -14,
    clipPath: 'inset(0 0 0 14px)',
    fontSize: 14,
    lineHeight: '20px',
    color: role('on-surface-variant'),
    overflowWrap: 'anywhere',
    '& > span': { position: 'relative', maxWidth: '100%', paddingLeft: 14, '&::before': { content: '"·" / ""', position: 'absolute', left: 0, width: 14, textAlign: 'center', color: role('on-surface-variant'), fontWeight: 400 } },
    '& > [data-bad]': { color: role('error'), fontWeight: 500 },
  },
  '& > [aria-current]': { background: role('secondary-container'), color: role('on-secondary-container'), '& :is(.icon,small)': { color: 'inherit' } },
  // 窄的时候每一类是一张卡，图标有底色
  [`@media not all and ${TWO}`]: {
    gap: 8,
    '& > button': { minHeight: 80, padding: '14px 12px 14px 16px', background: role('paper') },
    '& .icon': { width: 44, height: 44, borderRadius: 22, background: role('secondary-container'), color: role('on-secondary-container') },
  },
})
