/** 还没有写完的那些：最外面的对象、最后一个数组、写到一半的字 */
export interface Partly {
  value: unknown
  /** 这个对象或数组写完了没有 */
  done(part: unknown): boolean
}

/**
 * 读一段还没有传完的 JSON：传到哪里读到哪里，写到一半的字也给。
 * 后面接着什么不重要，看不懂的地方就停在那里。
 */
export function readPartly(text: string): Partly {
  const closed = new WeakSet<object>()
  let at = 0
  /** 到头了，或者看不懂了。以后的都不要 */
  let over = false
  const space = () => {
    while (/\s/.test(text[at] ?? '')) at++
  }
  const word = (): string => {
    // 停在引号的后面
    at++
    let out = ''
    while (at < text.length) {
      const c = text[at++]
      if (c === '"') return out
      if (c !== '\\') {
        out += c
        continue
      }
      const next = text[at++]
      if (next === undefined) break
      if (next === 'u') {
        const code = text.slice(at, at + 4)
        if (!/^[\da-f]{4}$/i.test(code)) break
        at += 4
        out += String.fromCharCode(Number.parseInt(code, 16))
      } else out += { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }[next] ?? next
    }
    over = true
    return out
  }
  const plain = (): unknown => {
    const found = /^(?:-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(at, at + 40))
    // 后面什么都没有的数字，可能只写了一半
    if (!found || at + found[0].length >= text.length) {
      over = true
      return undefined
    }
    at += found[0].length
    return JSON.parse(found[0])
  }
  const list = (): unknown[] => {
    const out: unknown[] = []
    at++
    while (!over) {
      space()
      const c = text[at]
      if (c === ']') {
        at++
        closed.add(out)
        return out
      }
      if (c === ',') {
        at++
        continue
      }
      const v = value()
      if (v !== undefined) out.push(v)
    }
    return out
  }
  const object = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    at++
    while (!over) {
      space()
      const c = text[at]
      if (c === '}') {
        at++
        closed.add(out)
        return out
      }
      if (c === ',') {
        at++
        continue
      }
      if (c !== '"') break
      const key = word()
      space()
      if (over || text[at] !== ':') break
      at++
      const v = value()
      if (v !== undefined) out[key] = v
    }
    over = true
    return out
  }
  const value = (): unknown => {
    space()
    const c = text[at]
    if (c === '{') return object()
    if (c === '[') return list()
    if (c === '"') return word()
    if (c !== undefined) return plain()
    over = true
    return undefined
  }
  // 有的模型会在前面加上 ```json
  at = Math.max(0, text.search(/[{[]/))
  const whole = value()
  return { value: whole, done: (part) => typeof part === 'object' && part !== null && closed.has(part) }
}
