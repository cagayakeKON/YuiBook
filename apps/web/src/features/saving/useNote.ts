import { useEffect, useRef, useState } from 'react'
import { type FavoriteDraft, run, setNote, useData } from '../../data/index.ts'

const PAUSE = 300
/** 边写边存。停一下就存一次，离开时还没存的马上存 */
const writers = new Set<() => void>()
export function flushNotes() {
  for (const write of writers) write()
}
export function useNote(draft: FavoriteDraft): [string, (text: string) => void] {
  const stored = useData((s) => s.records.notes.get(draft.id)?.text ?? '')
  /** 正在写、还没存的 */
  const [typed, setTyped] = useState<string | null>(null)
  const waiting = useRef<{ timer: ReturnType<typeof setTimeout>; save(): void } | null>(null)
  useEffect(() => {
    const flush = () => {
      if (!waiting.current) return
      clearTimeout(waiting.current.timer)
      waiting.current.save()
    }
    writers.add(flush)
    return () => {
      writers.delete(flush)
      flush()
    }
  }, [])
  return [
    typed ?? stored,
    (next) => {
      setTyped(next)
      if (waiting.current) clearTimeout(waiting.current.timer)
      const save = () => {
        waiting.current = null
        run(setNote({ favorite: draft, text: next }))
        setTyped(null)
      }
      waiting.current = { save, timer: setTimeout(save, PAUSE) }
    },
  ]
}
