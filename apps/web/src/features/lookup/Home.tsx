import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, useData, useNativeLang } from '../../data/index.ts'
import { shouldFocus } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { corner, heroSurface, radius, typeSize } from '../../theme/index.ts'
import { AskForm } from './AskForm.tsx'
import { BookBackdrop } from './BookBackdrop.tsx'
import { Examples } from './Examples.tsx'
import { History } from './History.tsx'
import { useLookup } from './store.ts'

const mask = (image: string) => ({ WebkitMaskImage: image, maskImage: image })
/** 查询框背后是正在读的那本书的竖排正文，中间空出来给输入框 */
const Hero = styled('div')(({ theme }) => ({
  ...heroSurface,
  position: 'relative',
  overflow: 'hidden',
  isolation: 'isolate',
  borderRadius: radius.outer,
  minHeight: 'clamp(320px,46vh,460px)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 28,
  padding: '40px 24px',
  '& > h1': { fontSize: typeSize.headingLarge, lineHeight: '44px', fontWeight: 500, letterSpacing: '-.01em' },
  '& > .text': {
    inset: '28px 32px',
    ...mask('linear-gradient(90deg,transparent,#000 30px calc(50% - 430px),transparent calc(50% - 386px) calc(50% + 386px),#000 calc(50% + 430px))'),
  },
  [theme.containerQueries('page').up(620)]: { '& > h1': { fontSize: typeSize.displayLarge, lineHeight: '52px' } },
  [theme.containerQueries('page').between(620, 1300)]: {
    justifyContent: 'flex-end',
    paddingBottom: 36,
    gap: 22,
    '& > .text': { inset: '28px 32px 184px', ...mask('linear-gradient(#000 40%,transparent)') },
  },
  [theme.containerQueries('page').up(1500)]: { '& > .text': { fontSize: typeSize.headingSmall, inset: '40px 48px' } },
  [theme.containerQueries('page').down(620)]: {
    minHeight: 340,
    marginInline: 'calc(var(--gutter) * -1)',
    borderRadius: `0 0 ${radius.outer}px ${radius.outer}px`,
    padding: '32px 16px 28px',
    justifyContent: 'flex-end',
    gap: 20,
    '& > h1': { fontSize: typeSize.heading, lineHeight: '36px', alignSelf: 'flex-start' },
    '& > .text': { inset: '20px 16px 176px', fontSize: typeSize.bodyLarge, ...mask('linear-gradient(#000 30%,transparent)') },
  },
  '&[data-sheet]': { minHeight: 300, margin: 0, borderRadius: corner.surface, '& > h1': { fontSize: typeSize.heading, lineHeight: '36px' } },
}))

/** 还没有查什么的时候：一个大输入框，查过的，和几个例子 */
export function Home({ book, sheet }: { book: Book | undefined; sheet: boolean }) {
  const { t } = useTranslation('lookup')
  const input = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState(() => useLookup.getState().query)
  const first = useData((s) => s.records.lookups.size === 0)
  const native = useNativeLang()
  // 查询首页上的书只是背景。阅读侧栏才沿用这本书的解释语言。
  const reading = sheet ? book : undefined
  // 用键盘的设备上直接就能打字；平板和手机不自动弹出键盘
  useEffect(() => {
    if (shouldFocus()) input.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div data-testid={ids.lookup.home}>
      <Hero data-sheet={sheet ? '' : undefined}>
        <BookBackdrop book={book} className="text" />
        <h1>{t('home')}</h1>
        <small data-testid={ids.lookup.language}>{t(reading ? 'bookLanguage' : 'defaultLanguage', { language: nativeLanguages.find((x) => x.code === (reading?.record.explainLang ?? native))?.label })}</small>
        <AskForm hero bookId={reading?.id ?? null} value={text} onChange={setText} inputRef={input} />
      </Hero>
      <History query={text} few={sheet ? 5 : 12} />
      <Examples first={first} native={reading?.record.explainLang ?? native} />
    </div>
  )
}
