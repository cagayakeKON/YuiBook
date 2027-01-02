import { describe, expect, test } from 'vitest'
import { narrate, waveOf, wavOf } from '../../../testing/narrate.ts'
import { checkSound, openSound } from './index.ts'

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
const u32 = (...list: number[]) => list.flatMap((n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255])
const chars = (s: string) => [...s].map((c) => c.charCodeAt(0))
const box = (name: string, ...parts: number[][]) => {
  const body = parts.flat()
  return [...u32(body.length + 8), ...chars(name), ...body]
}
/** 编一个 M4B：第 n 块声音的内容全是 n。每组 3 块，组和组之间隔着别的东西；目录可以在最后 */
function mp4({ count = 100, last = true, edit = 0, wide = false, sound = 'mp4a' } = {}) {
  const sizes = Array.from({ length: count }, (_, i) => 5 + (i % 4))
  const chunks: number[][] = []
  for (let i = 0; i < count; i += 3) chunks.push(sizes.slice(i, i + 3).flatMap((size, k) => Array.from({ length: size }, () => (i + k) & 255)))
  const ftyp = box('ftyp', chars('M4B '), u32(0))
  const moov = (start: number) => {
    let at = start
    const places = chunks.map((c) => {
      const here = at
      at += c.length + 2
      return here
    })
    const table = box(
      'stbl',
      box('stsd', u32(0, 1), box(sound, u32(0, 1, 0, 0, 0, 0, 0))),
      box('stts', u32(0, 1, count, 1000)),
      box('stsc', u32(0, 2, 1, 3, 1, chunks.length, count - (chunks.length - 1) * 3, 1)),
      box('stsz', u32(0, 0, count, ...sizes)),
      wide ? box('co64', u32(0, chunks.length, ...places.flatMap((p) => [0, p]))) : box('stco', u32(0, chunks.length, ...places)),
    )
    const trak = (kind: string, ...more: number[][]) => box('trak', ...more, box('mdia', box('mdhd', u32(0, 0, 0, 1000, count * 1000)), box('hdlr', u32(0, 0), chars(kind)), box('minf', table)))
    // 章节的封面图也是一条轨道，不能认错
    return box('moov', box('mvhd', u32(0, 0, 0, 600)), trak('vide'), trak('soun', edit ? box('edts', box('elst', u32(0, 1, 600, edit, 0x10000))) : []))
  }
  const data = box(
    'mdat',
    chunks.flatMap((c) => [...c, 0xee, 0xee]),
  )
  const head = moov(0).length
  const file = last ? [...ftyp, ...data, ...moov(ftyp.length + 8)] : [...ftyp, ...moov(ftyp.length + head + 8), ...data]
  return new Blob([Uint8Array.from(file)])
}
/** 切出来的小文件里，声音是第几块到第几块 */
async function blocksIn(b: Blob) {
  const all = await bytes(b)
  const at = new TextDecoder('latin1').decode(all).indexOf('mdat')
  const data = [...all.slice(at + 4)]
  expect(new DataView(all.buffer).getUint32(at - 4)).toBe(data.length + 8)
  return [data[0], data.at(-1), data.length]
}

describe('M4B', () => {
  test.each([
    ['目录在最后', {}],
    ['目录在开头', { last: false }],
    ['很大的文件', { wide: true }],
  ])('%s：只取要的那几秒，时间也对', async (_, options) => {
    const { sound, at } = await (await openSound(mp4(options))).cut(10.5, 20)
    expect(at).toBe(10)
    expect(sound.type).toBe('audio/mp4')
    expect((await blocksIn(sound)).slice(0, 2)).toEqual([10, 20])
  })
  test('切出来的还能再切', async () => {
    const { sound } = await (await openSound(mp4())).cut(30, 60)
    const again = await (await openSound(sound)).cut(5, 8)
    expect(again.at).toBe(5)
    expect((await blocksIn(again.sound)).slice(0, 2)).toEqual([35, 38])
  })
  test('播放器会跳过开头一点点，时间跟着算', async () => {
    expect((await (await openSound(mp4({ edit: 500 }))).cut(9.6, 12)).at).toBe(9.5)
  })
  test('超出头尾也不要紧', async () => {
    const whole = await (await openSound(mp4())).cut(-3, 1000)
    expect(whole.at).toBe(0)
    expect((await blocksIn(whole.sound)).slice(0, 2)).toEqual([0, 99])
  })
})

