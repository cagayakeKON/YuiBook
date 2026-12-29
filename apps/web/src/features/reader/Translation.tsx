import { styled } from '@mui/material/styles'
import type { Language } from '@yuibook/languages'
import { type ElementType, type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button, Reserved } from '../../ui/index.ts'
import { Asking, type Explaining, Spoken, type Trouble, TroubleButtons } from '../explain/index.ts'
import { InlineImage } from './Figure.tsx'
import { size } from './look.ts'
import { clausesOf } from './study.ts'
import { useFontsVersion } from './useViewport.ts'

/** 中文的译文大约是原文的几成长 */
const ROOM = 0.75
const Under = styled('div')({ paddingTop: 6, fontSize: size(14), lineHeight: 1.6, color: role('on-surface-variant'), '& > button': { marginLeft: 4 } })
const Missing = styled('span')({ display: 'block', fontFamily: 'inherit', fontSize: size(14), lineHeight: 1.7, fontWeight: 400, letterSpacing: 0, color: role('on-surface-variant') })
const Clause = styled('span')({ '&[data-break]::before': { content: '"\\A"', whiteSpace: 'pre' } })
/** 能自己写译文的几种没做成 */
const CAN_WRITE: Trouble[] = ['key', 'refused', 'bad', 'offline', 'credit', 'badKey', 'model', 'busy']
/** 换行的地方离正中间不能太远，不然一行很长、一行只有两三个字 */
const NEAR_MIDDLE = [0.3, 0.7] as const

/**
 * 译文怎么断行。正好两行时，从离中间最近的标点那里换，不把一个短句切成两截；这样会多出一行就不换。
 * 三行以上记在 data-prose 上，由外面换成正文的字号。滚得动的才能用键盘走到。
 */
function useLines(text: string, box: RefObject<HTMLElement | null>, line: RefObject<HTMLElement | null>): void {
  const fonts = useFontsVersion()
  // biome-ignore lint/correctness/useExhaustiveDependencies: 字、字体变了要重新量
  useLayoutEffect(() => {
    const [outer, inner] = [box.current, line.current]
    if (!outer) return
    let width = -1
    const fit = () => {
      if (outer.clientWidth === width) return
      width = outer.clientWidth
      delete outer.dataset.prose
      const clauses = [...(inner?.children ?? [])] as HTMLElement[]
      for (const c of clauses) delete c.dataset.break
      const lines = () => new Set([...(inner?.getClientRects() ?? [])].map((r) => Math.round(r.top))).size
      const count = lines()
      if (count > 2) outer.dataset.prose = ''
      if (count === 2) {
        let before = 0
        const places = clauses.map((c) => {
          const at = before / text.length
          before += c.textContent?.length ?? 0
          return { c, at }
        })
        for (const { c } of places.filter(({ at }) => at >= NEAR_MIDDLE[0] && at <= NEAR_MIDDLE[1]).sort((x, y) => Math.abs(x.at - 0.5) - Math.abs(y.at - 0.5))) {
          c.dataset.break = ''
          if (lines() === 2) break
          delete c.dataset.break
        }
      }
      if (outer.scrollHeight > outer.clientHeight + 1) outer.tabIndex = 0
      else outer.removeAttribute('tabindex')
    }
    fit()
    const watch = new ResizeObserver(fit)
    watch.observe(outer)
    return () => watch.disconnect()
  }, [text, fonts])
}

interface TranslationProps {
  bookId: string
  ex: Explaining
  lang: Language
  /** 译文外面的一层，和字的样子。两种排法各有各的 */
  Quote: ElementType
  Text: ElementType
  /** 译文的字体。提示和原因用界面的字体 */
  font?: string
  onWrite(): void
  /** 正在查的时候放在右边的 */
  extra?: ReactNode
}
/** 译文的位置：正在查时写“正在查”，没有做成时写原因。位置事先留好，写出来以后下面不跳 */
export function Translation({ bookId, ex, lang, Quote, Text, font, onWrite, extra }: TranslationProps) {
  const { t } = useTranslation(['explain', 'reader'])
  const { s, asking, slow, trouble, gaps, retry } = ex
  const [start] = useState({ asking, had: !!s.translation, letters: asking ? Math.ceil(lang.width(s.text) * ROOM) : 0 })
  const box = useRef<HTMLElement>(null)
  const line = useRef<HTMLElement>(null)
  const images = useMemo(() => s.marks.filter((m) => m.type === 'image').sort((a, b) => a.at[0] - b.at[0]), [s.marks])
  const clauses = useMemo(() => clausesOf(s.translation), [s.translation])
  useLines(s.translation, box, line)
  if (ex.offer)
    return (
      <Button testId={ids.explain.retry} variant="tonal" icon="spark" onClick={retry}>
        {t('askSentence')}
      </Button>
    )
  // 只有标点的句子，没有要翻的
  if (!s.translation && !asking && !trouble) return null
  const wait = (
    <>
      <Asking slow={slow} extra={extra} />
      <Missing>{t('reader:canLeave')}</Missing>
    </>
  )
  const why = trouble && (
    <Missing data-testid={ids.explain.trouble} data-id={trouble}>
      {t(`trouble.${trouble}`)}
    </Missing>
  )
  return (
    <>
      <Quote>
        <Text ref={box} data-testid={ids.reader.translationBox}>
          {s.translation ? (
            <Reserved letters={start.letters} data-testid={ids.reader.translation}>
              <span ref={line} style={font ? { fontFamily: font } : undefined}>
                {clauses.map((c, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 固定顺序的几截字
                  <Clause key={i}>
                    {images.length
                      ? c.split(/(▧(?:\[\d+\])?)/).map((part, j) => {
                          if (j % 2 === 0) return part
                          const file = images[part === '▧' ? 0 : Number(part.slice(2, -1)) - 1]?.value
                          // biome-ignore lint/suspicious/noArrayIndexKey: 译文片段按位置排列
                          return file ? <InlineImage key={j} bookId={bookId} file={file} /> : part
                        })
                      : c}
                  </Clause>
                ))}
              </span>
            </Reserved>
          ) : (
            <Reserved letters={start.letters}>{asking ? wait : why}</Reserved>
          )}
        </Text>
      </Quote>
      {s.translation && ((asking && start.had) || trouble || gaps) && (
        <Under>
          {asking ? wait : why}
          {gaps && (
            <>
              {t('gaps')}
              <Button testId={ids.explain.fill} size="small" onClick={retry}>
                {t('fill')}
              </Button>
            </>
          )}
        </Under>
      )}
      {trouble && (
        <TroubleButtons trouble={trouble} onRetry={retry}>
          {!s.translation && CAN_WRITE.includes(trouble) && (
            <Button testId={ids.reader.addTranslation} icon="edit" onClick={onWrite}>
              {t('write')}
            </Button>
          )}
        </TroubleButtons>
      )}
      <Spoken asking={asking} slow={slow} done={start.asking && !trouble} />
    </>
  )
}
