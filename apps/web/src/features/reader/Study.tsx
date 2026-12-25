import { styled } from '@mui/material/styles'
import { type ReactNode, type Ref, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Sentence, sentenceDraft, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import type { Explaining } from '../explain/index.ts'
import { player, usePlayer } from '../player/index.ts'
import { Grammar, Syntax } from './Folds.tsx'
import { NoteField, placeOf, SaveSentence, Translation } from './parts.tsx'
import { reader, useReader } from './store.ts'
import { Vocabulary } from './Vocabulary.tsx'

/** 译文是这一栏的第一行，左边一条书的颜色 */
const Line = styled('div')({
  position: 'relative',
  margin: '0 0 18px',
  paddingLeft: 16,
  fontSize: '1.14em',
  lineHeight: 1.6,
  fontWeight: 500,
  textWrap: 'pretty',
  overflowWrap: 'anywhere',
  '&::before': { content: '""', position: 'absolute', inset: '.3em auto .3em 0', width: 4, borderRadius: corner.tick, background: role('primary') },
})
const Note = styled('div')({
  borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 78%, transparent)`,
  padding: '14px 0 18px',
  '& .MuiInputBase-root': { background: `color-mix(in srgb, ${role('on-surface')} 4%, transparent)`, borderRadius: corner.control, minHeight: 64, padding: '12px 16px', fontSize: '1em', lineHeight: 1.7 },
})

interface StudyProps {
  book: Book
  ex: Explaining
  word: number | null
  /** 横屏右边那一栏。笔记一直在；竖屏要写的时候才出来 */
  side: boolean
  note: Ref<HTMLTextAreaElement>
  onEdit(): void
  extra?: ReactNode
}
/** 一句的解释：译文、每个词、结构、语法、笔记。竖屏的下半边和横屏的右边是同一份 */
export function Study({ book, ex, word, side, note, onEdit, extra }: StudyProps) {
  const { s } = ex
  const hasNote = useData((x) => x.records.notes.has(sentenceDraft(placeOf(book, s)).id))
  // 清空了笔记，正在写的那一栏也不能突然没有了
  const [had] = useState(hasNote)
  const noting = useReader((x) => x.noting > 0)
  return (
    <>
      <Translation ex={ex} lang={book.lang} Line={Line} onWrite={onEdit} extra={extra} />
      <Vocabulary book={book} ex={ex} word={word} />
      <Syntax book={book} ex={ex} side={side} />
      <Grammar book={book} ex={ex} side={side} />
      {(side || noting || had || hasNote) && (
        <Note>
          <NoteField book={book} s={s} inputRef={note} />
        </Note>
      )}
    </>
  )
}

const Bar = styled('div')({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  '& > u': { flex: 1 },
  '& > .play': { flex: '0 1 auto', height: 44, padding: '0 16px 0 14px', fontSize: typeSize.bodySmall, lineHeight: '20px', whiteSpace: 'normal', '& > .MuiButton-startIcon': { margin: '0 8px 0 0' } },
})
interface OriginalBarProps {
  book: Book
  s: Sentence
  closeLabel: string
  onListenOnce(): void
  /** 放得下时，旁边再放一个往下接着读的。放不下的在“更多”里 */
  onListen?: () => void
  className?: string
}
/** 对原句做的事：朗读、收藏、更多、关闭。和下面的解释分开，不会以为是在读译文 */
export function OriginalBar({ book, s, closeLabel, onListenOnce, onListen, className }: OriginalBarProps) {
  const { t } = useTranslation(['reader', 'common'])
  const playing = usePlayer((x) => x.playing && x.bookId === book.id && !x.clips)
  const making = usePlayer((x) => x.making && x.playing && x.bookId === book.id)
  return (
    <Bar className={className}>
      <Button className="play" testId={ids.reader.listenOnce} variant="tonal" icon={playing ? 'pause' : 'speak'} busy={making} data-state={playing ? 'playing' : 'paused'} onClick={playing ? () => player.stop() : onListenOnce}>
        {t(playing ? 'bar.pause' : 'playOriginal')}
      </Button>
      {onListen && !playing && <IconButton testId={ids.reader.listen} size="medium" icon="play" label={t('listenFromHere')} onClick={onListen} />}
      <u />
      <SaveSentence book={book} s={s} />
      <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
      <IconButton testId={ids.reader.close} size="medium" icon="close" label={closeLabel} onClick={reader.close} />
    </Bar>
  )
}

const StepsRoot = styled('nav')({
  flex: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  borderTop: `1px solid ${role('outline-variant')}`,
  '& > button': { minHeight: 48, padding: '0 10px', fontSize: typeSize.bodySmall },
})
export function Steps({ book, s, onStep, className }: { book: Book; s: Sentence; onStep(delta: number): void; className?: string }) {
  const { t } = useTranslation('reader')
  return (
    <StepsRoot className={className} aria-label={t('steps')}>
      <Button testId={ids.reader.sentencePrevious} icon="chevronLeft" disabled={s.index === 0} onClick={() => onStep(-1)}>
        {t('previousSentence')}
      </Button>
      <Button testId={ids.reader.sentenceNext} iconEnd="chevronRight" disabled={s.index === book.sentences.length - 1} onClick={() => onStep(1)}>
        {t('nextSentence')}
      </Button>
    </StepsRoot>
  )
}
