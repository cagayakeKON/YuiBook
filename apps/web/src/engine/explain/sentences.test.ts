import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { explainKey, sumOf } from '../../data/index.ts'
import { diagnostics } from '../../diagnostics.ts'
import { answerTo, type FakeText, fakeText, GLASSES, jobOf, LOCK, lineOf, PHONE, TACT, textOf } from '../../testing/explain.ts'
import type { Line } from './prompt.ts'
import { createExplainer, type Explainer } from './sentences.ts'

let t: FakeText
let e: Explainer
const held: string[] = []
const open = () =>
  createExplainer({
    table: t.table,
    ask: t.ask,
    now: t.now,
    keep: () => t.told.push('keep'),
    shown: () => t.told.push('shown'),
    hold: (row) => held.push(row.translation),
  })
beforeEach(() => {
  t = fakeText()
  held.length = 0
  e = open()
})
const keyOf = (l: Line) => explainKey('b1', 'zh-Hans', l)
const get = (l: Line, from = e) => from.get(keyOf(l), async () => jobOf([l]))
const failure = (l: Line) => e.asking.getState()[keyOf(l)]
const spent = async () => sumOf(await t.ledger.since('0000'))
const line = (n: number) => lineOf(`c001-01${n}`, `雨/NOUN が/ADP ${'x'.repeat(n)}/VERB`)

describe('问过的不再请求', () => {
  test('旧版解析即使没有成分，重开后直接读缓存，既不补查也不改写', async () => {
    const old = await get(PHONE)
    if (!old) throw new Error('没有缓存')
    const saved = { ...old, prompt: 4, syntax: undefined }
    await t.table.put([saved])
    t.asked.length = 0
    expect(await get(PHONE, open())).toEqual(saved)
    expect(t.asked).toHaveLength(0)
    expect(await t.table.get(saved.key)).toEqual(saved)
  })
  test('同文两种切法分别请求，同时重复点同一种只问一次，切回后直接复用', async () => {
    const changed = lineOf(PHONE.id, '電 話 を/ADP かける/VERB 。/PUNCT')
    expect(changed.text).toBe(PHONE.text)
    const [first, second] = await Promise.all([get(PHONE), get(changed), get(changed)])
    expect(t.asked).toHaveLength(2)
    expect(first?.words).not.toEqual(second?.words)
    expect(await get(PHONE, open())).toEqual(first)
    expect(t.asked).toHaveLength(2)
  })
  test('关掉再打开，第二遍一次请求都没有', async () => {
    for (const l of [PHONE, GLASSES, LOCK]) await get(l)
    const again = open()
    for (const l of [PHONE, GLASSES, LOCK]) expect(await get(l, again)).toMatchObject({ sentenceId: l.id })
    expect(t.asked).toHaveLength(3)
  })
  test('同时要同一句 100 次，只发一次', async () => {
    await Promise.all(Array.from({ length: 100 }, () => get(PHONE)))
    expect(t.asked).toHaveLength(1)
  })
  test('两个标签页一起要，也只发一次', async () => {
    await Promise.all([e, open(), open()].map((x) => get(PHONE, x)))
    expect(t.asked).toHaveLength(1)
  })
  test('かける 在三句里存着三个意思，互不影响', async () => {
    const meanings: Record<string, string> = { '電話をかける。': '打', '眼鏡をかけた。': '戴', '鍵をかけて寝る。': '锁' }
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), (text) => ({ words: { かける: meanings[text] ?? '', かけ: meanings[text] ?? '' } })) })
    const rows = await Promise.all([PHONE, GLASSES, LOCK].map((l) => get(l)))
    expect(rows.map((r) => r?.words[1]?.meaning)).toEqual(['打', '戴', '锁'])
  })
  test('改了原文就重新问，改回来不用', async () => {
    await get(PHONE)
    await get({ ...PHONE, text: '電話をかけた。' })
    await get(PHONE)
    expect(t.asked).toHaveLength(2)
  })
  test('请浏览器不要清理，只请一次；存好了马上放到画面上', async () => {
    await get(PHONE)
    await get(GLASSES)
    expect(t.told).toEqual(['keep', 'shown', 'shown'])
  })
})

