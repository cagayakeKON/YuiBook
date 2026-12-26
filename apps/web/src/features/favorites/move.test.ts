import { expect, test } from 'vitest'
import { step } from './move.ts'

test.each([
  ['一栏里往下一条', 'ArrowDown', 0, 1, 5, 1],
  ['三栏里往下是同一栏', 'ArrowDown', 1, 3, 9, 4],
  ['三栏里往上是同一栏', 'ArrowUp', 4, 3, 9, 1],
  ['左右照先后走，到了行尾接着下一行', 'ArrowRight', 2, 3, 9, 3],
  ['往左', 'ArrowLeft', 3, 3, 9, 2],
  ['下面那一行没有这么多，到最后一条', 'ArrowDown', 5, 3, 7, 6],
  ['已经在最后一行，不往旁边跑', 'ArrowDown', 6, 3, 8, null],
  ['第一行往上走不动', 'ArrowUp', 2, 3, 9, null],
  ['第一条往左走不动', 'ArrowLeft', 0, 3, 9, null],
  ['最后一条往右走不动', 'ArrowRight', 8, 3, 9, null],
  ['别的键不管', 'Enter', 0, 3, 9, null],
])('%s', (_, key, at, columns, total, next) => {
  expect(step(key, at, columns, total)).toBe(next)
})
