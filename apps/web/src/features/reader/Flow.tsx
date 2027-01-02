import { styled } from '@mui/material/styles'
import { wordClass } from '@yuibook/shared'
import { type ComponentProps, Fragment, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, type ChapterBlock, heldGroups, heldIn, notedSentences, type Printed, pieces, printed, recutIn, type Sentence, savedWords, tailFrom, useDataShallow, wordSaved } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, fonts, onWebKit, role, typeSize, underline, wordColors } from '../../theme/index.ts'
import { Annotated, BookText } from '../../ui/index.ts'
import { slotsOf } from './buffer.ts'
import { Figure, InlineImage } from './Figure.tsx'
import type { Range, Run } from './runs.ts'

/**
 * 正文。这里的字是普通的 span，不用 MUI 部件：一本书有几千个词，
 * 而且分栏和选字只认普通的文字。样子由上一层的属性决定。
 */
const Root = styled((props: Omit<ComponentProps<typeof BookText>, 'as'>) => <BookText {...props} as="article" />)({
  position: 'absolute',
  left: 0,
  top: 'var(--top)',
  height: 'var(--height)',
  width: 'var(--width)',
  fontWeight: 500,
  fontSize: 'var(--font)',
  lineHeight: 'var(--line)',
  color: role('on-surface'),
  lineBreak: 'strict',
  textSpacingTrim: 'normal',
  hangingPunctuation: 'allow-end',
  // 每一份自己分栏，从哪一栏开始由 useRuns 量好以后写在 left 上。它和垫在开头的空白会盖住上一份最后几行，所以只有字和图接得到点按
  '& > [data-run], & > [data-measure-run]': { position: 'absolute', top: 0, left: 0, height: '100%', width: '100%', padding: '0 var(--pad)', columnGap: 'calc(var(--pad) * 2)', columnFill: 'auto', columnCount: 'var(--columns)' as unknown as number, pointerEvents: 'none', '& > :not(.lead)': { pointerEvents: 'auto' } },
  // 后台离线测算区沿用完全一致的正文分栏与样式，但不参与视觉、点击、焦点和读屏
  '& > [data-measure-run]': { visibility: 'hidden', pointerEvents: 'none', '& > *': { pointerEvents: 'none' } },
  '& > .spacer': { pointerEvents: 'none' },
  // 段落里面用不到版面的宽度。不往下传，开合解析时才不用给每个字重算一遍样式：画着十份时一次省 12 毫秒（2026-12-26）
  '& [data-paragraph]': { '--panel': 'initial', '--width': 'initial', '--pad': 'initial', '--plate': 'initial' },
  '&[data-justify]': { textAlign: 'justify' },
  '&:not([data-justify])': { hyphens: 'manual', overflowWrap: 'anywhere' },
  '& > [data-run] > aside, & > [data-measure-run] > aside': { color: role('on-surface-variant'), fontFamily: fonts.ui, fontSize: typeSize.caption, lineHeight: '22px', paddingBottom: 8, textAlign: 'start', breakAfter: 'avoid' },
  '& > [data-run] > div[data-paragraph], & > [data-measure-run] > div[data-paragraph]': { orphans: 1, widows: 2, textWrap: 'pretty' },
  '&[data-justify] > [data-run] > div[data-paragraph]:not([data-flush]), &[data-justify] > [data-measure-run] > div[data-paragraph]:not([data-flush])': { textIndent: '1em' },
  // 标题、场景分隔都占整数行，左右两页的行才对得齐
  '& > [data-run] > div[data-style=heading], & > [data-measure-run] > div[data-style=heading]': { fontSize: '1.3em', lineHeight: 'calc(var(--line) / 1.3)', fontWeight: 700, marginBottom: 'calc(var(--line) / 1.3 * 1em)', breakAfter: 'avoid', textAlign: 'left' },
  '& > [data-run] > div[data-style=heading] + div[data-style=heading], & > [data-measure-run] > div[data-style=heading] + div[data-style=heading]': { marginTop: 'calc(var(--line) / -1.3 * 1em)' },
  '& > [data-run] > div[data-style=quote], & > [data-measure-run] > div[data-style=quote]': { paddingInlineStart: '2em' },
  '& > [data-run] > div[data-style=verse], & > [data-measure-run] > div[data-style=verse]': { paddingInlineStart: '1.5em', textAlign: 'left' },
  '& > [data-run] > hr, & > [data-measure-run] > hr': { border: 0, margin: 'calc(var(--line) * .5em) 0', textAlign: 'center', color: role('on-surface-variant'), '&::after': { content: '"＊　＊　＊"', fontSize: '.8em', lineHeight: 'calc(var(--line) / .8)' } },
  '& em': { fontStyle: 'normal', textEmphasis: 'filled sesame', textEmphasisPosition: 'over right' },
  '&:not([data-justify]) em': { fontStyle: 'italic', textEmphasis: 'none' },
  '& > [data-run] > [data-style=heading]:has(+ figure), & > [data-measure-run] > [data-style=heading]:has(+ figure)': { marginBottom: '.25em', textWrap: 'balance' },
  // 注音放在行距里。WebKit 会为它把这一行撑高，而且不看行高，只认边距；下边也要收，否则注音离上一行比离自己的字还近
  '& rt': { fontSize: '.42em', marginTop: '-.8em', [onWebKit]: { marginBottom: '-.6em' } },
  '& .tail': { whiteSpace: 'nowrap' },
  '& .loose': { whiteSpace: 'normal' },
  // 连着走的几个字从一个词的后半截连到下一个词。Chromium 会在两个词中间换行，用一个看不见、不占宽度的连字符拦住
  '& .onward::after': { content: '"\\2060"' },
  '& [data-sentence], & [data-measure-sentence]': {
    borderRadius: corner.book,
    transition: 'background .2s',
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
    padding: '.16em 0',
    // 选中马上看得出来，放开时才慢慢淡掉
    '&[data-on]': { background: role('secondary-container'), transition: 'none' },
    '&[data-located]': { background: role('primary-container'), color: role('on-primary-container'), boxShadow: `inset 0 -2px ${role('primary')}` },
  },
  // 写过笔记的，句末右上角一个点。它不占字的位置：写一条笔记，后面的字和分页都不动（2026-12-28）。
  // 要放在最后一截字的前面：放在后面，Chromium 就不把行末的句号收成半个字，那一行会重排
  '& [data-dot]': { position: 'relative', '&::before': { content: '""', position: 'absolute', right: '-.32em', bottom: '.82em', width: '.28em', height: '.28em', borderRadius: '50%', background: role('accent'), pointerEvents: 'none' } },
  // 日语的句号右上角本来就空着，点放在那里，不碰到下一句的第一个字
  '&[data-justify] [data-dot]:not([data-word])::before': { right: '.14em' },
  '[data-no-tap] & [data-word]': { cursor: 'text', '&:hover': { color: 'inherit' } },
  '& [data-word]': {
    cursor: 'pointer',
    '&[data-tapped]': { background: role('primary-container'), color: role('on-primary-container'), borderRadius: corner.joint, boxShadow: `inset 0 -2px ${role('primary')}`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' },
    '&[data-saved]': { ...underline('dotted', 1.5, role('primary')), textUnderlineOffset: '.32em' },
    '@media (hover: hover)': { '&:hover': { color: role('primary') } },
  },
  // 解析开着的那一句，词按词性上色
  '& [data-open] [data-word]': {
    color: 'var(--word, inherit)',
    ...wordColors(),
    '&[data-on]': { background: role('primary-container'), borderRadius: corner.joint, boxShadow: `inset 0 -3px ${role('primary')}`, textDecorationLine: 'none' },
    '&[data-saved]:not([data-on])': { textDecorationColor: role('outline-variant') },
  },
  // 选中的是连着的几个词，中间的空格和标点也标上，不断开
  '& [data-open] [data-between]': { background: role('primary-container'), boxShadow: `inset 0 -3px ${role('primary')}` },
  // 往下滚：跟着页面往下排
  '&[data-scroll]': {
    position: 'static',
    width: 'auto',
    height: 'auto',
    padding: '44px var(--pad) max(var(--reading-tail,40vh),calc(160px + var(--keyboard,0px)))',
    '& > [data-run]': { display: 'flow-root', position: 'static', height: 'auto', width: 'auto', padding: 0, columnCount: 'auto', '& > .lead': { display: 'none' } },
  },
})

/** 不传整本书：书里每做好一句解释就换一份，那样每一句都要重画 */
interface SentenceProps {
  located: boolean
  bookId: string
  lang: Book['lang']
  s: Sentence
  ruby: boolean
  on: boolean
  open: boolean
  word: number | null
  until: number | null
  noted: boolean
  saved: ReadonlySet<string>
  /** 一段的最后一句：末尾几个字连着走，不让“た。”单独占一行 */
  last: boolean
  /** 仅用于离屏分栏测算：不挂 testid/sentence/word 属性，排除重复查询与辅助技术 */
  measuring?: boolean
}
type Held = readonly (readonly [number, number])[]
/** 一截字照书上印的样子画：注音、强调、字里的小图。glued：最后两个字连着走。held：只有这几段字连着走 */
function Text({ bookId, lang, s, at, text, reading, ruby, glued = false, held }: { bookId: string; lang: Book['lang']; s: Sentence; at: number; text: string; reading?: string | undefined; ruby: boolean; glued?: boolean; held?: Held | undefined }) {
  const list = printed(text, at, s.marks, { show: ruby, reading: lang.readingAbove ? reading : undefined, lang })
  if (held) return <HeldText bookId={bookId} list={list} at={at} held={held} />
  return list.map((p, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
    <Bit key={i} bookId={bookId} p={p} glued={glued && i === list.length - 1} />
  ))
}
function Bit({ bookId, p, glued }: { bookId: string; p: Printed; glued: boolean }) {
  if (glued && !p.image && !p.em && !p.ruby && p.text.length > 2)
    return (
      <>
        {p.text.slice(0, -2)}
        <span className="tail">{p.text.slice(-2)}</span>
      </>
    )
  const plain = p.image ? <InlineImage bookId={bookId} file={p.image} /> : p.text
  const inner = p.em ? <em>{plain}</em> : plain
  return p.ruby ? <Annotated ruby={p.ruby}>{inner}</Annotated> : inner
}
/** 一个词里只有几个字连着走：从那里切开。有注音、强调、图的不切 */
function HeldText({ bookId, list, at, held }: { bookId: string; list: readonly Printed[]; at: number; held: Held }) {
  let from = at
  const bits = list.flatMap((p) => {
    const start = from
    const end = start + p.text.length
    from = end
    const cuts = p.image || p.em || p.ruby ? [] : held.flat().filter((n) => n > start && n < end)
    return [...new Set([...cuts, end])].sort((a, b) => a - b).map((to, i, all) => ({ from: all[i - 1] ?? start, to, p: { ...p, text: p.text.slice((all[i - 1] ?? start) - start, to - start) } }))
  })
  return heldGroups(bits, held).map(({ held: together, items }) => {
    const inner = items.map((b) => <Bit key={b.from} bookId={bookId} p={b.p} glued={false} />)
    const key = items[0]?.from
    const end = items.at(-1)?.to ?? 0
    return together ? (
      <span key={key} className={held.some(([a, b]) => a < end && end < b) ? 'tail onward' : 'tail'}>
        {inner}
      </span>
    ) : (
      <Fragment key={key}>{inner}</Fragment>
    )
  })
}
/** 阅读设置里看样子的一句：和正文一样的字和注音，点不了 */
export function Sample({ book, s, ruby }: { book: Book; s: Sentence; ruby: boolean }) {
  let at = 0
  return pieces(s).map((p, i) => {
    const from = at
    at += p.text.length
    // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
    return <Text key={i} bookId={book.id} lang={book.lang} s={s} at={from} text={p.text} reading={p.word?.reading} ruby={ruby} />
  })
}
export const SentenceText = memo(function SentenceText({ bookId, lang, s, ruby, on, open, located, word, until, noted, saved, last, measuring }: SentenceProps) {
  let at = 0
  const all = pieces(s)
  const texts = all.map((p) => p.text)
  // 重新切过词的，段末还照原来的切法连着走
  const held = last && lang.justify && s.cut && recutIn(s) ? heldIn({ ...s, words: s.cut }, { show: ruby, lang }) : undefined
  const cut = last && lang.justify ? tailFrom(texts) : all.length
  // 最后一个词太长，不能整个连着走，就只连它最后两个字
  const glued = !held && last && lang.justify && texts.slice(cut).join('').length < 3 ? cut - 1 : -1
  /** 前面最近的一个词是第几个 */
  let before = -1
  const places = all.map((p) => {
    const from = at
    at += p.text.length
    return { from, to: at }
  })
  const parts = all.map((p, i) => {
    const { from, to } = places[i] as { from: number; to: number }
    const n = p.n ?? -1
    const dot = (noted && !measuring && i === all.length - 1) || undefined
    /** 有一部分连着走，另一部分可以换行 */
    const split = held?.some(([a, b]) => a < to && b > from) && !held.some(([a, b]) => a <= from && to <= b) ? held : undefined
    const loose = split && 'loose'
    if (p.word) before = n
    return p.word ? (
      <span
        key={p.n}
        className={loose}
        data-testid={measuring ? undefined : ids.reader.word}
        data-id={measuring ? undefined : p.n}
        data-word={measuring ? undefined : p.n}
        data-class={measuring ? undefined : wordClass(p.word)}
        data-saved={measuring ? undefined : wordSaved(saved, p.word) || undefined}
        data-on={measuring ? undefined : (open && word !== null && n >= word && n <= (until ?? word)) || undefined}
        data-dot={dot}
      >
        <Text bookId={bookId} lang={lang} s={s} at={from} text={p.text} reading={p.word.reading} ruby={ruby} glued={i === glued} held={split} />
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: 标点没有别的编号，顺序也不会变
      <span key={`gap-${i}`} className={loose} data-between={measuring ? undefined : (open && word !== null && until !== null && before >= word && before < until) || undefined} data-dot={dot}>
        <Text bookId={bookId} lang={lang} s={s} at={from} text={p.text} ruby={ruby} held={split} />
      </span>
    )
  })
  const line = held ? (
    heldGroups(
      places.map((place, i) => ({ ...place, part: parts[i] })),
      held,
    ).map(({ held, items }) => {
      const inner = items.map((it) => it.part)
      return held ? (
        <span key={`tail-${items[0]?.from}`} className="tail">
          {inner}
        </span>
      ) : (
        inner
      )
    })
  ) : (
    <>
      {parts.slice(0, cut)}
      {cut < all.length && <span className="tail">{parts.slice(cut)}</span>}
    </>
  )
  return (
    <>
      <span
        data-testid={measuring ? undefined : ids.reader.sentence}
        data-id={measuring ? undefined : s.id}
        data-sentence={measuring ? undefined : s.index}
        data-measure-sentence={measuring ? '' : undefined}
        data-located={measuring ? undefined : located || undefined}
        data-on={measuring ? undefined : on || undefined}
        data-open={measuring ? undefined : open || undefined}
        data-noted={noted || undefined}
      >
        {line}
      </span>
      {lang.space}
    </>
  )
})

interface FlowProps {
  highlight: string | null
  /** 首次点句提示。false 时留出原位，未传时不占行。 */
  tip?: boolean
  book: Book
  /** 一次只画一章 */
  chapter: Chapter
  /** 最前面放着扉页 */
  plate: boolean
  /** 一页一页翻，不是往下滚 */
  paged: boolean
  /** 这一章拆成的几份，画着第几份到第几份（不含） */
  runs: readonly Run[]
  from: number
  to: number
  /** 窗口之外需固定保留的块（例如活跃选区或远端展开句） */
  extra?: readonly number[]
  /** 翻页离屏分批测算区（最多几块，与可见正文隔离） */
  measure?: Range | null
  /** 正在画着的几份摆的位置和整章的不一样，测算时要另外画一次 */
  apart?: boolean
  /** 往下滚的长章：每一份的上边离第一份多远，没有画的几段照它留空。短章整章都画，是空的 */
  tops?: readonly number[]
  ruby: boolean
  /** 正在读的一句 */
  on: number
  open: number
  /** 标出第几个词到第几个词。词组不止一个 */
  word: number | null
  until: number | null
  action: number
  actionTip: boolean
}
interface PartProps extends Pick<FlowProps, 'highlight' | 'tip' | 'paged' | 'ruby' | 'on' | 'open' | 'word' | 'until' | 'action' | 'actionTip'> {
  bookId: string
  lang: Book['lang']
  run: Run
  runIndex: number
  blocks: readonly ChapterBlock[]
  noted: ReadonlySet<string>
  saved: ReadonlySet<string>
  measuring?: boolean
}
const EMPTY_SET: ReadonlySet<string> = new Set()
const NO_TOPS: readonly number[] = []

/** 一章里的一小份。点一句、念到下一句时，只重画有这一句的那一份 */
const Part = memo(function Part({ bookId, lang, run, runIndex, blocks, paged, ruby, on, open, word, until, action, actionTip, highlight, tip, noted, saved, measuring }: PartProps) {
  const { t } = useTranslation('reader')
  const sentence = (s: Sentence, i: number, block: readonly Sentence[]) => {
    const mine = !measuring && s.index === open
    return (
      <SentenceText
        key={s.id}
        bookId={bookId}
        lang={lang}
        s={s}
        ruby={ruby}
        located={!measuring && s.id === highlight}
        on={!measuring && (s.index === on || s.index === action || mine)}
        open={mine}
        word={mine ? word : null}
        until={mine ? until : null}
        noted={noted.has(s.id)}
        saved={measuring ? EMPTY_SET : saved}
        last={i === block.length - 1}
        measuring={measuring}
      />
    )
  }
  return (
    <div data-run={measuring ? undefined : run.key} data-run-index={measuring ? undefined : runIndex} data-measure-run={measuring ? run.key : undefined} data-measure-index={measuring ? runIndex : undefined} data-scroll={paged ? undefined : ''} aria-hidden={measuring || undefined} inert={measuring || undefined}>
      <div className="lead" />
      {tip !== undefined && (
        <aside data-testid={measuring ? undefined : ids.reader.readingTip} style={{ visibility: tip ? 'visible' : 'hidden' }}>
          {t(actionTip ? 'actions.hint' : 'tapTip')}
        </aside>
      )}
      {blocks.slice(run.from, run.to).map((b) =>
        b.type === 'text' ? (
          <div key={b.key} data-paragraph="" data-style={b.style} data-flush={b.style === 'heading' || b.style === 'verse' || lang.startsFlush(b.sentences[0]?.text ?? '') ? '' : undefined}>
            {b.sentences.map(sentence)}
          </div>
        ) : b.type === 'image' ? (
          <Figure key={b.key} block={b.key} bookId={bookId} image={b} measuring={measuring} />
        ) : (
          <hr key={b.key} />
        ),
      )}
    </div>
  )
})
/** 不在这一份里的，都当作没有，这一份就不用重画 */
const within = (run: Run, sentence: number): number => (sentence >= run.first && sentence <= run.last ? sentence : -1)

export const Flow = memo(function Flow({ book, chapter, plate, paged, runs, from, to, extra, measure, apart = false, tops = NO_TOPS, ruby, on, open, word, until, action, actionTip, highlight, tip }: FlowProps) {
  const saved = useDataShallow((s) => savedWords(s, book.lang.code))
  const noted = useDataShallow((s) => notedSentences(s, book))
  const { blocks } = chapter
  const lit = book.indexOf(highlight)
  const renderPart = (runIndex: number, measuring = false) => {
    const run = runs[runIndex]
    if (!run || !blocks) return null
    const opened = measuring ? -1 : within(run, open)
    return (
      <Part
        key={measuring ? `m-${run.key}` : run.key}
        bookId={book.id}
        lang={book.lang}
        run={run}
        runIndex={runIndex}
        blocks={blocks}
        paged={paged}
        ruby={ruby}
        on={measuring ? -1 : within(run, on)}
        open={opened}
        word={opened < 0 ? null : word}
        until={opened < 0 ? null : until}
        action={measuring ? -1 : within(run, action)}
        actionTip={actionTip}
        highlight={measuring || within(run, lit) < 0 ? null : highlight}
        {...(plate && runIndex === 0 && tip !== undefined ? { tip } : {})}
        noted={noted}
        saved={measuring ? EMPTY_SET : saved}
        measuring={measuring}
      />
    )
  }
  const { slots, tail } = slotsOf(blocks ? runs.length : 0, { from, to }, extra ?? [], tops)
  const measureIndices: number[] = []
  if (blocks && paged && measure && measure.to > measure.from) {
    for (let i = Math.max(0, measure.from); i < Math.min(runs.length, measure.to); i++) {
      // 已经作为可见正文挂载的块无需在测算区重复渲染
      if (!apart && i >= from && i < to) continue
      measureIndices.push(i)
    }
  }
  return (
    <Root key={chapter.id} lang={book.lang} data-testid={ids.reader.text} data-id={chapter.id} data-justify={book.lang.justify ? '' : undefined} data-ruby={ruby ? 'on' : 'off'} data-scroll={paged ? undefined : ''}>
      {slots.map(({ run, gap }) => (
        // 每一份认自己的编号：前面收走、补上几份时，画着的不重画
        <Fragment key={runs[run]?.key}>
          {gap > 0 && <div className="spacer" style={{ height: gap }} aria-hidden="true" />}
          {renderPart(run, false)}
        </Fragment>
      ))}
      {measureIndices.map((idx) => renderPart(idx, true))}
      {tail > 0 && <div className="spacer" style={{ height: tail }} aria-hidden="true" />}
    </Root>
  )
})
