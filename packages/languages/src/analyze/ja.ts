import { countReading } from './counters.ts'
import { enlarge, hasKanji, isKana, isKatakana, restore, SMALL, sameReading, toHiragana, toKatakana } from './kana.ts'
import type { Analyzed, Analyzer, Dictionary, Entry, Line, Range, Ruby } from './types.ts'

/** 新字体的词典不认识这些写法。只在查词典时换掉，正文不变 */
const VARIANTS = new Map('搔掻 噓嘘 頰頬 嚙噛 摑掴 剝剥 吞呑 繫繋 濤涛 瘦痩 塡填 顚顛 鷗鴎 麴麹 蟬蝉 醬醤 屢屡 軀躯 俠侠 囊嚢 啞唖 驒騨 簞箪 瀆涜 潑溌 蠟蝋 萊莱 禱祷 攢攅 屛屏 幷并 焰焔 餠餅 𠮟叱 髙高 﨑崎 德徳 瀨瀬 曾曽 賴頼'.split(' ').map((p) => [...p] as [string, string]))

/** 词典的一块，带着在原文里的位置 */
interface Token {
  at: Range
  surface: string
  pos: string[]
  /** 活用型、活用形 */
  type: string
  form: string
  base: string
  reading: string | undefined
}

export function japanese(plain: Dictionary): Analyzer {
  let dictionary = plain
  /** 这本书的注音里没有小假名 */
  let flat = false
  /** 书里的词 → 词典原来的读音 */
  const known = new Map<string, string | undefined>()

  const cut = (text: string, by: Dictionary): Token[] => {
    let normal = ''
    const origin: number[] = []
    let i = 0
    for (const c of text) {
      const v = VARIANTS.get(c) ?? c
      for (let n = 0; n < v.length; n++) origin.push(i)
      normal += v
      i += c.length
    }
    origin.push(text.length)
    let from = 0
    let before: string | undefined
    return by.cut(normal).map((m) => {
      const start = normal.indexOf(m.surface, from)
      from = start + m.surface.length
      const at: Range = [origin[start] ?? 0, origin[from] ?? text.length]
      const surface = text.slice(...at)
      const d = m.details
      const base = !d[6] || d[6] === '*' ? surface : surface === m.surface ? d[6] : [...d[6]].map((c, n) => (c === [...m.surface][n] ? ([...surface][n] ?? c) : c)).join('')
      // 自己加进去的词，读音原样留着：既視感(デジャヴ)
      const own = d[1] === '*' && /^(?:人名|名詞)$/.test(d[0] ?? '')
      let said = d[7] && d[7] !== '*' ? (own ? d[7] : toHiragana(d[7])) : isKana(surface) ? toHiragana(surface) : undefined
      if (surface === '々') said = before
      // 词典把 云う 读成 ゆう
      if (surface.startsWith('云') && said?.startsWith('ゆ')) said = `い${said.slice(1)}`
      before = said
      return { at, surface, pos: d.slice(0, 4), type: d[4] ?? '*', form: d[5] ?? '*', base, reading: said }
    })
  }

  return {
    learn(lines) {
      const rubies = lines.flatMap((l) => l.ruby)
      flat = rubies.length > 0 && !rubies.some((r) => SMALL.test(r.value))
      const entries = collect(lines, (text) => cut(text, plain), flat)
      known.clear()
      for (const e of entries) known.set(e.surface, readingOf(cut(e.surface, plain)))
      try {
        dictionary = entries.length ? plain.extend(entries) : plain
      } catch {
        // 个别写法不能加入词典时仍可导入，原句的注音由 words 直接读。
        dictionary = plain
        known.clear()
      }
    },
    words(line) {
      const tokens = fuse(cut(line.text, dictionary), line)
      return group(tokens).flatMap((g) => describe(g, line, { flat, known }))
    },
  }
}

const readingOf = (tokens: Token[]): string | undefined => (tokens.every((t) => t.reading) ? tokens.map((t) => t.reading).join('') : undefined)

/** 一条注音跨过几块时，把这几块当成一个词：風精悪戯(オイレン・シルフイード) */
function fuse(tokens: Token[], line: Line): Token[] {
  const out: Token[] = []
  for (const t of tokens) {
    const last = out.at(-1)
    if (last && line.ruby.some((r) => r.at[0] < last.at[1] && r.at[1] > t.at[0])) {
      const noun = /^(?:名詞|接頭詞|記号)$/.test(last.pos[0] ?? '') && /^(?:名詞|記号)$/.test(t.pos[0] ?? '')
      const at: Range = [last.at[0], t.at[1]]
      const surface = line.text.slice(...at)
      out[out.length - 1] = { at, surface, pos: noun ? ['名詞', '一般', '*', '*'] : t.pos, type: t.type, form: t.form, base: noun ? surface : last.surface + t.base, reading: last.reading && t.reading ? last.reading + t.reading : undefined }
    } else out.push(t)
  }
  return out
}