describe('先做哪一句', () => {
  test('最多同时 3 句；排队的里面，最后点的先做；提前做的最后', async () => {
    const done: (() => void)[] = []
    t.service.answer = (ask) => new Promise((go) => done.push(() => go({ text: answerTo(textOf(ask)) })))
    const order = () => t.texts().map((x) => /\[1\] 雨が(x+)/.exec(x)?.[1]?.length)
    const settle = () => new Promise((go) => setTimeout(go, 30))
    for (const n of [1, 2, 3, 4]) e.prepare(keyOf(line(n)), async () => jobOf([line(n)]))
    await settle()
    // 提前做的最多两句，留一个位置给刚点的
    expect(order()).toEqual([1, 2])
    void get(line(5))
    void get(line(6))
    void get(line(7))
    await settle()
    expect(order()).toEqual([1, 2, 5])
    done[0]?.()
    await settle()
    expect(order()).toEqual([1, 2, 5, 7])
    // 点到了正在排队的提前做的，就提到前面
    void get(line(4))
    done[1]?.()
    await settle()
    expect(order()).toEqual([1, 2, 5, 7, 4])
    e.dropEarly()
    for (let i = 2; i < 8; i++) {
      done[i]?.()
      await settle()
    }
    // 第 3 句没有人要了，没有再问
    expect(order()).toEqual([1, 2, 5, 7, 4, 6])
    expect(e.asking.getState()).toEqual({})
  })
})

describe('没有做成', () => {
  test('没有网、没有额度：说原因，再点就再试', async () => {
    const good = t.service.answer
    t.service.answer = () => Promise.reject(new Error('offline'))
    expect(await get(PHONE)).toBeNull()
    expect(failure(PHONE)).toMatchObject({ state: 'failed', code: 'offline' })
    t.service.answer = good
    expect(await get(PHONE)).toMatchObject({ translation: '第1句的译文' })
    expect(failure(PHONE)).toBeUndefined()
  })
  test('换了密钥，因为密钥没做成的就不再算没做成', async () => {
    t.service.answer = () => Promise.reject(new Error('openrouter.key'))
    await get(PHONE)
    e.forgive((code) => code === 'openrouter.key')
    expect(failure(PHONE)).toBeUndefined()
  })
  test('提前做的没做成，不留下记录：点到时会自己再问', async () => {
    t.service.answer = () => Promise.reject(new Error('offline'))
    e.prepare(keyOf(PHONE), async () => jobOf([PHONE]))
    await expect.poll(() => t.asked.length).toBe(1)
    await expect.poll(() => failure(PHONE)).toBeUndefined()
  })
  test('写错格式的自动再问一次，还不行就说没做成', async () => {
    t.service.answer = async () => ({ text: '对不起' })
    await get(PHONE)
    expect(t.asked).toHaveLength(2)
    expect(failure(PHONE)?.code).toBe('explain.bad')
    expect(await spent()).toMatchObject({ requests: 2, cost: expect.closeTo(0.02, 5) })
  })
  test('译文混着日语的，重做一次', async () => {
    let times = 0
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => (times++ ? {} : { translation: '電話をかけるのだ。' })) })
    expect(await get(PHONE)).toMatchObject({ translation: '第1句的译文' })
    expect(t.asked).toHaveLength(2)
  })
  test('少了几个词的，只补那几个', async () => {
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => (t.asked.length === 1 ? { words: { 寝る: '' } } : { translation: '不要这个' })) })
    const row = await get(LOCK)
    expect(t.texts()[1]).toContain('5*寝る')
    expect(t.texts()[1]).not.toContain('1*鍵')
    expect(row).toMatchObject({ translation: '第1句的译文', cost: 0.02 })
    expect(row?.words).toHaveLength(3)
  })
  test('对方不肯回答：记下来，下次打开不再问；再查一次才问', async () => {
    t.service.answer = () => Promise.reject(new Error('content'))
    expect(await get(PHONE)).toMatchObject({ refused: true, translation: '' })
    expect(await get(PHONE, open())).toMatchObject({ refused: true })
    expect(t.asked).toHaveLength(2)
    await expect(e.redo(keyOf(PHONE), async () => jobOf([PHONE]))).rejects.toThrow('content')
    expect(t.asked).toHaveLength(4)
  })
  test('是前后文惹的，去掉前后文再问一次就有了', async () => {
    t.service.answer = async (ask) => {
      if (textOf(ask).includes('坏')) throw new Error('content')
      return { text: answerTo(textOf(ask)) }
    }
    expect(await e.get(keyOf(PHONE), async () => ({ ...jobOf([PHONE]), before: ['坏的一句。'] }))).toMatchObject({ translation: '第1句的译文' })
  })
  test('传到一半断了：译文写完了的留着，花了多少先估，拿编号以后再问', async () => {
    const whole = answerTo(`Explain:\n[1] ${PHONE.text}\n1*電話 2:を 3*かける`)
    let first = true
    t.service.answer = async () => {
      if (!first) throw new Error('offline')
      first = false
      return { text: whole.slice(0, whole.indexOf('"words"') + 12), finish: 'cut', spent: null }
    }
    const row = await get(PHONE)
    expect(row).toMatchObject({ translation: '第1句的译文', words: [] })
    expect(await t.ledger.unsettled()).toMatchObject([{ id: 'gen-1', sound: '' }])
    expect(await spent()).toMatchObject({ requests: 1, guessed: 1 })
  })
  test('译文都没写完就断了，算没做成', async () => {
    t.service.answer = async () => ({ text: '{"sentences":[{"id":1,"translation":"打电', finish: 'cut', spent: null })
    expect(await get(PHONE)).toBeNull()
    expect(failure(PHONE)?.code).toBe('openrouter.busy')
    expect(t.asked).toHaveLength(1)
  })
  test('单句存不下，重复点仍能看，重试保存不再花钱', async () => {
    diagnostics.open('')
    vi.spyOn(t.table, 'put').mockRejectedValueOnce(new Error('disk'))
    await get(PHONE)
    const notice = diagnostics.notices.getState()[0]
    expect(notice?.code).toBe('storage.answer')
    expect((await get(PHONE))?.translation).toBe('第1句的译文')
    diagnostics.dismiss()
    expect(await get(GLASSES)).toBeNull()
    expect(diagnostics.notices.getState()[0]?.retry).toBe(notice?.retry)
    await notice?.retry?.()
    expect((await t.table.get(keyOf(PHONE)))?.translation).toBe('第1句的译文')
    expect(t.asked).toHaveLength(1)
  })
  test('存不下时，这次还是看得到', async () => {
    diagnostics.open('')
    vi.spyOn(t.table, 'put').mockRejectedValueOnce(new Error('full'))
    await get(PHONE)
    expect(held).toEqual(['第1句的译文'])
    await diagnostics.notices.getState()[0]?.retry?.()
  })
})

