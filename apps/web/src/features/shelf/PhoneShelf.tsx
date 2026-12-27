import { styled } from '@mui/material/styles'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, faceOf } from '../../data/index.ts'
import { prefersReducedMotion } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, ellipsis, hideScrollbar, PHONE_TABS_SPACE, phoneBase, role, SAFE_LEFT, SAFE_RIGHT, SAFE_TOP, typeSize, visuallyHidden } from '../../theme/index.ts'
import { Button, Icon, IconButton, Page, Pressable, useBackLayer, useKeepScroll } from '../../ui/index.ts'
import { StandaloneHint } from '../pwa/index.ts'
import { Jacket } from './Carousel.tsx'
import { Library } from './Library.tsx'
import { PhoneBook } from './PhoneBook.tsx'
import { endShelfSearch, useShelf } from './store.ts'

const Screen = styled(Page)({
  ...hideScrollbar,
  '--bottom': `calc(${PHONE_TABS_SPACE} + var(--bar-space,0px))`,
  '--head': `calc(60px + ${SAFE_TOP})`,
  '--edge': 'clamp(16px,6cqw,28px)',
  '--view': 'calc(100dvh - var(--head) - var(--bottom))',
  '--type': 'clamp(18px,5cqw,22px)',
  '--section': '20px',
  '--ground': role('paper'),
  height: 'calc(100% - var(--bottom))',
  // 只在两处停靠点让出顶栏，避免点顶栏时浏览器把按钮滚回首页。
  '& > .page-inner > :not(header)': { scrollMarginTop: 'var(--head)' },
  scrollSnapType: 'y mandatory',
  background: `color-mix(in srgb, ${role('paper')} 68%, ${role('surface-container-low')})`,
  ...phoneBase,
  'html[data-phone-background=flat] & > .page-inner, html[data-phone-background=tint] & > .page-inner': { backgroundImage: 'none' },
  overscrollBehaviorY: 'contain',
  '& > .page-inner': {
    padding: 0,
    paddingInline: `${SAFE_LEFT} ${SAFE_RIGHT}`,
    background: `radial-gradient(ellipse at 84% 13%,color-mix(in srgb, ${role('accent')} 23%, transparent),transparent 65%),linear-gradient(168deg,color-mix(in srgb, ${role('primary-container')} 66%, transparent), transparent 74%)`,
    backgroundSize: '100% calc(var(--view) * .85)',
    backgroundRepeat: 'no-repeat',
  },
  '@media (max-height:730px)': { '--space': '8px', '--dots': '18px', '--peek': '72px', '--action': '48px' },
  '@media (max-height:630px)': { '--space': '5px', '--type': '17px', '--peek': '62px', '--action': '44px', '--row': '38px', '--dots': '14px' },
})
const Header = styled('header')({
  backgroundColor: 'var(--phone-header, transparent)',
  position: 'sticky',
  top: 0,
  zIndex: 3,
  height: 'var(--head)',
  display: 'flex',
  alignItems: 'center',
  padding: `${SAFE_TOP} var(--edge) 0`,
  '& > div': { flex: 1, minWidth: 0, '& > [role=img]': { fontSize: 'clamp(19px,6.5cqi,26px)' } },
  '& > div > button': { color: role('on-surface') },
  '&[data-up]': { paddingInline: '12px 20px', paddingTop: `calc(14px + ${SAFE_TOP})`, backgroundColor: `var(--phone-header, ${role('paper')})` },
  '&[data-up] > div': { flex: 'none', marginLeft: 'auto', '& > [role=img]': { display: 'none' } },
  '& h1': { ...ellipsis, fontSize: typeSize.titleSmall, marginLeft: 4 },
  '&:not([data-up]) h1': visuallyHidden,
  '& small': { color: role('on-surface-variant'), marginLeft: 8, fontSize: typeSize.caption },
  '&[data-search] > div': { display: 'none' },
  '&[data-search] > button:last-child': { marginLeft: 'auto' },
})
const Home = styled('div')({ height: 'var(--view)', minHeight: 'min-content', display: 'flex', flexDirection: 'column', scrollSnapAlign: 'start' })
const Grab = styled('span')({ position: 'absolute', top: 7, left: 'calc(50% - 17px)', width: 34, height: 4, borderRadius: corner.joint, background: role('on-surface-variant'), opacity: 0.2 })
const Peek = styled(Pressable)({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  height: 'var(--peek,87px)',
  flex: 'none',
  padding: '10px var(--edge) 0',
  backgroundColor: role('paper'),
  borderRadius: '28px 28px 0 0',
  boxShadow: '0 -6px 22px #20173209,0 -1px 0 #21152e1c',
  touchAction: 'pinch-zoom',
  fontSize: typeSize.body,
  fontWeight: 600,
  '& small': { fontSize: typeSize.captionSmall, fontWeight: 400, color: role('on-surface-variant'), marginLeft: 'auto' },
})
const Stack = styled('span')({
  width: 64,
  display: 'flex',
  position: 'relative',
  justifyContent: 'center',
  alignItems: 'center',
  '& span[data-title]': { width: 'min(30px,calc(var(--peek,87px) * .38))', borderRadius: corner.indicator, boxShadow: '0 1px 4px #16082555', '& > *': { display: 'none' } },
  '& span[data-title]:nth-of-type(2)': { position: 'absolute', transform: 'translate(-57%,6%) rotate(-11deg)' },
  '& span[data-title]:nth-of-type(3)': { position: 'absolute', transform: 'translate(57%,6%) rotate(11deg)' },
  '& span[data-title]:first-of-type': { zIndex: 1 },
  '& span[data-title] > img': { display: 'block' },
})