/** 从书里的注音收集人名和特别的读法。词典已经读对的不收 */
function collect(lines: Line[], cut: (text: string) => Token[], flat: boolean): Entry[] {
  const runs = new Map<string, { readings: Map<string, number>; count: number }>()
  for (const line of lines) {
    let tokens: Token[] | null = null
    for (let i = 0; i < line.ruby.length; ) {
      let j = i
      while (j + 1 < line.ruby.length && line.ruby[j + 1]?.at[0] === line.ruby[j]?.at[1]) j++
      const list = line.ruby.slice(i, j + 1)
      i = j + 1
      const [from, to] = [list[0]?.at[0] ?? 0, list.at(-1)?.at[1] ?? 0]
      const surface = line.text.slice(from, to)
      if ([...surface].length < 2 || !list.every((r) => isKana(r.value))) continue
      tokens ??= cut(line.text)
      // 見(み)据(す)える：后面还连着送假名，不是独立的词
      const whole = tokens.some((t) => t.at[0] === from) && tokens.some((t) => t.at[1] === to) && !tokens.some((t) => t.at[0] < to && t.at[1] >= to && /^(?:動詞|形容詞)$/.test(t.pos[0] ?? ''))
      if (!whole) continue
      const reading = list.map((r) => (flat ? restore(r.value, undefined, line.text.slice(...r.at)) : r.value)).join('')
      const run = runs.get(surface) ?? { readings: new Map(), count: 0 }
      run.readings.set(reading, (run.readings.get(reading) ?? 0) + 1)
      run.count++
      runs.set(surface, run)
    }
  }
  const all = lines.map((l) => l.text).join('\n')
  const taken = new Map<string, string>()
  const splits = (surface: string, reading: string): boolean => {
    if (!surface) return !reading
    for (const [s, r] of taken) if (surface.startsWith(s) && reading.startsWith(r) && splits(surface.slice(s.length), reading.slice(r.length))) return true
    return false
  }
  const entries: Entry[] = []
  for (const [surface, run] of [...runs].sort((a, b) => a[0].length - b[0].length)) {
    const [reading, ...others] = [...run.readings.keys()]
    if (!reading || others.length) continue
    const tokens = cut(surface)
    const said = readingOf(tokens)
    if (said && sameReading(said, reading) && (tokens.length === 1 || tokens.every((t) => [...t.surface].length > 1))) continue
    // 词典有这个词、读法不同：注过两次以上，而且占到三成，才算这本书的读法（国立 只有一处读 くにたち）
    const one = tokens.length === 1 && said
    if (one && !sameReading(said, reading) && (run.count < 2 || run.count / (all.split(surface).length - 1) < 0.3)) continue
    // 雪ノ下雪乃 是已经收下的两个词接起来的
    if (splits(surface, reading)) continue
    taken.set(surface, reading)
    const person = tokens.every((t) => t.pos[2] === '人名') || ['さん', 'くん', '君', 'ちゃん', '様', 'さま', '先生', '先輩'].some((suffix) => all.includes(surface + suffix)) || entries.some((e) => e.kind === '人名' && surface.startsWith(e.surface))
    entries.push({ surface, kind: person ? '人名' : '名詞', reading })
  }
  return entries
}

const isVerbal = (t: Token | undefined) => /^(?:動詞|形容詞)$/.test(t?.pos[0] ?? '')
const isNoun = (t: Token) => t.pos[0] === '名詞' && !/^(?:代名詞|非自立|副詞可能|接尾|数)$/.test(t.pos[1] ?? '')
const endsKanji = (s: string) => hasKanji([...s].at(-1) ?? '')

