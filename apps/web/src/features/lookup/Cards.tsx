import { type CSSObject, styled, type Theme } from '@mui/material/styles'
import type { CSSProperties, ReactNode } from 'react'
import { heroSurface, radius, role, typeSize } from '../../theme/index.ts'

/**
 * 结果最上面的一大块。正在查、没查到、查到了，用的是同一套版面，
 * 查的内容一直在它的位置上，解释在下面长出来。
 */
const corner = `var(--card-radius,${radius.outer}px)`
const wide = (theme: Theme, style: CSSObject): CSSObject => ({ [theme.containerQueries('page').up(620)]: style })
/** 标题的大小跟着字数变：一个词放得很大，长的短语也不会撑破。--len 是折算成全角字以后的长度 */
const fit = (min: number, max: number, percent: number) => `max(${min}px,min(${max}px,calc(${percent}cqi/var(--len))))`
export const lengthStyle = (width: number): CSSProperties => ({ '--len': Math.max(2, width).toFixed(1) }) as CSSProperties

/** 单词和短语：深色的一整块 */
export const HeroCard = styled('div', { shouldForwardProp: (p) => p !== 'side' })<{ side: 'seal' | 'none' }>(({ theme }) => ({
  ...heroSurface,
  // 深色块上的标签、剪下来的原文，都用这一块自己的字色
  '--tag-fg': 'currentColor',
  '--tag-bg': `color-mix(in srgb, ${role('on-hero')} 18%, transparent)`,
  '--word': role('on-hero'),
  '--mark-bg': `color-mix(in srgb, ${role('on-hero')} 22%, transparent)`,
  '--cut-fg': `color-mix(in srgb, ${role('on-hero')} 84%, transparent)`,
  '--saved-bg': role('on-hero'),
  '--saved-fg': role('hero'),
  position: 'relative',
  borderRadius: corner,
  padding: '24px 20px 20px',
  overflow: 'hidden',
  display: 'grid',
  gap: 20,
  '& h1': { fontSize: fit(26, 112, 74), lineHeight: 1.45, fontWeight: 600, letterSpacing: '.02em', overflowWrap: 'anywhere' },
  '& h1[data-tight]': { letterSpacing: '-.02em', lineHeight: 1.25 },
  '--ruby-size': '.24em',
  '--ruby-gap': '.12em',
  '--ruby-color': `color-mix(in srgb, ${role('on-hero')} 90%, transparent)`,
  // 大印记：窄的时候贴在右上角，宽的时候占一栏
  '& > i': { position: 'absolute', right: -20, top: -20, width: 'min(40cqi,180px) !important' },
  ...wide(theme, {
    gridTemplateColumns: 'minmax(0,1fr) auto',
    alignItems: 'center',
    gap: 24,
    padding: '32px 40px 36px',
    '& > i': { position: 'static', width: 'clamp(180px,29cqi,360px) !important' },
  }),
  [theme.containerQueries('page').up(1100)]: { padding: '44px 64px 52px', gap: 40 },
  variants: [
    {
      props: { side: 'seal' },
      style: { [theme.containerQueries('page').down(620)]: { '& h1': { marginTop: 'calc(min(40cqi,180px) - 52px)' } }, ...wide(theme, { '& h1': { fontSize: fit(28, 128, 46) } }) },
    },
    { props: { side: 'none' }, style: wide(theme, { gridTemplateColumns: 'minmax(0,1fr)', '& h1': { fontSize: fit(28, 112, 70) } }) },
  ],
}))
/** 句子：原句就是标题，每个词带着读音和意思 */
export const SentenceCard = styled('div')(({ theme }) => ({
  position: 'relative',
  borderRadius: corner,
  background: role('paper'),
  padding: '24px 20px',
  '--gloss-top': '12px',
  '& h1': { fontSize: typeSize.heading, lineHeight: 1.7, fontWeight: 500, overflowWrap: 'anywhere' },
  ...wide(theme, { padding: '36px 40px 40px', '--gloss-text': 'clamp(28px,3.4cqi,46px)', '--gloss-gap': '24px 6px' }),
  [theme.containerQueries('page').up(1100)]: { padding: '44px 56px 48px' },
}))
/** 图片：左边是图，右边一行一行对着看 */
export const PictureCard = styled('div')(({ theme }) => ({
  position: 'relative',
  borderRadius: corner,
  background: role('paper'),
  display: 'grid',
  overflow: 'hidden',
  '& > :last-child': { padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: 20 },
  [theme.containerQueries('page').up(860)]: { gridTemplateColumns: 'minmax(0,1.15fr) minmax(0,1fr)', '& > :last-child': { padding: 40 } },
}))
/** 用户自己的图片整张都看得见，不裁掉 */
export const OwnPicture = styled('div')({ position: 'relative', width: 'fit-content', margin: 'auto', '& > img': { display: 'block', maxWidth: '100%', maxHeight: 'min(68vh,720px)' } })
export const Picture = styled('div')(({ theme }) => ({
  position: 'relative',
  overflow: 'hidden',
  minHeight: 240,
  background: role('surface-container'),
  '&[data-own]': { display: 'grid', alignItems: 'center' },
  '& > img': { width: '100%', height: '100%', display: 'block', objectFit: 'cover' },
  // 图上的一行字，指着右边那一行时亮起来
  '& u': { position: 'absolute', borderRadius: radius.book, transition: 'background .2s, box-shadow .2s' },
  '& u[data-on]': { background: `color-mix(in srgb, ${role('accent')} 34%, transparent)`, boxShadow: `0 0 0 3px ${role('accent')}` },
  // 右边的字比图长时，图靠上，下面就是纸
  [theme.containerQueries('page').up(860)]: { minHeight: 0, alignSelf: 'start', background: 'none', '& > img': { aspectRatio: '4/3', height: 'auto' } },
}))

