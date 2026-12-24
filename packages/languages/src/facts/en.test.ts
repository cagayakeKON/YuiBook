import { readFileSync } from 'node:fs'
import { gunzipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import { englishFacts } from './en.ts'
import { openTable } from './table.ts'

/** 随应用一起的那一份，不是另外编的 */
const table = openTable(new TextDecoder().decode(gunzipSync(readFileSync(new URL('../../../../apps/web/public/words/en.bin', import.meta.url)))))
const said = (lemma: string, pos = 'NOUN') => englishFacts({ lemma, pos }, table).reading

describe('英语单词的音标', () => {
  test.each([
    ['rabbit', 'ˈræbɪt'],
    ['begin', 'bɪˈɡɪn'],
    ['sister', 'ˈsɪstər'],
    ['conversation', 'ˌkɑːnvərˈseɪʃən'],
    ['inspect', 'ɪnˈspekt'],
    ['around', 'əˈraʊnd'],
    ['afternoon', 'ˌæftərˈnuːn'],
    ['hear', 'hɪr'],
    ['go', 'ɡoʊ'],
    ['white', 'waɪt'],
  ])('%s 是 /%s/', (lemma, reading) => expect(said(lemma)).toBe(`/${reading}/`))
  test.each([
    ['record', 'VERB', 'rɪˈkɔːrd'],
    ['record', 'NOUN', 'ˈrekərd'],
    ['present', 'ADJ', 'ˈprezənt'],
    ['use', 'VERB', 'juːz'],
    ['use', 'NOUN', 'juːs'],
    ['close', 'ADJ', 'kloʊs'],
    ['separate', 'VERB', 'ˈsepəreɪt'],
    ['live', 'VERB', 'lɪv'],
    ['read', 'VERB', 'riːd'],
  ])('%s 当 %s 时是 /%s/', (lemma, pos, reading) => expect(said(lemma, pos)).toBe(`/${reading}/`))
  test('同一个写法念法不同、又不知道是哪一个的，不写', () => {
    expect(said('record', 'X')).toBeUndefined()
    expect(said('lead', 'NOUN')).toBeUndefined()
    expect(said('bow', 'NOUN')).toBeUndefined()
  })
  test('大写开头的、用弯引号的也查得到；没有收的、书里写了读音的不说', () => {
    expect(said('Alice', 'PROPN')).toBe('/ˈælɪs/')
    expect(said('don’t', 'AUX')).toBe('/doʊnt/')
    expect(said('jabberwock')).toBeUndefined()
    expect(englishFacts({ lemma: 'rabbit', reading: '/x/', pos: 'NOUN' }, table)).toEqual({})
    expect(englishFacts({ lemma: 'rabbit', pos: 'NOUN' }, null)).toEqual({})
  })
})