/** 编一个 MP3：每块 1152 个采样，44100 赫兹，128 kbps */
const frame = (n: number) => {
  const out = new Uint8Array(417).fill(n & 127)
  out.set([0xff, 0xfb, 0x90, 0x00])
  return out
}
describe('MP3', () => {
  const frames = Array.from({ length: 800 }, (_, i) => frame(i))
  const tag = Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 1, 0, ...new Array(128).fill(0xff)])
  test('前面有封面和标签也找得到，时间对', async () => {
    const { sound, at } = await (await openSound(new Blob([tag, ...frames]))).cut(10, 12)
    expect(sound.type).toBe('audio/mpeg')
    expect(at).toBeGreaterThan(8.9)
    expect(at).toBeLessThanOrEqual(10)
    const first = await bytes(sound)
    expect([...first.slice(0, 3)]).toEqual([0xff, 0xfb, 0x90])
    expect(first[10]).toBe(Math.round((at * 44100) / 1152) & 127)
    // 两秒多一点，不会带上整个文件
    expect(sound.size / 417 / (44100 / 1152)).toBeLessThan(4.1)
  })
  test('第一块只写着整个文件的信息，不算时间', async () => {
    const info = frame(0)
    info.set([0x58, 0x69, 0x6e, 0x67], 36)
    const plain = await (await openSound(new Blob(frames))).cut(5, 6)
    const more = await (await openSound(new Blob([info, ...frames]))).cut(5, 6)
    expect(more.at).toBe(plain.at)
    expect(await bytes(more.sound)).toEqual(await bytes(plain.sound))
  })
  test('中间坏了一段，跳过去', async () => {
    const { at } = await (await openSound(new Blob([...frames.slice(0, 200), new Uint8Array(1000), ...frames.slice(200)]))).cut(15, 16)
    expect(at).toBeGreaterThan(13.9)
  })
})
test('AAC', async () => {
  const block = Uint8Array.from([0xff, 0xf1, 0x5c, 0x40, 0x02, 0x9f, 0xfc, ...new Array(13).fill(1)])
  const { sound, at } = await (await openSound(new Blob(Array.from({ length: 200 }, () => block)))).cut(3, 4)
  expect(sound.type).toBe('audio/aac')
  expect(at).toBeGreaterThan(1.9)
  expect(at).toBeLessThanOrEqual(3)
})
test('WAV', async () => {
  const { words } = narrate(['雨が降る', '夜になった'])
  const whole = wavOf(waveOf(words, 5))
  const { sound, at } = await (await openSound(whole)).cut(1, 3)
  expect(at).toBe(1)
  expect(sound.size).toBe(44 + 2 * 8000 * 2)
  expect((await bytes(sound)).slice(44)).toEqual((await bytes(whole)).slice(44 + 16000, 44 + 48000))
})
test.each([
  ['文字', new Blob(['这不是录音'])],
  ['空的', new Blob([])],
  ['只有开头的 M4B', new Blob([Uint8Array.from(box('ftyp', chars('M4B ')))])],
  ['带标签但是没有声音', new Blob([Uint8Array.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4, 5, 6, 7, 8])])],
])('切不开的说明白：%s', async (_, file) => {
  await expect(openSound(file)).rejects.toThrow('align.format')
  expect(await checkSound(file)).toBe(false)
})
test('先看一眼切不切得开', async () => {
  for (const file of [mp4(), new Blob(Array.from({ length: 8000 }, (_, i) => frame(i))), wavOf(new Float32Array(8000))]) expect(await checkSound(file)).toBe(true)
})
test('引擎异常 探测音频时读取失败不能误报格式不支持', async () => {
  const file = mp4()
  const slice = file.slice.bind(file)
  const error = new DOMException('detail', 'NotReadableError')
  file.slice = (...args) => {
    if ((args[0] ?? 0) > 0) throw error
    return slice(...args)
  }
  await expect(checkSound(file)).rejects.toBe(error)
})

