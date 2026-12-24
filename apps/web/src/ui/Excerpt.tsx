import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import { corner, role, typeSize, visuallyHidden } from '../theme/index.ts'
import { BookText } from './BookText.tsx'

export interface Cutting {
  before: string
  text: string
  after: string
  /** 前面、后面还有字，是剪断的 */
  cutBefore: boolean
  cutAfter: boolean
}
const FADE = 20
// 变形放不下时换到下一行，不把原文挤没
const Root = styled('span')({ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 8px', minWidth: 0, margin: '3px 0' })
const Cut = styled(BookText)({
  display: 'flex',
  flex: '1 1 11em',
  minWidth: 0,
  maxWidth: 'max-content',
  fontSize: typeSize.bodySmall,
  lineHeight: '24px',
  color: `var(--cut-fg, color-mix(in srgb, ${role('on-surface-variant')} 88%, transparent))`,
  // 放不下时先缩前后的字。前面的从左边缩，后面的从右边缩，词自己不缩，比一行还长才换行
  '& > span': { display: 'flex', flex: '0 1000 auto', minWidth: 0, overflow: 'hidden', whiteSpace: 'pre' },
  '& > span:first-of-type': { justifyContent: 'flex-end', '&[data-cut]': { maskImage: `linear-gradient(90deg, #0003, #000 ${FADE}px)` } },
  '& > span:last-of-type[data-cut]': { maskImage: `linear-gradient(270deg, #0003, #000 ${FADE}px)` },
  // 和正文里打开的那一句同一种底色
  '& > mark': { flex: 'none', maxWidth: '100%', overflowWrap: 'anywhere', margin: '0 1px', padding: '0 3px', borderRadius: corner.joint, fontWeight: 600, color: `var(--word, ${role('on-surface')})`, background: `var(--mark-bg, ${role('secondary-container')})` },
})
const Label = styled('small')({ flex: 'none', fontSize: typeSize.captionSmall, lineHeight: '20px', color: `var(--cut-fg, ${role('on-surface-variant')})` })
const Hidden = styled('span')(visuallyHidden)

/** 从书里剪下来的一小段，标出其中一个词。label 是它在这里的变形，spoken 给读屏软件念 */
export function Excerpt({ testId, cutting, lang, label, spoken }: { testId: string; cutting: Cutting; lang: Language; label?: { text: string; lang: string } | undefined; spoken: string }) {
  const { before, text, after, cutBefore, cutAfter } = cutting
  return (
    <Root data-testid={testId} data-id={text}>
      <Hidden>{spoken}</Hidden>
      <Cut lang={lang} aria-hidden>
        <span data-cut={cutBefore || undefined}>{before}</span>
        <mark>{text}</mark>
        <span data-cut={cutAfter || undefined}>{after}</span>
      </Cut>
      {label?.text && (
        <Label lang={label.lang} aria-hidden>
          {label.text}
        </Label>
      )}
    </Root>
  )
}
