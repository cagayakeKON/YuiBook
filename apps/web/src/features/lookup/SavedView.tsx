import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, nativeOf, type ResultView, useNativeLang } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { ellipsis, enterAnimation, fadeBelow, role, typeSize } from '../../theme/index.ts'
import { ActionMenu, IconButton, useBackLayers, useMenu } from '../../ui/index.ts'
import { useIsSaved, useToggleSaved } from '../saving/index.ts'
import { SavedResult } from './SavedResult.tsx'
import { lookup, useLookup } from './store.ts'
import { useResultMenu } from './useResultMenu.ts'
import { Waiting } from './Waiting.tsx'

/** 往下翻时，返回、收藏和更多留在最上面 */
const Top = styled('div')(({ theme }) => ({
  position: 'sticky',
  top: 0,
  zIndex: 5,
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  margin: '0 -8px 12px',
  padding: '8px 0 4px',
  isolation: 'isolate',
  '&::before': { content: '""', position: 'absolute', inset: '-28px -16px 0', zIndex: -1, background: 'var(--ground)' },
  '&::after': fadeBelow('var(--ground)', -16),
  '& > .title': {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    alignContent: 'center',
    columnGap: 10,
    minHeight: 44,
    padding: '0 8px',
    '& > strong': { ...theme.typography.h3, whiteSpace: 'nowrap' },
    '& > small': { fontSize: typeSize.captionSmall, lineHeight: '18px', color: role('on-surface-variant'), ...ellipsis },
  },
}))
const Body = styled('div')({ animation: enterAnimation, paddingBottom: 'var(--saved-end,0)' })
const Pane = styled('div')({ padding: '4px 16px 0', '--saved-end': '64px' })

/** 收藏、更多。内容是图片时，这几个在图片的下面 */
function Tools({ r }: { r: ResultView }) {
  const { t } = useTranslation('common')
  const menu = useMenu()
  const saved = useIsSaved(r.draft.id)
  const toggle = useToggleSaved()
  const { groups } = useResultMenu(r)
  return (
    <>
      <IconButton testId={ids.lookup.save} icon="bookmark" size="medium" pressed={saved} label={saved ? t('action.saved') : t('action.favorite')} onClick={() => toggle(r.draft)} />
      <IconButton testId={ids.lookup.more} icon="more" size="medium" label={t('action.more')} aria-haspopup="menu" onClick={menu.open} />
      <ActionMenu control={menu} label={t('action.more')} groups={groups} />
    </>
  )
}

interface SavedViewProps {
  r: ResultView | null
  /** 列表旁边的一栏，或者手机、竖着的 iPad 上整屏的 */
  place: 'pane' | 'page'
  /** 没有结果时，用哪本书的样子 */
  book: Book | undefined
  onBack?(): void
  onClose(): void
}
/**
 * 收藏的一条的详情。和查询用同一份内容，但这里是在翻自己的本子：
 * 只看存着的，要问 AI 的都要自己点，没接上 AI 也不提。
 */
export function SavedView({ r, place, book, onBack, onClose }: SavedViewProps) {
  const { t } = useTranslation(['lookup', 'favorites'])
  const status = useLookup((s) => s.status)
  const depth = useLookup((s) => s.pile.length)
  const turn = useLookup((s) => s.turn)
  const back = () => {
    if (!lookup.back()) onBack?.()
  }
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.MuiModal-root:not(.MuiModal-hidden)')) return
      if (depth) lookup.back()
      else onClose()
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [onClose, depth])
  // 按浏览器和手机的返回，和左上角的箭头一样一层层退
  useBackLayers(depth, back)
  // 用别的语言存的才写出来，不然每条都写着同一句
  const preferred = useNativeLang()
  const code = r && nativeOf(r) !== preferred ? nativeOf(r) : null
  const pane = place === 'pane'
  const Frame = pane ? Pane : 'div'
  return (
    <Frame>
      <Top>
        {(!pane || depth > 0) && <IconButton testId={ids.lookup.back} icon="back" size="medium" label={t('back')} onClick={back} />}
        <div className="title">
          <strong>{t('favorites:detail')}</strong>
          {code && <small data-testid={ids.lookup.language}>{t('recordLanguage', { language: nativeLanguages.find((x) => x.code === code)?.label ?? code })}</small>}
        </div>
        {r && status === 'result' && r.kind !== 'image' && <Tools r={r} />}
        {/* 刚打开时返回就是回到列表，只留一个。看深了以后，箭头退一步，另一个直接回到列表 */}
        {pane ? <IconButton testId={ids.lookup.close} icon="close" size="medium" label={t('toFavorites')} onClick={onClose} /> : depth > 0 && <IconButton testId={ids.lookup.close} icon="close" size="medium" label={t('toFavorites')} onClick={onClose} />}
      </Top>
      {/* 换了内容才重新进场，收藏、写笔记、查好了的时候不动 */}
      <Body key={turn}>{status === 'result' && r ? <SavedResult key={r.ref.type === 'favorite' ? r.ref.id : `${r.kind}/${r.query}`} r={r} /> : <Waiting book={book} />}</Body>
    </Frame>
  )
}