/** 词典切得很碎，合成“一个能点的词”：動詞接上后面的变化，名词接上后缀 */
function group(tokens: Token[]): Token[][] {
  const out: Token[][] = []
  for (const t of tokens) {
    const g = out.at(-1)
    if (g && g.at(-1)?.at[1] === t.at[0] && follows(g, t)) g.push(t)
    else out.push([t])
  }
  return out
}
/** 見｜てる、読ん｜どく、食べ｜ちゃう：说话时把 ている、ておく、てしまう 缩短了，是前面那个动词的变化 */
const shortened = (t: Token) => t.pos[0] === '動詞' && t.pos[1] === '非自立' && /^(?:[てで]る|[とど][くる]|ちゃう|じゃう|ちまう|じまう)$/.test(t.base)
/** 覗き｜込む、読み｜始める：两个动词接在一起 */
const compound = (last: Token, t: Token) => t.pos[0] === '動詞' && t.pos[1] !== '接尾' && !shortened(t) && last.pos[0] === '動詞' && last.form === '連用形' && last.surface !== 'し' && hasKanji(last.surface)
function follows(g: Token[], t: Token): boolean {
  const head = (g[0]?.pos[0] === '接頭詞' ? g[1] : g[0]) as Token | undefined
  const last = g.at(-1) as Token
  if (g[0]?.pos[0] === '接頭詞' && g.length === 1) return t.pos[0] === '名詞' || isVerbal(t)
  if (!head) return false
  const [pos, kind] = t.pos
  if (isVerbal(head)) {
    if (pos === '助動詞') return !/^(?:でしょ|だろ|なら|らし|べ|です|だ)/.test(t.surface) || (t.type === '特殊・タ' && last.form !== '基本形') || (t.surface.startsWith('です') && last.pos[0] === '助動詞')
    if (pos === '動詞' && kind === '接尾') return true
    if (shortened(t)) return last.pos[0] === '動詞'
    if (compound(last, t) && last === head) return true
    if (pos === '動詞' && kind === '非自立') return /[てで]$/.test(last.surface) && last.pos[0] === '助詞' && !/^(?:下さ|くださ|見せ|みせ)/.test(t.surface)
    if (pos === '形容詞' && kind === '非自立') return true
    if (pos === '助詞' && kind === '接続助詞') return /^(?:て|で|ちゃ|じゃ|ば|ながら)$/.test(t.surface)
    if (pos === '名詞' && kind === '接尾') return t.pos[2] === '助動詞語幹'
    return false
  }
  if (head.pos[0] === '助動詞') return pos === '助動詞' && /^(?:助動詞)$/.test(last.pos[0] ?? '') && last.form !== '基本形'
  if (head.pos[0] === '名詞' && head.pos[1] === '数') return pos === '名詞' && (kind === '数' || kind === '接尾')
  if (head.pos[0] === '名詞' && head.pos[1] === '形容動詞語幹' && last === head) return (pos === '助動詞' && t.surface === 'な') || (pos === '助詞' && t.surface === 'に') || (pos === '名詞' && kind === '接尾')
  if (head.pos[0] === '名詞' || head.pos[0] === '人名') {
    // 比企谷｜くん：人名和称呼分开
    if (pos === '名詞' && kind === '接尾') return t.pos[2] !== '助動詞語幹' && t.pos[2] !== '人名'
    // 腕組、枕元：汉字接汉字，太长的不接
    return isNoun(head) && isNoun(last) && isNoun(t) && head.pos[1] !== '固有名詞' && t.pos[1] !== '固有名詞' && endsKanji(last.surface) && hasKanji([...t.surface][0] ?? '') && t.at[1] - head.at[0] <= 5
  }
  if (head.pos[0] === '副詞') return pos === '助詞' && last === head && /^[とに]$/.test(t.surface)
  return pos === '助詞' && /終助詞/.test(kind ?? '') && last.pos[0] === '助詞' && /終助詞/.test(last.pos[1] ?? '')
}

