import { styled } from '@mui/material/styles'
import { type Language, language } from '@yuibook/languages'
import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from 'react'
import { bookFont, role } from '../theme/index.ts'

/** 读音的大小、间隔、颜色由外面用 --ruby-* 调 */
const Root = styled('span')({ fontFamily: 'var(--reading-font, var(--book-font))', '& rt': { fontSize: 'var(--ruby-size,.36em)', letterSpacing: 'var(--ruby-gap,0)', fontWeight: 500, color: `var(--ruby-color,${role('on-surface-variant')})` } })

interface BookTextProps extends Omit<HTMLAttributes<HTMLElement>, 'lang'> {
  lang: Language | string
  as?: ElementType
  children?: ReactNode
  style?: CSSProperties | undefined
}
/** 书里的字：用这种语言的书的字体，并且标明语言，朗读和换行都靠它 */
export function BookText({ lang, as = 'span', style, ...rest }: BookTextProps) {
  const l = typeof lang === 'string' ? language(lang) : lang
  return <Root as={as} lang={l.code} style={{ '--book-font': bookFont(l), ...style } as CSSProperties} {...rest} />
}

/** 字上面标读音。读音只标在汉字上 */
export function Ruby({ text, reading, lang }: { text: string; reading?: string | undefined; lang: Language | string }) {
  const l = typeof lang === 'string' ? language(lang) : lang
  if (!reading) return text
  return l.ruby(text, reading).map((p, i) =>
    p.reading ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
      <ruby key={i}>
        {p.text}
        <rt>{p.reading}</rt>
      </ruby>
    ) : (
      p.text
    ),
  )
}

/** 整截字上面标一个读音，照原书印的样子 */
export function Annotated({ children, ruby }: { children: ReactNode; ruby: string }) {
  return (
    <ruby>
      {children}
      <rt>{ruby}</rt>
    </ruby>
  )
}

export interface MarkedText {
  text: string
  mark?: boolean
}
const Mark = styled('mark')({ background: 'none', color: 'inherit' })
/** 一段文字，标出其中几处。怎么标由外面的样式决定（选中 mark） */
export function Marked({ parts, render }: { parts: MarkedText[]; render?: (part: MarkedText, index: number) => ReactNode }) {
  return parts.map((p, i) => {
    const content = render ? render(p, i) : p.text
    // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
    return p.mark ? <Mark key={i}>{content}</Mark> : content
  })
}
