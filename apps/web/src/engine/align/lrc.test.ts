import { describe, expect, test } from 'vitest'
import { lrcName, readLrc, readMark, writeLrc } from './lrc.ts'

const times = (source: string) => readLrc(source).map((l) => [l.at, l.text])

describe('读歌词文件', () => {
  test.each([
    ['两位小数', '[01:02.50]あ', 62.5],
    ['三位小数', '[01:02.345]あ', 62.345],
    ['没有小数', '[01:02]あ', 62],
    ['分钟超过 60', '[429:45.82]あ', 25785.82],
    ['写了小时', '[07:09:45.82]あ', 25785.82],
    ['百分秒前面是冒号', '[01:02:50]あ', 62.5],
    ['前面有空格', '  [00:01.00] あ ', 1],
  ])('%s', (_, line, at) => {
    const [found] = readLrc(line)
    expect(found?.at).toBeCloseTo(at)
    expect(found?.text).toBe('あ')
  })
  test('说明、没有时间的行都跳过，行号还是文件里的', () => {
    expect(readLrc('[ti:夢十夜]\r\n[ar:夏目漱石]\r\n制作者的话\r\n[00:01.00]一')).toEqual([{ n: 4, at: 1, text: '一' }])
  })
  test('只有时间的行留着，它是前一句的结尾', () => {
    expect(times('[00:01.00]一\n[00:03.00]')).toEqual([
      [1, '一'],
      [3, ''],
    ])
  })
  test('一行好几个时间：同一句出现几次，按时间排好', () => {
    expect(times('[00:01.00][00:05.00]はい\n[00:03.00]いいえ')).toEqual([
      [1, 'はい'],
      [3, 'いいえ'],
      [5, 'はい'],
    ])
  })
  test('时间倒退的不偷偷改好，留给后面检查', () => {
    expect(times('[00:05.00]一\n[00:01.00]二').map(([at]) => at)).toEqual([5, 1])
  })
  test('整体提前或推后；标出每个词时间的写法只要字', () => {
    expect(times('[offset:500]\n[00:01.00]一\n[00:00.20]二').map(([at]) => at)).toEqual([0.5, 0])
    expect(times('[offset:-500]\n[00:01.00]一').map(([at]) => at)).toEqual([1.5])
    expect(times('[00:01.00]<00:01.00>雨<00:01.50>が')).toEqual([[1, '雨が']])
  })
  test('编号只管下一行；别处来的歌词没有编号，也没有指纹', () => {
    expect(readLrc('[yui:c001-0001]\n[00:01.00]一\n[00:02.00]二').map((l) => l.id)).toEqual(['c001-0001', undefined])
    expect(readMark('[ti:夢十夜]\n[00:01.00]一')).toBeNull()
    // 以后换了写法，旧的应用不会乱认
    expect(readMark('[yui:v2 abc123]')).toBeNull()
  })
  test('不是歌词的文件，一行也读不出来', () => {
    expect(readLrc('こんな夢を見た。\n[これは時間ではない]')).toEqual([])
  })
})

describe('写歌词文件', () => {
  const book = { title: '夢十夜', author: '夏目漱石', sentences: ['一', '二', '三'].map((text, i) => ({ id: `c001-000${i + 1}`, until: `c001-000${i + 1}`, text })) }
  test('先写书名、作者和原文的指纹；每句前面是编号和开始时间', () => {
    const text = writeLrc({ ...book, recording: { starts: [0, 61.239, 70], stops: [61.239, 70, 80], timed: [true, true, true], duration: 80 } }, 'abc123')
    expect(text).toBe('[ti:夢十夜]\n[ar:夏目漱石]\n[yui:v1 abc123]\n[yui:c001-0001]\n[00:00.00]一\n[yui:c001-0002]\n[01:01.24]二\n[yui:c001-0003]\n[01:10.00]三')
    expect(readMark(text)).toBe('abc123')
    expect(readLrc(text).map((l) => [l.n, l.id, l.text])).toEqual([
      [5, 'c001-0001', '一'],
      [7, 'c001-0002', '二'],
      [9, 'c001-0003', '三'],
    ])
  })
  test('没有时间的句子不写；后面隔着一段没有字的声音，写上到哪里结束', () => {
    const text = writeLrc({ ...book, recording: { starts: [0, 5, 30], stops: [4, 30, 80], timed: [true, false, true], duration: 80 } }, 'abc123')
    expect(text.split('\n').slice(3)).toEqual(['[yui:c001-0001]', '[00:00.00]一', '[yui:c001-0001]', '[00:04.00]', '[yui:c001-0003]', '[00:30.00]三'])
    expect(times(text)).toEqual([
      [0, '一'],
      [4, ''],
      [30, '三'],
    ])
  })
  test('没有录音就只有说明', () => {
    expect(writeLrc({ ...book, recording: null }, 'abc123')).toBe('[ti:夢十夜]\n[ar:夏目漱石]\n[yui:v1 abc123]')
  })
  test('文件名里不能有的符号换掉', () => {
    expect(lrcName('雨/夜: 一?')).toBe('雨 夜  一.lrc')
    expect(lrcName('???')).toBe('lyrics.lrc')
  })
})
