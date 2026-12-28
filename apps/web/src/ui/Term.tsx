import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { corner, role, typeSize, visuallyHidden } from '../theme/index.ts'

const Root = styled('span')({
  position: 'relative',
  flex: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  maxWidth: '100%',
  padding: '0 7px',
  borderRadius: corner.book,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  fontWeight: 500,
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  color: `var(--tag-fg, ${role('on-surface-variant')})`,
  background: `var(--tag-bg, color-mix(in srgb, ${role('on-surface')} 7%, transparent))`,
  '&[data-tinted]': { color: `var(--tag-fg, var(--word, ${role('on-surface-variant')}))`, background: `var(--tag-bg, color-mix(in srgb, var(--word, ${role('on-surface')}) 12%, transparent))` },
  '&[data-early]': { animation: 'arrive .2s 1.2s both' },
  // 同一个标签里的第二样，中间只隔一条细线
  '& > span + span[aria-hidden]:not(:first-of-type)': { marginLeft: 7, paddingLeft: 7, backgroundImage: 'linear-gradient(color-mix(in srgb, currentColor 38%, transparent) 0 0)', backgroundSize: '1px 11px', backgroundPosition: '0 50%', backgroundRepeat: 'no-repeat' },
})
const Spoken = styled('span')(visuallyHidden)

/** 词典里的说法：一个意思的用法、外面的 AI 是谁。角比较方，和用户自己加的圆头标签分得开。tinted 按词性着色 */
export function Term({ id, tinted, children }: { id: string; tinted?: boolean; children: ReactNode }) {
  return (
    <Root data-id={id} data-tinted={tinted ? '' : undefined}>
      {children}
    </Root>
  )
}
/** early 是内容可能马上要换：先占着位置不画，等不到再淡出来，免得刚看清就变了。写成缩写的几样合在一个标签里。spoken 是全称，给读屏软件念，鼠标停上去也看得到 */
export function ShortTerm({ testId, lang, parts, spoken, early }: { testId: string; lang: string; parts: { id: string; text: string }[]; spoken: string; early?: boolean }) {
  return (
    <Root data-testid={testId} data-tinted="" data-early={early ? '' : undefined} lang={lang} title={spoken}>
      {parts.map((p) => (
        <span key={p.id} data-id={p.id} aria-hidden>
          {p.text}
        </span>
      ))}
      <Spoken>{spoken}</Spoken>
    </Root>
  )
}
export const TermRow = styled('span')({ display: 'inline-flex', flexWrap: 'wrap', gap: 4 })