interface Context {
  flat: boolean
  known: ReadonlyMap<string, string | undefined>
}
function describe(g: Token[], line: Line, context: Context): Analyzed[] {
  const head = (g[0]?.pos[0] === '接頭詞' && g[1] ? g[1] : g[0]) as Token
  const at: Range = [g[0]?.at[0] ?? 0, g.at(-1)?.at[1] ?? 0]
  const text = line.text.slice(...at)
  if (!/[\p{L}\p{N}]/u.test(text)) return []
  const tag = tagOf(head, g)
  // 動詞、形容詞和形容動詞的原形只取前面的部分，名词取整个
  const inflected = isVerbal(head) || tag.type === 'na'
  // ご承知 的原形是 承知
  const polite = g[0]?.pos[0] === '接頭詞' && /^[おご御]$/.test(g[0].surface) ? 1 : 0
  const until = inflected ? stemEnd(g) : g.length
  const parts = count(
    g,
    g.map((t) => sound(t, line, context)),
  )
  const join = (list: { reading: string | undefined }[]) => (list.every((p) => p.reading !== undefined) ? list.map((p) => p.reading).join('') : undefined)
  const reading = (hasKanji(text) || parts.some((p) => p.book) ? join(parts) : '') || undefined
  const plain = join(parts.map((p) => ({ reading: p.dictionary }))) || undefined
  const bare = g.slice(polite, until)
  const tail = bare.at(-1) as Token
  const lemma = inflected
    ? bare
        .slice(0, -1)
        .map((t) => t.surface)
        .join('') + tail.base
    : bare.map((t) => t.surface).join('')
  const lemmaReading = hasKanji(lemma) ? (inflected ? plainForm(bare, parts.slice(polite, until)) : polite ? join(parts.slice(1)) : reading) : undefined
  return [
    {
      at,
      lemma,
      ...(reading && reading !== text ? { reading } : {}),
      ...(lemmaReading && lemmaReading !== lemma ? { lemmaReading } : {}),
      ...(plain && reading !== undefined && !sameSound(plain, reading) ? { dictionaryReading: plain } : plain && !reading && hasKanji(text) ? { dictionaryReading: plain } : {}),
      ...tag,
    },
  ]
}
/** 一人 ひとり、三本 さんぼん、七時四十五分 しちじよんじゅうごふん */
function count(g: Token[], parts: ReturnType<typeof sound>[]): ReturnType<typeof sound>[] {
  const out = [...parts]
  let digits = ''
  g.forEach((t, i) => {
    if (t.pos[1] === '数') {
      digits += t.surface
      return
    }
    const reading = digits && t.pos[1] === '接尾' && t.reading && !parts[i]?.book && !parts[i - 1]?.book ? countReading(digits, t.surface, t.reading) : null
    digits = ''
    if (!reading) return
    // 最后一位数字和量词合在一起读
    out[i - 1] = { reading, dictionary: reading, book: false }
    out[i] = { reading: '', dictionary: '', book: false }
  })
  return out
}
const sameSound = (a: string, b: string) => toHiragana(a) === toHiragana(b)

/** 覗き込む 的原形要取到第二个动词，走っていた 只取第一个 */
function stemEnd(g: Token[]): number {
  let n = g[0]?.pos[0] === '接頭詞' ? 2 : 1
  while (g[n] && compound(g[n - 1] as Token, g[n] as Token)) n++
  return n
}
/** 走っ(はしっ) + 走る → はしる */
function plainForm(tokens: Token[], parts: { reading: string | undefined }[]): string | undefined {
  const last = tokens.at(-1) as Token
  const said = parts.at(-1)?.reading
  const before = parts.slice(0, -1).map((p) => p.reading)
  if (!said || before.some((p) => !p)) return undefined
  let same = 0
  while (same < last.surface.length && last.surface[same] === last.base[same]) same++
  const ending = toHiragana(last.surface.slice(same))
  const stem = toHiragana(said)
  if (last.base === '来る') return `${before.join('')}くる`
  if (!stem.endsWith(ending)) return undefined
  return before.join('') + stem.slice(0, stem.length - ending.length) + last.base.slice(same)
}

/** 一块的读音：书里注了就用书里的，词典的另外留着 */
function sound(t: Token, line: Line, { flat, known }: Context): { reading: string | undefined; dictionary: string | undefined; book: boolean } {
  const dictionary = known.has(t.surface) ? known.get(t.surface) : t.reading
  const inside = line.ruby.filter((r) => r.at[0] >= t.at[0] && r.at[1] <= t.at[1])
  // 注音里有汉字或字母的是意思，不是读音：ＡＶ(視聴覚)
  if (!inside.length || !inside.every((r) => isKana(r.value))) return { reading: t.reading, dictionary, book: false }
  const parts = spell(t, line, inside)
  const raw = parts.map((p) => p.kana ?? '').join('')
  /** 书里用片假名注的，还写成片假名：罠(トラップ) */
  const like = (reading: string) => (inside.every((r) => isKatakana(r.value)) ? toKatakana(reading) : reading)
  if (parts.every((p) => p.kana !== undefined)) {
    if (!flat) return { reading: dictionary && sameSound(raw, dictionary) ? like(dictionary) : raw, dictionary, book: true }
    if (dictionary && sameReading(raw, dictionary)) return { reading: like(dictionary), dictionary, book: true }
    if (t.reading && sameReading(raw, t.reading)) return { reading: like(t.reading), dictionary, book: true }
    return { reading: parts.map((p) => (p.base ? restore(p.kana ?? '', undefined, p.base) : p.kana)).join(''), dictionary, book: true }
  }
  // 只注了一部分：和词典的完整读音接得上才用，不把一个字的读音当成整个词的
  const pattern = new RegExp(`^${parts.map((p) => (p.kana === undefined ? '.+' : enlarge(toHiragana(p.kana)))).join('')}$`)
  const fits = t.reading !== undefined && pattern.test(enlarge(toHiragana(t.reading)))
  return { reading: fits ? t.reading : undefined, dictionary, book: true }
}
/** 逐段写出读音：注了音的用注音，假名是它自己，没注音的汉字不知道 */
function spell(t: Token, line: Line, ruby: Ruby[]): { kana: string | undefined; base?: string }[] {
  const out: { kana: string | undefined; base?: string }[] = []
  for (let i = t.at[0]; i < t.at[1]; ) {
    const r = ruby.find((x) => x.at[0] === i)
    if (r) {
      out.push({ kana: r.value, base: line.text.slice(...r.at) })
      i = Math.max(r.at[1], i + 1)
      continue
    }
    const c = String.fromCodePoint(line.text.codePointAt(i) ?? 0)
    out.push({ kana: isKana(c) ? toHiragana(c) : undefined })
    i += c.length
  }
  return out
}

