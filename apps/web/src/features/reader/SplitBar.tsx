import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { Book, Sentence } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, IconButton } from '../../ui/index.ts'
import { player, useIsPlaying, usePlayer } from '../player/index.ts'
import { SaveSentence } from './parts.tsx'
import { reader } from './store.ts'

const Bar = styled('div')({
  position: 'relative',
  zIndex: 1,
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  whiteSpace: 'nowrap',
  '& > u': { flex: 1 },
  '& > .play': { flex: 'none', height: 44, padding: '0 16px 0 14px', fontSize: typeSize.bodySmall, '& > .MuiButton-startIcon': { margin: 0 } },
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
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  borderTop: `1px solid ${role('outline-variant')}`,
  '& > button': { minHeight: 48, padding: '0 10px', fontSize: typeSize.bodySmall },
})
/** 换一句，放在最下面，拇指够得到 */
export function SplitSteps({ book, s, onStep, className }: { book: Book; s: Sentence; onStep(delta: number): void; className?: string }) {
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
