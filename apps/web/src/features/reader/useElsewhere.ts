import { type DeviceKind, deviceKinds } from '@yuibook/shared'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Book, type Chapter, percentOf } from '../../data/index.ts'
import { onArrive } from '../../data/sync/index.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { toast } from '../../ui/index.ts'

/** 说过一次以后，这么久不再说。两台设备同时开着时，不要一直跳出来 */
const QUIET = 5 * 60_000
const isKind = (x: string | undefined): x is DeviceKind => (deviceKinds as readonly (string | undefined)[]).includes(x)

/** 正开着这本书，别的设备读到了别处：底下说一声，点了才跳过去，不自己翻走正在读的页 */
export function useElsewhere(book: Book, chapter: Chapter, inView: (index: number) => boolean, goTo: (index: number) => void): void {
  const { t } = useTranslation(['reader', 'account'])
  const titleOf = useChapterTitle()
  const now = useRef({ book, chapter, inView, goTo, t, titleOf })
  now.current = { book, chapter, inView, goTo, t, titleOf }
  const { id } = book
  useEffect(() => {
    let said = 0
    let there = -1
    return onArrive((writes) => {
      for (const w of writes) {
        if (w.collection !== 'progress' || w.id !== id || !w.record) continue
        const { book: b, chapter: c, t: say, titleOf: name, inView: visible } = now.current
        there = b.indexOf(w.record.sentenceId)
        if (there < 0 || visible(there) || Date.now() - said < QUIET) continue
        said = Date.now()
        const device = say(`account:devices.${isKind(w.record.on) ? w.record.on : 'other'}`)
        const at = b.chapterAt(there)
        const text = at && at !== c && b.chapters.length > 1 ? say('elsewhere.chapter', { device, title: name(at) }) : say('elsewhere.percent', { device, percent: percentOf(b, there) })
        toast(text, { label: say('elsewhere.go'), passing: true, unasked: true, run: () => now.current.goTo(there) })
      }
    })
  }, [id])
}
