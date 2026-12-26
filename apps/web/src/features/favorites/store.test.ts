import { beforeEach, expect, test, vi } from 'vitest'

const saved = new Map<string, { kind: string }>()
vi.mock('../../data/index.ts', () => ({ getData: () => ({ records: { favorites: saved } }) }))
const { favorites, useFavorites } = await import('./store.ts')
const state = () => useFavorites.getState()
const spot = [{ id: 'a', top: 120 }]

beforeEach(() => {
  saved.clear()
  useFavorites.setState(useFavorites.getInitialState(), true)
  favorites.forgetSpots()
})

test('打开时先看单词，别的什么都没有筛', () => {
  expect(state().filter).toEqual({ kind: 'word', bookId: '', tagId: '', from: '', by: '', query: '', mine: false })
})
test('几种内容各记各的位置，换过去再换回来还在', () => {
  favorites.keepSpot('word', spot)
  favorites.kind('sentence')
  expect(favorites.spotOf('sentence')).toEqual([])
  favorites.kind('word')
  expect(favorites.spotOf('word')).toEqual(spot)
})
test('换了找的字、来源、标签，记着的位置都不算了', () => {
  for (const change of [() => favorites.filter({ query: '梦' }), () => favorites.filter({ bookId: 'yume' }), favorites.clear, () => favorites.onlyBook('yume'), () => favorites.onlyBy('Claude')]) {
    favorites.keepSpot('word', spot)
    change()
    expect(favorites.spotOf('word')).toEqual([])
  }
})
test('清掉筛选，正在看哪一种不变；从书架点进来的，几种都看', () => {
  favorites.kind('grammar')
  favorites.filter({ query: '梦', tagId: 't', mine: true })
  favorites.clear()
  expect(state().filter).toMatchObject({ kind: 'grammar', query: '', tagId: '', mine: false })
  favorites.onlyBook('yume')
  expect(state().filter).toMatchObject({ kind: 'all', bookId: 'yume' })
})
test('新加的一定看得见：清掉筛选，换到它那一种', () => {
  saved.set('s', { kind: 'sentence' })
  favorites.filter({ query: '找不到', bookId: 'yume' })
  favorites.added('s')
  expect(state()).toMatchObject({ fresh: 's', filter: { kind: 'sentence', query: '', bookId: '' } })
  // 几种一起看的时候，不换掉
  favorites.kind('all')
  favorites.added('s')
  expect(state().filter.kind).toBe('all')
})
test('详情占满画面时，再点“收藏”先关掉它；在旁边的不关', () => {
  const beside = vi.fn(() => ({ matches: false }))
  vi.stubGlobal('matchMedia', beside)
  expect(favorites.leaveDetail()).toBe(false)
  favorites.show('a')
  expect(favorites.leaveDetail()).toBe(true)
  expect(state().open).toBeNull()
  beside.mockReturnValue({ matches: true })
  favorites.show('a')
  expect(favorites.leaveDetail()).toBe(false)
  expect(state().open).toBe('a')
  vi.unstubAllGlobals()
})
test('选多条：按住 Shift 连着选，全选只管看得见的，筛掉了的还选着', () => {
  const shown = ['a', 'b', 'c', 'd']
  favorites.startPicking()
  favorites.pick('a', shown, false)
  favorites.pick('c', shown, true)
  expect([...(state().picked ?? [])]).toEqual(['a', 'b', 'c'])
  favorites.pickAll(['d'], true)
  favorites.pickAll(['a', 'd'], false)
  expect([...(state().picked ?? [])]).toEqual(['b', 'c'])
  favorites.stopPicking()
  expect(state().picked).toBeNull()
})