/** 标题上面的一小行：词性，或者出自哪本书 */
export const Label = styled('p')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  fontSize: typeSize.bodySmall,
  lineHeight: '24px',
  fontWeight: 500,
  marginBottom: 12,
  '& > [lang]': { marginRight: 14 },
  '[data-hero] &': { opacity: 0.86 },
  ...wide(theme, { fontSize: typeSize.body }),
}))
export const Meaning = styled('p')(({ theme }) => ({
  fontSize: typeSize.titleSmall,
  lineHeight: '32px',
  textWrap: 'pretty',
  margin: 'var(--meaning-gap,22px 0 24px)',
  '[data-hero] &': { margin: '6px 0 24px' },
  ...wide(theme, { fontSize: typeSize.title, lineHeight: '36px' }),
}))
export const Actions = styled('div')(({ theme }) => ({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  '& > .MuiButton-root, & > span > .MuiButton-root': { paddingInline: 'var(--action-pad,18px)' },
  // 够宽时，更多放在右上角，主要的按钮不会被挤成两行
  ...wide(theme, { '& > .more': { position: 'absolute', top: 12, right: 12 } }),
  [theme.containerQueries('page').up(900)]: { '& > .MuiButton-root, & > span > .MuiButton-root': { paddingInline: 'var(--action-pad,24px)' } },
}))

const Columns = styled('div')(({ theme }) => ({
  display: 'grid',
  gap: 40,
  marginTop: 36,
  paddingInline: 'var(--columns-pad,0)',
  '& > *': { display: 'grid', gap: 36, alignContent: 'start' },
  '& > div:empty': { display: 'none' },
  [theme.containerQueries('page').up(760)]: { gridTemplateColumns: 'minmax(0,1.9fr) minmax(260px,1fr)', gap: 48, marginTop: 40 },
  [theme.containerQueries('page').up(1100)]: { columnGap: 72 },
  // 左边没有内容时，旁边的几栏排开来
  '& > div:empty + aside': { gridColumn: '1/-1', gridTemplateColumns: 'repeat(auto-fit,minmax(min(300px,100%),1fr))', gap: 48 },
}))
/** 正文和页边 */
export function TwoColumns({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <Columns>
      <div>{main}</div>
      <aside>{aside}</aside>
    </Columns>
  )
}
const Block = styled('section')(({ theme }) => ({
  '& > h2': { ...theme.typography.h4, color: role('on-surface-variant'), marginBottom: 12, '& > small': { fontSize: typeSize.caption, marginLeft: 10, fontWeight: 400 } },
}))
export function Part({ title, hint, children }: { title: string; hint?: string | undefined; children: ReactNode }) {
  return (
    <Block>
      <h2>
        {title}
        {hint && <small>{hint}</small>}
      </h2>
      {children}
    </Block>
  )
}
export const Sheet = styled('div')(({ theme }) => ({
  background: role('paper'),
  borderRadius: radius.inner,
  padding: '24px 20px',
  display: 'grid',
  gap: 28,
  '--gloss-text': '28px',
  '--detail-top': '-8px',
  '&[data-large]': { '--gloss-text': '32px' },
  ...wide(theme, { padding: '32px 36px' }),
}))