/** 首页和全部小说共用一个滚动容器。滚动停在首屏或书库顶端，书库内仍可自由滚动。 */
export function PhoneShelf({ bar, books, open }: { bar: ReactNode; books: Book[]; open: Book | undefined }) {
  const { t } = useTranslation(['shelf', 'common'])
  const keep = useKeepScroll('phone-shelf')
  const home = useRef<HTMLDivElement>(null)
  const [up, setUp] = useState(false)
  const searching = useShelf((s) => s.searching)
  const expanded = up || !open || searching
  // 书库的位置相对封面下沿。Android 收键盘和恢复底栏可能分两帧改变封面高度。
  const libraryOffset = useRef(0)
  const wasSearching = useRef(false)
  useLayoutEffect(() => {
    const returning = wasSearching.current && !searching
    wasSearching.current = searching
    const hero = home.current
    const main = hero?.closest('main')
    if (!returning || !hero || !main) return
    const offset = libraryOffset.current
    const restore = () => main.scrollTo({ top: up ? hero.offsetHeight + offset : 0, behavior: 'instant' })
    restore()
    if (!up) return
    const resize = new ResizeObserver(restore)
    resize.observe(hero)
    // 下一次主动操作后不再校正，避免转屏时把人拉回上一次搜索的位置。
    const stop = () => resize.disconnect()
    const events = ['pointerdown', 'wheel', 'keydown'] as const
    for (const event of events) main.addEventListener(event, stop, { once: true })
    return () => {
      stop()
      for (const event of events) main.removeEventListener(event, stop)
    }
  }, [searching, up])
  const drag = useRef<number | null>(null)
  const scroll = (show: boolean) => {
    const hero = home.current
    if (!hero) return
    hero.closest('main')?.scrollTo({ top: show ? hero.offsetHeight : 0, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  }
  const collapse = () => {
    if (searching) {
      endShelfSearch()
      requestAnimationFrame(() => scroll(false))
    } else scroll(false)
  }
  useBackLayer(!!open && up && !searching, collapse)
  const stack = books.filter((b) => b !== open).slice(-3)
  return (
    <Screen
      testId={ids.shelf.page}
      scrollRef={keep}
      onScroll={(e) => {
        if (searching) return
        const height = home.current?.offsetHeight ?? 0
        libraryOffset.current = Math.max(0, e.currentTarget.scrollTop - height)
        setUp(height > 0 && e.currentTarget.scrollTop > height * 0.5)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented && !searching && up) collapse()
      }}
    >
      <Header data-up={expanded ? '' : undefined} data-search={searching ? '' : undefined}>
        {expanded && <Grab />}
        {expanded && open && <IconButton testId={ids.shelf.collapse} icon="chevronDown" label={t('collapse')} onClick={collapse} />}
        <h1>{expanded ? t('all') : t('common:nav.shelf')}</h1>
        {expanded && <small>{books.length}</small>}
        {bar}
        {searching && (
          <Button testId={ids.shelf.searchToggle} onClick={endShelfSearch} edge="end">
            {t('common:action.cancel')}
          </Button>
        )}
      </Header>
      {open && (
        <Home ref={home} style={searching ? { display: 'none' } : undefined}>
          <StandaloneHint />
          <PhoneBook books={books} book={open} />
          <Peek
            data-testid={ids.shelf.expand}
            aria-expanded={expanded}
            onClick={() => scroll(true)}
            onPointerDown={(e) => {
              if (e.isPrimary && e.button === 0 && (window.visualViewport?.scale ?? 1) <= 1.02) {
                drag.current = e.clientY
                e.currentTarget.setPointerCapture(e.pointerId)
              }
            }}
            onPointerMove={(e) => {
              const main = e.currentTarget.closest('main')
              if (main && drag.current !== null && e.isPrimary) {
                main.style.scrollSnapType = 'none'
                main.scrollTop = Math.max(0, drag.current - e.clientY)
              }
            }}
            onPointerUp={(e) => {
              const main = e.currentTarget.closest('main')
              if (main && drag.current !== null && e.isPrimary) {
                main.style.removeProperty('scroll-snap-type')
                if (drag.current - e.clientY > 20) scroll(true)
                drag.current = null
              }
            }}
            onPointerCancel={(e) => {
              drag.current = null
              e.currentTarget.closest('main')?.style.removeProperty('scroll-snap-type')
            }}
            onLostPointerCapture={(e) => {
              if (e.target !== e.currentTarget) return
              drag.current = null
              e.currentTarget.closest('main')?.style.removeProperty('scroll-snap-type')
            }}
          >
            <Grab />
            {!!stack.length && (
              <Stack aria-hidden="true">
                {stack.map((b) => (
                  <Jacket key={b.id} face={faceOf(b)} />
                ))}
              </Stack>
            )}
            {t('all')} <small>{t('count', { count: books.length })}</small>
            <Icon name="chevronUp" size={18} />
          </Peek>
        </Home>
      )}
      <Library phone />
    </Screen>
  )
}
