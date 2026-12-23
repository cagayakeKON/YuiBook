import { type CSSObject, styled } from '@mui/material/styles'
import { radius, role, wordColors } from '../theme/index.ts'
import { Pressable } from './rows.tsx'

const LINE = 'var(--gloss-line,1.36)'
export const GlossRow = styled('div')({ display: 'flex', flexWrap: 'wrap' })
/**
 * 逐词对照的一格：读音在上，意思在下，不用对照列表。
 * 字号由放它的地方给：--gloss-text 原文，--gloss-reading 读音，--gloss-meaning 意思，--gloss-line 行高。
 */
const look: CSSObject = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  borderRadius: radius.row,
  ...wordColors(),
  '&[data-on]': { backgroundColor: `var(--word-container, ${role('primary-container')})` },
  '& > small': { fontSize: 'var(--gloss-reading,14px)', lineHeight: LINE, minHeight: `calc(${LINE}*1em)`, color: role('on-surface-variant') },
  '& > b': { fontSize: 'var(--gloss-text,28px)', lineHeight: LINE, fontWeight: 600, whiteSpace: 'nowrap', color: `var(--word, ${role('on-surface')})` },
  '& > i': { fontSize: 'var(--gloss-meaning,14px)', lineHeight: LINE, textAlign: 'center', color: role('on-surface-variant') },
}
export const Gloss = styled(Pressable)(look)
/** 只给人看，不能点 */
export const GlossText = styled('span')(look)
