import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, role } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { player, useIsPlaying, usePlayer } from '../player/index.ts'
import { RULE, size } from './look.ts'
import { SaveSentence } from './parts.tsx'
import { reader } from './store.ts'

const Bar = styled('div')({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  whiteSpace: 'nowrap',
  '& > u': { flex: 1 },
  '&& > button': { flex: 'none' },
  '&& > button:not(.play)': { width: 44, height: 44 },
  '& > .play': {
    height: 36,
    padding: '0 15px 0 12px',
    gap: 7,
    borderRadius: corner.panel,
    fontSize: size(13),
    fontWeight: 600,
    background: role('primary-container'),
    color: role('primary'),
    '& > .MuiButton-startIcon': { margin: 0, '& > svg': { width: 18, height: 18 } },
    '&::after': { content: '""', position: 'absolute', inset: '-4px 0' },
  },
})
/** 正文和解释中间的一行：朗读原句、收藏、更多、收起。属于上面的正文，不会以为是在读译文。从这里往下读在“更多”里 */
export function SplitBar({ book, s, onListenOnce }: { book: Book; s: Sentence; onListenOnce(): void }) {
  const { t } = useTranslation(['reader', 'common'])
  const playing = useIsPlaying(book.id)
  const making = usePlayer((x) => x.making && x.playing && x.bookId === book.id)
  return (
    <Bar>
      <Button className="play" testId={ids.reader.listenOnce} variant="tonal" icon={playing ? 'pause' : 'speak'} busy={making} data-state={playing ? 'playing' : 'paused'} onClick={playing ? () => player.stop() : onListenOnce}>
        {t(playing ? 'bar.pause' : 'playOriginal')}
      </Button>
      <u />
      <SaveSentence book={book} s={s} />
      <IconButton testId={ids.reader.more} size="medium" icon="more" label={t('common:action.more')} aria-haspopup="menu" onClick={(e) => reader.menu({ id: s.id, place: { el: e.currentTarget } })} />
      <IconButton testId={ids.reader.close} size="medium" icon="close" label={t('collapse')} onClick={reader.close} />
    </Bar>
  )
}

const StepsRoot = styled('nav')({
  flex: 'none',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)',
  // 文字很长的语言在自己那一格里换行
  columnGap: 6,
  alignItems: 'center',
  padding: '0 8px',
  borderTop: `1px solid ${RULE}`,
  '& > button': { minHeight: 46, padding: '0 8px', gap: 6, fontSize: size(14), fontWeight: 550, whiteSpace: 'normal', justifySelf: 'start', '& > .MuiButton-startIcon, & > .MuiButton-endIcon': { margin: 0 }, '&:last-of-type': { justifySelf: 'end' } },
  '& > small': { fontSize: size(12), fontVariantNumeric: 'tabular-nums', color: role('on-surface-variant') },
})
/** 换一句，放在最下面，拇指够得到。中间写这是本章的第几句 */
export function SplitSteps({ book, s, onStep }: { book: Book; s: Sentence; onStep(delta: number): void }) {
  const { t } = useTranslation('reader')
  const chapter = book.chapters[s.chapter]
  return (
    <StepsRoot aria-label={t('steps')}>
      <Button testId={ids.reader.sentencePrevious} icon="chevronLeft" disabled={s.index === 0} onClick={() => onStep(-1)}>
        {t('previousSentence')}
      </Button>
      <small data-testid={ids.reader.sentencePlace}>{chapter && t('page', { n: s.index - chapter.from + 1, total: chapter.count })}</small>
      <Button testId={ids.reader.sentenceNext} iconEnd="chevronRight" disabled={s.index === book.sentences.length - 1} onClick={() => onStep(1)}>
        {t('nextSentence')}
      </Button>
    </StepsRoot>
  )
}
