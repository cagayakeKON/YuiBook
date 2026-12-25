import { styled } from '@mui/material/styles'
import { wordClass } from '@yuibook/shared'
import { type ComponentProps, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, type ChapterBlock, notedSentences, type Printed, pieces, printed, type Sentence, savedWords, tailFrom, useDataShallow, wordSaved } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, fonts, onWebKit, role, typeSize, wordColors } from '../../theme/index.ts'
import { Annotated, BookText, Button } from '../../ui/index.ts'
import { Figure, InlineImage } from './Figure.tsx'
import type { Run } from './runs.ts'
import { reader } from './store.ts'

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
  '& > [data-run]': { position: 'absolute', top: 0, left: 0, height: '100%', width: '100%', padding: '0 var(--pad)', columnGap: 'calc(var(--pad) * 2)', columnFill: 'auto', columnCount: 'var(--columns)' as unknown as number, pointerEvents: 'none', '& > :not(.lead)': { pointerEvents: 'auto' } },
  '&[data-justify]': { textAlign: 'justify' },
  '&:not([data-justify])': { hyphens: 'manual', overflowWrap: 'anywhere' },
  '& > [data-run] > aside': { color: role('on-surface-variant'), fontFamily: fonts.ui, fontSize: typeSize.caption, lineHeight: '22px', paddingBottom: 8, textAlign: 'start', breakAfter: 'avoid' },
  '& > [data-run] > div[data-paragraph]': { orphans: 1, widows: 2, textWrap: 'pretty' },
  '&[data-justify] > [data-run] > div[data-paragraph]:not([data-flush])': { textIndent: '1em' },
  // 标题、场景分隔都占整数行，左右两页的行才对得齐
  '& > [data-run] > div[data-style=heading]': { fontSize: '1.3em', lineHeight: 'calc(var(--line) / 1.3)', fontWeight: 700, marginBottom: 'calc(var(--line) / 1.3 * 1em)', breakAfter: 'avoid', textAlign: 'left' },
  '& > [data-run] > div[data-style=heading] + div[data-style=heading]': { marginTop: 'calc(var(--line) / -1.3 * 1em)' },
  '& > [data-run] > div[data-style=quote]': { paddingInlineStart: '2em' },
  '& > [data-run] > div[data-style=verse]': { paddingInlineStart: '1.5em', textAlign: 'left' },
  '& > [data-run] > hr': { border: 0, margin: 'calc(var(--line) * .5em) 0', textAlign: 'center', color: role('on-surface-variant'), '&::after': { content: '"＊　＊　＊"', fontSize: '.8em', lineHeight: 'calc(var(--line) / .8)' } },
  '& em': { fontStyle: 'normal', textEmphasis: 'filled sesame', textEmphasisPosition: 'over right' },
  '&:not([data-justify]) em': { fontStyle: 'italic', textEmphasis: 'none' },
  '& > .turn': { display: 'flex', justifyContent: 'center', fontFamily: fonts.ui, padding: '2.4em 0 0', '&[data-start]': { justifyContent: 'start', padding: '1.2em 0 .35em', '--text-fg': role('on-surface-variant') } },
  '& > [data-run] > [data-style=heading]:has(+ figure)': { marginBottom: '.25em', textWrap: 'balance' },
  // 注音放在行距里。WebKit 会为它把这一行撑高，而且不看行高，只认边距；下边也要收，否则注音离上一行比离自己的字还近
  '& rt': { fontSize: '.42em', marginTop: '-.8em', [onWebKit]: { marginBottom: '-.6em' } },
  '& .tail': { whiteSpace: 'nowrap' },
  '& [data-sentence]': {
    borderRadius: corner.book,
    transition: 'background .2s',
    boxDecorationBreak: 'clone',
    WebkitBoxDecorationBreak: 'clone',
    padding: '.16em 0',
    '&[data-on]': { background: role('secondary-container') },
    '&[data-located]': { background: role('primary-container'), color: role('on-primary-container'), boxShadow: `inset 0 -2px ${role('primary')}` },
    '&[data-noted]::after': { content: '""', display: 'inline-block', width: '.32em', height: '.32em', borderRadius: '50%', margin: '0 .1em', verticalAlign: '.5em', background: role('accent') },
  },
  '[data-no-tap] & [data-word]': { cursor: 'text', '&:hover': { color: 'inherit' } },
  '& [data-word]': {
    cursor: 'pointer',
    '&[data-saved]': { textDecoration: `underline dotted 1.5px ${role('primary')}`, textUnderlineOffset: '.32em' },
    '@media (hover: hover)': { '&:hover': { color: role('primary') } },
  },
  // 解析开着的那一句，词按词性上色
  '& [data-open] [data-word]': {
    color: 'var(--word, inherit)',
    ...wordColors(),
    '&[data-on]': { background: role('primary-container'), borderRadius: corner.joint, boxShadow: `inset 0 -3px ${role('primary')}`, textDecoration: 'none' },
    '&[data-saved]:not([data-on])': { textDecorationColor: role('outline-variant') },
  },
  // 选中的是连着的几个词，中间的空格和标点也标上，不断开
  '& [data-open] [data-between]': { background: role('primary-container'), boxShadow: `inset 0 -3px ${role('primary')}` },
  // 往下滚：跟着页面往下排
  '&[data-scroll]': { position: 'static', width: 'auto', height: 'auto', padding: '44px var(--pad) max(var(--reading-tail,40vh),calc(160px + var(--keyboard,0px)))', '& > [data-run]': { position: 'static', height: 'auto', width: 'auto', padding: 0, columnCount: 'auto', '& > .lead': { display: 'none' } } },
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
}
/** 一截字照书上印的样子画：注音、强调、字里的小图。glued：最后两个字连着走 */
function Text({ bookId, lang, s, at, text, reading, ruby, glued = false }: { bookId: string; lang: Book['lang']; s: Sentence; at: number; text: string; reading?: string | undefined; ruby: boolean; glued?: boolean }) {
  const list = printed(text, at, s.marks, { show: ruby, reading: lang.readingAbove ? reading : undefined, lang })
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
const SentenceText = memo(function SentenceText({ bookId, lang, s, ruby, on, open, located, word, until, noted, saved, last }: SentenceProps) {
  let at = 0
  const all = pieces(s)
  const texts = all.map((p) => p.text)
  const cut = last && lang.justify ? tailFrom(texts) : all.length
  // 最后一个词太长，不能整个连着走，就只连它最后两个字
  const glued = last && lang.justify && texts.slice(cut).join('').length < 3 ? cut - 1 : -1
  /** 前面最近的一个词是第几个 */
  let before = -1
  const parts = all.map((p, i) => {
    const from = at
    const n = p.n ?? -1
    at += p.text.length
    if (p.word) before = n
    return p.word ? (
      <span key={p.n} data-testid={ids.reader.word} data-id={p.n} data-word={p.n} data-class={wordClass(p.word)} data-saved={wordSaved(saved, p.word) || undefined} data-on={(open && word !== null && n >= word && n <= (until ?? word)) || undefined}>
        <Text bookId={bookId} lang={lang} s={s} at={from} text={p.text} reading={p.word.reading} ruby={ruby} glued={i === glued} />
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: 标点没有别的编号，顺序也不会变
      <span key={`gap-${i}`} data-between={(open && word !== null && until !== null && before >= word && before < until) || undefined}>
        <Text bookId={bookId} lang={lang} s={s} at={from} text={p.text} ruby={ruby} />
      </span>
    )
  })
  return (
    <>
      <span data-testid={ids.reader.sentence} data-id={s.id} data-sentence={s.index} data-located={located || undefined} data-on={on || undefined} data-open={open || undefined} data-noted={noted || undefined}>
        {parts.slice(0, cut)}
        {cut < all.length && <span className="tail">{parts.slice(cut)}</span>}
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
  previous: Chapter | undefined
  next: Chapter | undefined
  /** 最前面放着扉页 */
  plate: boolean
  /** 一页一页翻，不是往下滚 */
  paged: boolean
  /** 这一章拆成的几份，画着第几份到第几份（不含） */
  runs: readonly Run[]
  from: number
  to: number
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
  blocks: readonly ChapterBlock[]
  noted: ReadonlySet<string>
  saved: ReadonlySet<string>
}
/** 一章里的一小份。点一句、念到下一句时，只重画有这一句的那一份 */
const Part = memo(function Part({ bookId, lang, run, blocks, paged, ruby, on, open, word, until, action, actionTip, highlight, tip, noted, saved }: PartProps) {
  const { t } = useTranslation('reader')
  const sentence = (s: Sentence, i: number, block: readonly Sentence[]) => {
    const mine = s.index === open
    return <SentenceText key={s.id} bookId={bookId} lang={lang} s={s} ruby={ruby} located={s.id === highlight} on={s.index === on || s.index === action || mine} open={mine} word={mine ? word : null} until={mine ? until : null} noted={noted.has(s.id)} saved={saved} last={i === block.length - 1} />
  }
  return (
    <div data-run={run.key} data-scroll={paged ? undefined : ''}>
      <div className="lead" />
      {tip !== undefined && (
        <aside data-testid={ids.reader.readingTip} style={{ visibility: tip ? 'visible' : 'hidden' }}>
          {t(actionTip ? 'actions.hint' : 'tapTip')}
        </aside>
      )}
      {blocks.slice(run.from, run.to).map((b) =>
        b.type === 'text' ? (
          <div key={b.key} data-paragraph="" data-style={b.style} data-flush={b.style === 'heading' || b.style === 'verse' || lang.startsFlush(b.sentences[0]?.text ?? '') ? '' : undefined}>
            {b.sentences.map(sentence)}
          </div>
        ) : b.type === 'image' ? (
          <Figure key={b.key} bookId={bookId} image={b} />
        ) : (
          <hr key={b.key} />
        ),
      )}
    </div>
  )
})
/** 不在这一份里的，都当作没有，这一份就不用重画 */
const within = (run: Run, sentence: number): number => (sentence >= run.first && sentence <= run.last ? sentence : -1)

export const Flow = memo(function Flow({ book, chapter, previous, next, plate, paged, runs, from, to, ruby, on, open, word, until, action, actionTip, highlight, tip }: FlowProps) {
  const { t } = useTranslation('reader')
  const saved = useDataShallow((s) => savedWords(s, book.lang.code))
  const noted = useDataShallow((s) => notedSentences(s, book))
  const { blocks } = chapter
  const lit = book.indexOf(highlight)
  return (
    <Root key={chapter.id} lang={book.lang} data-testid={ids.reader.text} data-id={chapter.id} data-justify={book.lang.justify ? '' : undefined} data-ruby={ruby ? 'on' : 'off'} data-scroll={paged ? undefined : ''}>
      {!paged && from === 0 && previous && !plate && (
        <div className="turn" data-start="">
          <Button testId={ids.reader.previousChapter} variant="text" icon="chevronLeft" onClick={() => reader.turnTo(previous.id, 'end')}>
            {t('previousChapter')}
          </Button>
        </div>
      )}
      {blocks &&
        runs.slice(from, to).map((run) => {
          const opened = within(run, open)
          return (
            <Part
              key={run.key}
              bookId={book.id}
              lang={book.lang}
              run={run}
              blocks={blocks}
              paged={paged}
              ruby={ruby}
              on={within(run, on)}
              open={opened}
              word={opened < 0 ? null : word}
              until={opened < 0 ? null : until}
              action={within(run, action)}
              actionTip={actionTip}
              highlight={within(run, lit) < 0 ? null : highlight}
              {...(plate && run === runs[0] && tip !== undefined ? { tip } : {})}
              noted={noted}
              saved={saved}
            />
          )
        })}
      {!paged && next && blocks && to >= runs.length && (
        <div className="turn">
          <Button testId={ids.reader.nextChapter} variant="tonal" size="large" iconEnd="chevronRight" onClick={() => reader.turnTo(next.id, 'start')}>
            {t('nextChapter')}
          </Button>
        </div>
      )}
    </Root>
  )
})