test('一边写一边看得到：先有译文，再有词', async () => {
  const seen: string[] = []
  e.asking.subscribe((all) => {
    const part = all[keyOf(PHONE)]?.part
    if (part) seen.push(`${part.translation}|${part.words.length}`)
  })
  t.service.answer = async (ask, onText) => {
    const text = answerTo(textOf(ask))
    for (const n of [30, 45, text.length - 20]) {
      onText(text.slice(0, n))
      await new Promise((go) => setTimeout(go, 80))
    }
    return { text }
  }
  await get(PHONE)
  expect(seen.length).toBeGreaterThanOrEqual(2)
  expect(seen.at(-1)).toMatch(/^第1句的译文\|[12]$/)
  expect(e.asking.getState()).toEqual({})
})

describe('重新解释', () => {
  const redo = () => e.redo(keyOf(PHONE), async () => jobOf([PHONE]))
  test('换成新的，能换回旧的', async () => {
    await get(PHONE)
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => ({ translation: '新的译文' })) })
    const back = await redo()
    expect(await t.table.get(keyOf(PHONE))).toMatchObject({ translation: '新的译文' })
    await back()
    expect(await t.table.get(keyOf(PHONE))).toMatchObject({ translation: '第1句的译文' })
  })
  test('没做成时旧的还在，对方不肯回答也不盖掉', async () => {
    await get(PHONE)
    for (const code of ['openrouter.busy', 'content']) {
      t.service.answer = () => Promise.reject(new Error(code))
      await expect(redo()).rejects.toThrow(code)
      expect(await t.table.get(keyOf(PHONE))).toMatchObject({ translation: '第1句的译文' })
      expect(failure(PHONE)).toBeUndefined()
    }
  })
  test('补查：只问缺的词，别的不动', async () => {
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask), () => ({ words: { 気: '' } })) })
    const row = await get(TACT)
    expect(row?.words).toHaveLength(2)
    t.service.answer = async (ask) => ({ text: answerTo(textOf(ask)) })
    await e.complete(keyOf(TACT), async () => jobOf([TACT]), row ?? undefined)
    expect((await t.table.get(keyOf(TACT)))?.words.map((w) => w.at[0])).toEqual([0, 3, 5])
    expect(t.texts().at(-1)).toContain('3*気')
    expect(t.texts().at(-1)).not.toContain('1*彼女')
  })
})
