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
const ABOVE_TITLE = { position: 'relative', inset: 0, flex: '1 1 0', width: '100%', minHeight: 72 } as const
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
  // 标题和解释语言是一组，挨着放
  '& > .ask': { textAlign: 'center', '& > h1': { fontSize: typeSize.headingLarge, lineHeight: '44px', fontWeight: 500, letterSpacing: '-.01em' }, '& > small': { display: 'block', marginTop: 4, lineHeight: '20px', opacity: 0.86 } },
  '& > .text': {
    inset: '28px 32px',
    ...mask('linear-gradient(90deg,transparent,#000 30px calc(50% - 430px),transparent calc(50% - 386px) calc(50% + 386px),#000 calc(50% + 430px))'),
  },
  [theme.containerQueries('page').up(620)]: { '& > .ask > h1': { fontSize: typeSize.displayLarge, lineHeight: '52px' } },
  [theme.containerQueries('page').between(620, 1300)]: {
    justifyContent: 'flex-end',
    padding: '28px 32px 36px',
    gap: 20,
    // 正文只占标题上面剩下的地方，不垫在字下面
    '& > .text': { ...ABOVE_TITLE, ...mask('linear-gradient(#000 50%,transparent)') },
  },
  [theme.containerQueries('page').up(1500)]: { '& > .text': { fontSize: typeSize.headingSmall, inset: '40px 48px' } },
  [theme.containerQueries('page').down(620)]: {
    minHeight: 'clamp(280px,46vh,340px)',
    padding: '20px 20px 24px',
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    gap: 16,
    '& > .ask': { textAlign: 'left', '& > h1': { fontSize: typeSize.heading, lineHeight: '36px' } },
    '& > .text': { ...ABOVE_TITLE, fontSize: typeSize.bodyLarge, ...mask('linear-gradient(#000 40%,transparent)') },
  },
  // 手机上贴着屏幕的上边和两边
  [theme.breakpoints.down('sm')]: { marginInline: 'calc(var(--gutter) * -1)', borderRadius: `0 0 ${radius.outer}px ${radius.outer}px`, paddingInline: 16 },
  '&[data-sheet]': { minHeight: 300, margin: 0, borderRadius: corner.surface, '& > .ask > h1': { fontSize: typeSize.heading, lineHeight: '36px' } },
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
        <div className="ask">
          <h1>{t('home')}</h1>
          <small data-testid={ids.lookup.language}>{t(reading ? 'bookLanguage' : 'defaultLanguage', { language: nativeLanguages.find((x) => x.code === (reading?.record.explainLang ?? native))?.label })}</small>
        </div>
        <AskForm hero bookId={reading?.id ?? null} value={text} onChange={setText} inputRef={input} />
      </Hero>
      <History query={text} few={sheet ? 5 : 12} />
      <Examples first={first} native={reading?.record.explainLang ?? native} />
    </div>
  )
}
