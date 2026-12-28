import { styled } from '@mui/material/styles'
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, run, setWordReview } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { IconButton, Pressable } from '../../ui/index.ts'

const Review = createContext<{ seen: ReadonlySet<string>; show(id: string): void } | null>(null)

/** 临时复习仅在列表内生效。以收藏 ID 记住已揭晓项，虚拟行卸载时不丢。 */
export function ReviewScope({ active, children }: { active: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set())
  if (!active && seen.size) setSeen(new Set())
  const value = useMemo(() => (active ? { seen, show: (id: string) => setSeen((prev) => new Set(prev).add(id)) } : null), [active, seen])
  return <Review value={value}>{children}</Review>
}

export function ReviewFlag({ v, detail = false }: { v: FavoriteView; detail?: boolean }) {
  const { t } = useTranslation('favorites')
  const review = useContext(Review)
  const marked = !!v.record.review
  return (
    <IconButton
      testId={detail ? ids.favorites.detailFlag : ids.favorites.reviewFlag}
      data-id={v.text}
      label={`${t(marked ? 'practice.remove' : 'practice.add')} · ${v.text}`}
      pressed={marked}
      sx={{ width: 44, height: 44, '--icon-fg': role(marked ? 'primary' : 'on-surface-variant') }}
      glyph={
        <svg width="21" height="21" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M5 21V4Q9 2 13 4T21 4V15Q17 17 13 15T5 15" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" fill={marked ? 'currentColor' : 'none'} />
        </svg>
      }
      onClick={(e) => {
        e.stopPropagation()
        run(setWordReview({ id: v.id, review: !marked }))
        if (!marked) review?.show(v.id)
      }}
    />
  )
}
export function useRevealed(id: string) {
  return useContext(Review)?.seen.has(id)
}
export function useCurtain() {
  return !!useContext(Review)
}

const Curtain = styled(Pressable)({
  '&&': { position: 'relative', textAlign: 'left', font: 'inherit', color: 'inherit', maxWidth: '100%', width: '100%', borderRadius: corner.joint },
  '& > span': { visibility: 'hidden' },
  '&::before': { content: '""', position: 'absolute', inset: '3px 0', maxWidth: '9em', background: role('surface-container-high'), borderRadius: corner.joint },
  '&::after': { content: '""', position: 'absolute', top: '50%', left: 0, right: 0, height: 44, transform: 'translateY(-50%)' },
})

export function Answer({ v, children, className }: { v: FavoriteView; children: ReactNode; className: string }) {
  const { t } = useTranslation('favorites')
  const review = useContext(Review)
  if (!review || review.seen.has(v.id)) return <span className={className}>{children}</span>
  return (
    <Curtain className={className} data-testid={ids.favorites.reveal} data-id={v.text} aria-label={t('reveal', { word: v.text })} onClick={() => review.show(v.id)}>
      <span aria-hidden>{children}</span>
    </Curtain>
  )
}