function tagOf(head: Token, g: Token[]): Pick<Analyzed, 'pos' | 'type' | 'form'> {
  const [pos, kind, sub] = head.pos
  if (pos === '人名') return { pos: 'PROPN', type: 'person' }
  if (pos === '名詞') {
    if (kind === '固有名詞') return sub === '人名' ? { pos: 'PROPN', type: 'person' } : sub === '地域' ? { pos: 'PROPN', type: 'place' } : { pos: 'PROPN' }
    if (kind === '代名詞') return { pos: 'PRON' }
    if (kind === '数') return { pos: g.at(-1)?.pos[1] === '接尾' ? 'NOUN' : 'NUM' }
    if (kind === '形容動詞語幹') return { pos: 'ADJ', type: 'na', ...(g.at(-1)?.surface === 'に' ? { form: ['adverbial'] } : {}) }
    if (kind === '非自立' && sub === '助動詞語幹') return { pos: 'AUX' }
    if (kind === '接尾' && sub === '助動詞語幹') return { pos: 'AUX' }
    return { pos: 'NOUN' }
  }
  if (pos === '動詞' || pos === '形容詞') {
    const form = formsOf(g)
    return { pos: pos === '動詞' ? 'VERB' : 'ADJ', ...(form.length ? { form } : {}) }
  }
  if (pos === '副詞') return { pos: 'ADV' }
  if (pos === '連体詞') return { pos: 'ADJ', type: 'adnominal' }
  if (pos === '接続詞') return { pos: 'CCONJ' }
  if (pos === '感動詞' || pos === 'フィラー') return { pos: 'INTJ' }
  if (pos === '助動詞') return { pos: 'AUX' }
  if (pos === '助詞') return /終助詞/.test(kind ?? '') ? { pos: 'PART', type: 'final' } : { pos: 'ADP' }
  return { pos: 'X' }
}

/** 后面接了哪些变化，按出现的顺序 */
function formsOf(g: Token[]): string[] {
  const out: string[] = []
  const last = g.at(-1) as Token
  for (const t of g.slice(1)) {
    const [pos, kind] = t.pos
    if (pos === '助動詞') {
      if (t.type === '特殊・タ') out.push(t.form === '仮定形' ? 'tara' : 'past')
      else if (/^(?:ない|ぬ|ん|まい)$/.test(t.base)) out.push('negative')
      else if (/^(?:ます|です)$/.test(t.base)) out.push('polite')
      else if (t.base === 'たい') out.push('desire')
      else if (/^(?:う|よう)$/.test(t.base)) out.push('volitional')
    } else if (pos === '動詞' && kind === '接尾') {
      if (/^(?:れる|られる)$/.test(t.base)) out.push('passive')
      else if (/^(?:せる|させる)$/.test(t.base)) out.push('causative')
    } else if (pos === '動詞' && /^(?:いる|おる|てる|でる|とる)$/.test(t.base)) {
      if (out.at(-1) === 'te') out.pop()
      out.push('progressive')
    } else if (pos === '助詞') {
      if (/^[てで]$/.test(t.surface)) out.push('te')
      else if (t.surface === 'ば') out.push('conditional')
      else if (t.surface === 'ながら') out.push('nagara')
    } else if (pos === '形容詞' && t.base === 'ない') out.push('negative')
    else if (pos === '名詞' && /^そう/.test(t.surface)) out.push('seeming')
  }
  if (!out.length && last === g[0]) {
    if (last.pos[0] === '形容詞' && last.form === '連用テ接続') out.push('adverbial')
    else if (last.pos[0] === '動詞' && /^命令/.test(last.form)) out.push('imperative')
    else if (last.pos[0] === '動詞' && last.form === '連用形') out.push('stem')
  }
  return [...new Set(out)]
}
