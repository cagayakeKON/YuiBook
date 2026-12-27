import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, firstChapter, positionOf, savedSentences, timelineOf, useBackgroundPlayback, useData, useDataShallow, useSettings, usesRecording } from '../../data/index.ts'
import { loadPosition } from '../../data/start.ts'
import { clock } from '../../engine/time.ts'
import { paths, useGo } from '../../navigation.ts'
import { holdAudio, listen, useIsPlaying } from '../player/index.ts'

/** 两种书架用同一处阅读位置和播放时间。只预览时不改变进度。 */
export function useBookPreview(book: Book) {
  const { t } = useTranslation(['shelf', 'common'])
  const go = useGo()

  const at = useData((s) => positionOf(s, book))
  const saved = useDataShallow((s) => [...savedSentences(s, book)])
  const playing = useIsPlaying(book.id)

  // 读到的那一章还没有读进来
  const here = at < 0 ? firstChapter(book) : book.chapterAt(at)
  const waiting = !!here?.done && !here.blocks
  useEffect(() => {
    if (waiting) void loadPosition(book.id)
  }, [waiting, book.id])
  const many = book.chapters.length > 1
  const total = book.sentences.length
  const open = () => go(paths.read(book.id), { book: book.id })
  const background = useBackgroundPlayback((s) => s.on)
  /** 开着后台播放，就在书架上念；没有开，就进书里念。正在念的，两种都是停下 */
  const play = () => {
    if (playing || background) return listen(book, at)
    holdAudio()
    go(paths.read(book.id), { book: book.id, play: true })
  }

  const time = timelineOf(book)
  const rate = useSettings((s) => s.rate)
  const left = clock((at < 0 ? time.duration : Math.max(0, time.duration - (time.starts[at] ?? 0))) / rate)
  const length = usesRecording(book) ? t(at < 0 ? 'playTotal' : 'playLeft', { time: left }) : `${t('listenAloud')} ≈ ${left}`
  const progress = t('progressHint', { n: Math.max(0, at + 1), total, saved: saved.length })
  return { at, saved, playing, here, many, total, open, play, left, length, progress }
}
