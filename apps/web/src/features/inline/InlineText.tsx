import { useEffect, useState } from 'react'
import type { Place, Sentence } from '../../data/index.ts'
import { contentStore } from '../../data/index.ts'
import { fallback } from '../../errors.ts'
import { Marked, type MarkedText } from '../../ui/index.ts'
import { InlineLetter } from './Letter.tsx'

// 书外摘录没有阅读器的章节缓存，随片段释放图片。
function InlineImage({ bookId, file, passive }: { bookId: string; file: string; passive: boolean }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    let owned: string | null = null
    void fallback(() => contentStore.imageUrl(bookId, file), null, { area: 'reader', level: 'warning', code: 'reader.image' }).then((value) => {
      if (!value) return
      if (!live) {
        URL.revokeObjectURL(value)
        return
      }
      owned = value
      setUrl(value)
    })
    return () => {
      live = false
      if (owned) URL.revokeObjectURL(owned)
    }
  }, [bookId, file])
  return <InlineLetter url={url} file={file} passive={passive} />
}

type Props = {
  place?: Place | null | undefined
  source?: { bookId: string; sentence: Sentence }
  text?: string
  parts?: MarkedText[]
  from?: number
  translated?: boolean
  zoom?: boolean
}

/** 原句用 UTF-16 偏移，译文用图片序号。外层已有点击行为时只显示图片。 */
export function InlineText({ place, source, text, parts, from, translated, zoom }: Props) {
  const token = translated ? '▧' : '\ufffc'
  if (!(parts ? parts.some((p) => p.text.includes(token)) : text?.includes(token))) return parts ? <Marked parts={parts} /> : text
  const s = source?.sentence ?? place?.book.sentences[place.index]
  const bookId = source?.bookId ?? place?.book.id
  const images = s?.marks.filter((m) => m.type === 'image').sort((a, b) => a.at[0] - b.at[0]) ?? []
  const whole = parts?.map((p) => p.text).join('') ?? text ?? ''
  // 搜索或收藏摘要可能将开头截成省略号。无法唯一定位时不猜图片。
  const visible = whole.replace(/^…/, '').trimEnd()
  const start = s?.text.indexOf(visible) ?? -1
  const base = from ?? (s?.text === whole ? 0 : start >= 0 && s?.text.lastIndexOf(visible) === start ? start - (whole.startsWith('…') ? 1 : 0) : null)
  function render(value: string, offset: number) {
    if (!value.includes(token)) return value
    let at = offset
    return value.split(translated ? /(▧(?:\[\d+\])?)/ : /(\ufffc)/).map((part, i) => {
      const pos = at
      at += part.length
      if (i % 2 === 0) return part
      const file = translated ? images[part === '▧' ? 0 : Number(part.slice(2, -1)) - 1]?.value : base === null ? undefined : images.find((m) => m.at[0] === base + pos)?.value
      return bookId && file ? <InlineImage key={JSON.stringify([bookId, file, pos])} bookId={bookId} file={file} passive={!zoom} /> : '▧'
    })
  }
  if (!parts) return render(whole, 0)
  let offset = 0
  const offsets = parts.map((p) => {
    const at = offset
    offset += p.text.length
    return at
  })
  return <Marked parts={parts} render={(p, i) => render(p.text, offsets[i] ?? 0)} />
}
