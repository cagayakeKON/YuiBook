/** 收到的一次请求里，用得到的那几样 */
export interface Asked {
  model: string
  messages: { role: string; content: string | { type: string; text?: string; image_url?: { url: string } }[] }[]
  response_format?: { json_schema: { name: string } }
  reasoning?: { effort: string }
  service_tier?: string
}
export const wordsOf = (asked: Asked): string => asked.messages.flatMap((m) => (m.role === 'user' ? (typeof m.content === 'string' ? [m.content] : m.content.flatMap((c) => c.text ?? [])) : [])).join('\n')
/** 问的是哪几句 */
export const sentencesIn = (asked: Asked): string[] => [...explained(wordsOf(asked)).matchAll(/^\[\d+\] (.*)\n/gm)].map((m) => m[1] ?? '')
const explained = (text: string) => text.split('\n\nAfter:')[0]?.split('Explain:\n')[1] ?? ''

/** 假的文本模型：照请求里的编号写一份格式对的回答 */
export function write(asked: Asked): string {
  const text = wordsOf(asked)
  const kind = asked.response_format?.json_schema.name
  if (kind === 'names') return JSON.stringify({ names: [...text.matchAll(/^\[(\d+)\] (\S+)/gm)].map(([, n, name]) => ({ n: Number(n), translation: `译名${name}` })) })
  if (kind === 'explanations') {
    const sentences = [...explained(text).matchAll(/^\[(\d+)\] (.*)\n(.*)$/gm)].map(([, n, line = '', list = '']) => ({
      id: Number(n),
      translation: `「${line.slice(0, 6)}」的译文。`,
      words: [...list.matchAll(/(\d+)\*([^\s(]+)/g)].map(([, i, word = '']) => ({ n: Number(i), m: `${word}的意思` })),
      phrases: [],
      structure: '先说在哪里，再说做什么。',
      grammar: [{ title: '〜た', m: '说的是过去的事' }],
    }))
    return JSON.stringify({ sentences })
  }
  if (kind === 'entry') {
    const name = text.match(/^\w+: (\S+)/m)?.[1] ?? ''
    return JSON.stringify({ reading: '', meaning: `${name}的一般意思`, parts: [], senses: [{ m: `${name}的第一种意思`, e: `これは${name}の例です。`, t: '这是例句的译文。' }], note: `${name}的用法说明。`, related: [{ t: '似た言葉', r: 'にたことば', m: '相近的词' }] })
  }
  if (kind === 'answer') {
    const name = text.match(/^Text: (.*)$/m)?.[1] ?? ''
    const long = /[。.!?]$/.test(name) || name.length > 8
    const parts = long ? [{ t: name.slice(0, 2), r: '', l: name.slice(0, 2), p: 'NOUN', m: '开头的词' }] : []
    return JSON.stringify({
      kind: long ? 'sentence' : 'word',
      text: name,
      pos: long ? 'X' : 'NOUN',
      reading: long ? '' : 'よみ',
      meaning: long ? '整句的译文。' : `${name}的意思`,
      parts,
      note: '说明一下。',
      senses: long ? [] : [{ m: '意思一', e: `${name}を見た。`, t: '看见了。' }],
      grammar: long ? [{ title: '〜た', m: '过去', detail: '说的是过去的事。' }] : [],
      related: [],
    })
  }
  if (kind === 'picture') return JSON.stringify({ lang: 'ja', text: '本日休業', meaning: '今天休息。', lines: [{ t: '本日休業', m: '今天休息', box: [300, 100, 700, 900] }], parts: [{ t: '本日', r: 'ほんじつ', l: '本日', p: 'NOUN', m: '今天' }], note: '贴在店门口的告示。', grammar: [] })
  return '是的，平时说话也会用。'
}
/** 边写边传的样子：开头几行在等，内容分成几段，最后是花了多少 */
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