describe('后面从第几秒接着切', () => {
  test('M4B 接上的第一块就是下一块，到头了是 null', async () => {
    const cutter = await openSound(mp4())
    const one = await cutter.cut(0, 20)
    expect(one.next).toBe(21)
    const two = await cutter.cut(one.next as number, 1000)
    expect((await blocksIn(two.sound)).slice(0, 2)).toEqual([21, 99])
    expect(two.next).toBeNull()
  })
  test('WAV 也一样', async () => {
    const cutter = await openSound(wavOf(new Float32Array(80000)))
    expect((await cutter.cut(0, 4)).next).toBe(4)
    expect((await cutter.cut(4, 10)).next).toBeNull()
  })
  test('MP3 也一样', async () => {
    const cutter = await openSound(new Blob(Array.from({ length: 800 }, (_, i) => frame(i))))
    const one = await cutter.cut(0, 5)
    expect((await cutter.cut(one.next as number, 9)).at).toBe(one.next)
    expect((await cutter.cut(5, 1000)).next).toBeNull()
  })
})

describe('切出来直接播放的 M4B', () => {
  /** 剪辑表里写的：从声音的第几个采样开始播，一共播多少 */
  const editIn = async (b: Blob) => {
    const all = await bytes(b)
    const at = new TextDecoder('latin1').decode(all).indexOf('elst')
    if (at < 0) return null
    const v = new DataView(all.buffer, at + 4)
    return { count: v.getUint32(4), length: v.getUint32(8), skip: v.getInt32(12), rate: v.getUint32(16) }
  }
  /** 补白标记：管哪几块声音，解码时要往前多读几块 */
  const rollIn = async (b: Blob) => {
    const all = await bytes(b)
    const text = new TextDecoder('latin1').decode(all)
    const [group, map] = [text.indexOf('sgpd'), text.indexOf('sbgp')]
    if (group < 0 || map < 0) return null
    const [g, m] = [new DataView(all.buffer, group - 4), new DataView(all.buffer, map - 4)]
    const kind = (v: DataView) => String.fromCharCode(...[12, 13, 14, 15].map((i) => v.getUint8(i)))
    return { kinds: [kind(g), kind(m)], version: g.getUint8(8), length: g.getUint32(16), groups: g.getUint32(20), distance: g.getInt16(24), sizes: [g.getUint32(0), m.getUint32(0)], runs: m.getUint32(16), blocks: m.getUint32(20), uses: m.getUint32(24) }
  }
  test.each([
    ['中间', 10, 20, 11],
    ['最开头', 0, 20, 21],
  ])('从%s切的都带上补白标记。只写剪辑表不带它，iOS 18 又自己多丢 2112 个，每句少 48 毫秒', async (_, from, to, blocks) => {
    const { sound } = await (await openSound(mp4())).cut(from, to, true)
    expect(await rollIn(sound)).toEqual({ kinds: ['roll', 'roll'], version: 1, length: 2, groups: 1, distance: -1, sizes: [26, 28], runs: 1, blocks, uses: 1 })
  })
  test('写明开头跳过 2112 个采样，时间也跟着算。不写的话苹果的播放器会自己丢掉这些，每句都少一点开头', async () => {
    const { sound, at, next } = await (await openSound(mp4())).cut(10, 20, true)
    expect((await blocksIn(sound)).slice(0, 2)).toEqual([10, 20])
    expect(await editIn(sound)).toEqual({ count: 1, length: 11_000 - 2112, skip: 2112, rate: 0x10000 })
    expect(at).toBeCloseTo(12.112)
    expect(next).toBe(21)
    // 别的程序照剪辑表读，时间也对得上
    expect((await (await openSound(sound)).cut(5, 6)).at).toBeCloseTo(4.888)
  })
  test.each([0, 500, 1000])('从录音的最开头切，照原来写的跳过 %i 个，不多丢', async (edit) => {
    const { sound, at } = await (await openSound(mp4({ edit }))).cut(0, 20, true)
    expect(at).toBeCloseTo(0)
    expect(await editIn(sound)).toMatchObject({ count: 1, skip: edit })
  })
  test('给识别用的不写，时间照旧', async () => {
    const { sound, at } = await (await openSound(mp4())).cut(10, 20)
    expect(at).toBe(10)
    expect(await editIn(sound)).toBeNull()
    expect(await rollIn(sound)).toBeNull()
  })
})
