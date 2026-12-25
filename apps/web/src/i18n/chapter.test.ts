import { describe, expect, it } from 'vitest'
import { chapterPlace } from './chapter.ts'

const chapters = [
  { id: 'cover', kind: 'front' },
  { id: 'plates', kind: 'front' },
  { id: 'one', kind: 'body' },
  { id: 'two', kind: 'body' },
  { id: 'rights', kind: 'back' },
] as const

describe('目录里的第几章', () => {
  it('只数正文，封面和彩页不把第一章挤成第三章', () => {
    expect(chapterPlace(chapters, 'one')).toEqual({ n: 1, total: 2 })
    expect(chapterPlace(chapters, 'two')).toEqual({ n: 2, total: 2 })
  })
  it('停在封面、版权页时没有第几章', () => {
    expect(chapterPlace(chapters, 'cover')).toBeUndefined()
    expect(chapterPlace(chapters, 'rights')).toBeUndefined()
  })
})
