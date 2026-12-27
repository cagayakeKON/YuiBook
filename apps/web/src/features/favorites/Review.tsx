import { styled } from '@mui/material/styles'
import { createContext, type ReactNode, useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { FavoriteView } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Pressable } from '../../ui/index.ts'

const Review = createContext<{ seen: ReadonlySet<string>; show(id: string): void } | null>(null)

/** 临时复习仅在列表内生效。以收藏 ID 记住已揭晓项，虚拟行卸载时不丢。 */
export function ReviewScope({ active, children }: { active: boolean; children: ReactNode }) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set())
  if (!active && seen.size) setSeen(new Set())
  const value = useMemo(() => (active ? { seen, show: (id: string) => setSeen((prev) => new Set(prev).add(id)) } : null), [active, seen])
  return <Review value={value}>{children}</Review>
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
