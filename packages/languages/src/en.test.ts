import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { en } from './en.ts'

/** 每一行是一段，| 是应该断开的地方 */
const PARAGRAPHS = `
Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do.|Once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it.
There was nothing so very remarkable in that.|Nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear!|Oh dear!|I shall be late!”
“And what is the use of a book,” thought Alice, “without pictures or conversations?”
Down, down, down.|Would the fall never come to an end?
“I wonder how many miles I’ve fallen by this time?” she said aloud.|“I must be getting somewhere near the centre of the earth.”
“Who are you?” said the Caterpillar.
“Stop!” cried Alice.|Nobody listened.
“What is it?” Alice asked.|“A door.”
“Come here!” The Queen shouted.
“Is it far?” Tom Sawyer said.
“It is far.”|The road was long.
“Run!”|Alice ran.
I am Mr. Darcy.|This is Mrs. Bennet.
Dr. Watson met Sherlock Holmes at St. Bart’s.|They became friends.
It was written by E. M. Forster in 1908.
So it was I.|He had guessed wrong.
“Is Mr. Bingley married?” asked Mrs. Bennet.
He paid 3.14 dollars.|She paid 2.50.
Dorothy lived in the midst of the great Kansas prairies, with Uncle Henry, who was a farmer, and Aunt Em, who was the farmer's wife.|Their house was small, for the lumber to build it had to be carried by wagon many miles.
"Are you there?" he asked.|"Yes."
Well... perhaps not.
It was late.|Very late!|Was anyone home?
No.|He never came back.
She said no.|He said yes.
The rabbit-hole went straight on like a tunnel for some way, and then dipped suddenly down.
"I can't," she whispered.
Capt. Smollett frowned.|Long John smiled.
He waited (not very long).|Then he left.
“Off with her head!”
Wait!|...
It was the best of times, it was the worst of times.
What a curious feeling!|I must be shutting up like a telescope.
Good-bye, feet!
Curiouser and curiouser!
`
  .trim()
  .split('\n')
const expected = (line: string) => line.replace('Wait!|...', 'Wait!...').split('|')
const text = (line: string) => expected(line).join(' ').replace('Wait!...', 'Wait! ...')

describe('英语分句', () => {
  test('样例有 50 句以上', () => {
    expect(PARAGRAPHS.flatMap(expected).length).toBeGreaterThanOrEqual(50)
  })
  test.each(PARAGRAPHS.filter((l) => !l.startsWith('Wait')).map((line) => [text(line), expected(line)]))('%s', (t, sentences) => {
    expect(en.sentences(t)).toEqual(sentences)
  })
  test('只剩标点的，并回前一句', () => {
    expect(en.sentences('Wait! ...')).toEqual(['Wait! ...'])
  })
  test('任何文字分句以后接起来，除了空白一字不差', () => {
    const pieces = fc.string({ unit: fc.constantFrom('Mr', 'I', 'he', 'said', 'A', 'b', '.', '!', '?', ',', '“', '”', '"', '(', ')', ' ', '\n', '…') })
    fc.assert(
      fc.property(fc.oneof(pieces, fc.string({ unit: 'grapheme' })), (s) => {
        expect(en.sentences(s).join('').replace(/\s/g, '')).toBe(s.replace(/\s/g, ''))
      }),
    )
  })
})

describe('英语分词', () => {
  test('撇号不切开，标点不算词', () => {
    const s = 'I can’t, she’d said.'
    expect(en.words(s).map(([a, b]) => s.slice(a, b))).toEqual(['I', 'can’t', 'she’d', 'said'])
  })
  test('词按顺序排，不重叠，也不超出句子', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constantFrom(...PARAGRAPHS), fc.string({ unit: 'grapheme' })), (s) => {
        let end = 0
        for (const [from, to] of en.words(s)) {
          expect(from).toBeGreaterThanOrEqual(end)
          expect(to).toBeGreaterThan(from)
          end = to
        }
        expect(end).toBeLessThanOrEqual(s.length)
      }),
    )
  })
})

test('读音写在后面，不标在字上', () => {
  expect(en.ruby('peep', '/piːp/')).toEqual([{ text: 'peep' }])
})
test('句子太长时只取最后几个词', () => {
  expect(en.tail('one two three four five six seven eight nine ten')).toBe('two three four five six seven eight nine ten')
})
test('段首不看引号，一律一样', () => {
  expect(en.startsFlush('“Stop!”')).toBe(false)
})
