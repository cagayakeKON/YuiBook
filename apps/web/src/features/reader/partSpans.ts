/** 标点跟着前面的一段，不放在一段的开头 */
const LEADING = /^[\s、。，．,.;:!?；：！？…—」』）)”’]+/

/** 几段连起来正好是原句。每段在原句里从哪里到哪里；开头的标点算给前一段，整段都是标点的不动 */
export function partSpans(texts: readonly string[]): [number, number][] {
  const spans: [number, number][] = []
  let end = 0
  for (const text of texts) {
    const start = end
    end += text.length
    const mark = LEADING.exec(text)?.[0].length ?? 0
    const before = spans.at(-1)
    if (!before || !mark || mark === text.length) spans.push([start, end])
    else {
      before[1] = start + mark
      spans.push([start + mark, end])
    }
  }
  return spans
}
