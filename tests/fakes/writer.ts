/** 收到的一次请求里，用得到的那几样 */
export interface Asked {
  model: string
  stream?: boolean
  messages: { role: string; content: string | { type: string; text?: string; image_url?: { url: string } }[] }[]
  response_format?: { json_schema: { name: string } }
  reasoning?: { effort: string }
  service_tier?: string
}
export const wordsOf = (asked: Asked): string => asked.messages.flatMap((m) => (m.role === 'user' ? (typeof m.content === 'string' ? [m.content] : m.content.flatMap((c) => c.text ?? [])) : [])).join('\n')
/** 问的是哪几句 */
export const sentencesIn = (asked: Asked): string[] => [...explained(wordsOf(asked)).matchAll(/^\[\d+\] (.*)\n/gm)].map((m) => m[1] ?? '')
const explained = (text: string) => text.split('\n\nAfter:')[0]?.split('Explain:\n')[1] ?? ''

/** 假装这几个词分词认错了：放进书里就能试 */
export const WRONG: Record<string, { why: string; l: string; r: string; p: string }> = {
  はらいたい: { why: 'spoken', l: 'だいたい', r: 'だいたい', p: 'ADV' },
  ゅか: { why: 'none', l: '', r: '', p: 'X' },
}

/** 假装这几个词从中间切错了：cut 是分词的切法，words 是对的切法 */
const MISCUT = {
  cut: ['くちき', 'か', 'ない'],
  words: [
    { t: 'くち', r: 'くち', l: '口', k: 'くち', p: 'NOUN', spoken: false },
    { t: 'きかない', r: 'きかない', l: '利く', k: 'きく', p: 'VERB', spoken: false },
  ],
}
function recutsIn(list: string, gloss: (name: string) => string) {
  const all = [...list.matchAll(/(\d+)[*:]([^\s(=]+)/g)].map(([, n, word]) => ({ n: Number(n), word }))
  const i = all.findIndex((_, at) => MISCUT.cut.every((word, k) => all[at + k]?.word === word))
  const [first, last] = [all[i], all[i + MISCUT.cut.length - 1]]
  return first && last ? [{ from: first.n, to: last.n, words: MISCUT.words.map((w) => ({ ...w, m: gloss(w.l) })) }] : []
}

/** 句子里有「腹を立てる」时，当作一个词组 */
const phrasesIn = (list: string): { from: number; to: number }[] => {
  const n = (word: string) => Number(list.match(new RegExp(`(\\d+)\\*${word}`))?.[1] ?? Number.NaN)
  return n('腹') < n('立てる') ? [{ from: n('腹'), to: n('立てる') }] : []
}

/** 假的文本模型：照请求里的编号写一份格式对的回答 */
export function write(asked: Asked, omitGloss = ''): string {
  const text = wordsOf(asked)
  const kind = asked.response_format?.json_schema.name
  const system = asked.messages.flatMap((m) => (m.role === 'system' ? (typeof m.content === 'string' ? [m.content] : m.content.flatMap((c) => c.text ?? [])) : [])).join('\n')
  if (system.includes('self-contained literary quotation')) return '1'
  const target = system.match(/(?:native language is |list of names for a )(Simplified Chinese|English|Japanese)/)?.[1]
  const say = (zh: string, en: string, ja: string) => (target === 'English' ? en : target === 'Japanese' ? ja : zh)
  const gloss = (name: string) => say(`${name}的意思`, `Meaning of ${name}`, `${name}の意味`)
  if (kind === 'names') return JSON.stringify({ names: [...text.matchAll(/^\[(\d+)\] (\S+)/gm)].map(([, n, name]) => ({ n: Number(n), translation: say(`译名${name}`, `Name ${name}`, `名前「${name}」`) })) })
  if (kind === 'explanations') {
    const sentences = [...explained(text).matchAll(/^\[(\d+)\] (.*)\n(.*)$/gm)].map(([, n, line = '', list = '']) => ({
      id: Number(n),
      translation: line.includes('[[IMG_') ? say(`「${line}」的译文。`, `Translation of “${line}”.`, `「${line}」の説明です。`) : say(`「${line.slice(0, 6)}」的译文。`, `Translation of “${line.slice(0, 6)}”.`, `「${line.slice(0, 6)}」の説明です。`),
      words: [...list.matchAll(/(\d+)\*([^\s(=]+)/g)].filter(([, , word]) => word !== omitGloss).map(([, i, word = '']) => ({ n: Number(i), m: gloss(word) })),
      fixes: [...list.matchAll(/(\d+)\*([^\s(=]+)/g)].flatMap(([, i, word = '']) => (WRONG[word] ? [{ n: Number(i), ...WRONG[word] }] : [])),
      // 要求里提了才写，没有打开“AI 自动修正分词”的不写
      ...(system.includes('- recuts:') && { recuts: recutsIn(list, gloss) }),
      phrases: phrasesIn(list).map((p) => ({ ...p, m: say('生气', 'to get angry', '怒る') })),
      // 模拟漏掉句号和一条指向自身的关系，其他标注仍应显示并缓存。
      ...(!text.includes('Only the words marked') && {
        syntax:
          line === '平塚先生が雪を見た。'
            ? [
                { text: '平塚先生が', role: say('主语', 'Subject', '主語'), target: 1 },
                { text: '雪を', role: say('宾语', 'Object', '目的語'), target: 3 },
                { text: '見た', role: say('谓语', 'Predicate', '述語'), target: 0 },
              ]
            : [{ text: line, role: say('陈述', 'Statement', '叙述'), target: 0 }],
      }),
      structure: say('先说在哪里，再说做什么。', 'The place comes before the action.', '場所の後に動作を述べます。'),
      grammar: [{ title: '〜た', m: say('说的是过去的事', 'Past tense', '過去の出来事') }],
    }))
    return JSON.stringify({ sentences })
  }
  if (kind === 'entry') {
    const word = text.match(/^\w+: (\S+?),?(?:\s|$)/m)?.[1] ?? ''
    // 全是假名的写在引号里，不然会当成没有翻译
    const name = /^[ぁ-ゖ]+$/.test(word) ? `「${word}」` : word
    return JSON.stringify({
      reading: '',
      meaning: say(`${name}的一般意思`, `Meaning of ${name}`, `${name}の意味`),
      parts: [],
      senses: [{ m: say(`${name}的第一种意思`, 'First meaning', '最初の意味'), u: / VERB$/m.test(text) ? ['transitive'] : [], e: `これは${name}の例です。`, t: say('这是例句的译文。', 'This is an example.', 'これは例です。') }],
      note: say(`${name}的用法说明。`, 'Usage notes.', '使い方の説明です。'),
      related: [{ t: '似た言葉', r: 'にたことば', m: say('相近的词', 'Similar word', '似ている言葉') }],
      ...(system.includes('collocations:') && {
        related: [{ t: '面長', r: 'おもなが', m: '强调脸型较长。', e: '姉は面長だ。', x: '姐姐的脸偏长。' }],
        formation: '瓜実と顔。复合后「かお」发生连浊。',
        collocations: [
          { t: `${name}の人`, m: '长着瓜子脸的人' },
          { t: `${name}の女性`, m: '瓜子脸的女性' },
        ],
      }),
    })
  }
  if (kind === 'answer') {
    const name = text.match(/^Text: (.*)$/m)?.[1] ?? ''
    const forced = system.match(/explicitly chose "(word|phrase|sentence)"/)?.[1]
    const long = forced ? forced === 'sentence' : /[。.!?]$/.test(name) || name.length > 8
    const parts = long ? [{ t: name.slice(0, 2), r: '', l: name.slice(0, 2), p: 'NOUN', m: say('开头的词', 'First word', '最初の言葉') }] : []
    return JSON.stringify({
      kind: forced ?? (long ? 'sentence' : 'word'),
      syntax: long ? [{ text: name, role: say('谓语', 'Predicate', '述語'), target: 0, detail: say('陈述动作', 'The main action', '動作を表す') }] : [],
      text: name,
      pos: long ? 'X' : 'NOUN',
      reading: long ? '' : 'よみ',
      meaning: long ? say('整句的译文。', 'The whole sentence.', '文全体の意味です。') : gloss(name),
      parts,
      note: say('说明一下。', 'A short explanation.', '短い説明です。'),
      senses: long ? [] : [{ m: say('意思一', 'First meaning', '最初の意味'), e: `${name}を見た。`, t: say('看见了。', 'I saw it.', '目に入りました。') }],
      grammar: long ? [{ title: '〜た', m: say('过去', 'Past', '過去'), detail: say('说的是过去的事。', 'It happened in the past.', '過去の出来事です。') }] : [],
      related: [],
    })
  }
  if (kind === 'picture')
    return JSON.stringify({
      lang: 'ja',
      text: '本日休業',
      meaning: say('今天休息。', 'Closed today.', '今日はお休みです。'),
      lines: [
        {
          t: '本日休業',
          m: say('今天休息', 'Closed today', '今日はお休み'),
          syntax: [
            { text: '本日', role: say('时间', 'Time', '時'), target: 2, detail: say('表示时间', 'When', '時を表す') },
            { text: '休業', role: say('谓语', 'Predicate', '述語'), target: 0, detail: '' },
          ],
          note: say('说明营业状态', 'Business hours', '営業状況'),
          parts: [
            { t: '本日', r: 'ほんじつ', l: '本日', p: 'NOUN', m: say('今天', 'Today', '今日') },
            { t: '休業', r: 'きゅうぎょう', l: '休業', p: 'NOUN', m: say('停业', 'Closed', '休み') },
          ],
          grammar: [],
        },
      ],
      parts: [{ t: '本日', r: 'ほんじつ', l: '本日', p: 'NOUN', m: say('今天', 'Today', '今日') }],
      note: say('贴在店门口的告示。', 'A notice at the shop entrance.', '店の入口の貼り紙です。'),
      grammar: [],
    })
  return say('是的，平时说话也会用。', 'Yes, people say this in everyday conversation.', 'はい、普段の会話でも使います。')
}
/** 边写边传的样子：开头几行在等，内容分成几段，最后是花了多少 */
/** 没有要求边写边传的，一次给完整的一份，和真的服务一样 */
export const whole = (text: string, id: string): string => JSON.stringify({ id, choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004 } })
export function streamed(text: string, id: string): string {
  const size = Math.max(1, Math.ceil(text.length / 6))
  const parts = Array.from({ length: Math.ceil(text.length / size) }, (_, i) => text.slice(i * size, (i + 1) * size))
  const lines = [
    ': OPENROUTER PROCESSING',
    ...parts.map((content) => `data: ${JSON.stringify({ id, choices: [{ delta: { content }, finish_reason: null }] })}`),
    `data: ${JSON.stringify({ id, choices: [{ delta: { content: '' }, finish_reason: 'stop' }] })}`,
    `data: ${JSON.stringify({ id, choices: [], usage: { prompt_tokens: 900, completion_tokens: 200, cost: 0.004, prompt_tokens_details: { cached_tokens: 0 }, completion_tokens_details: { reasoning_tokens: 60 } } })}`,
    'data: [DONE]',
  ]
  return `${lines.join('\n\n')}\n\n`
}
