import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const root = new URL('../features/', import.meta.url)
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
const violations = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8')))
test('功能组件的字号、正圆角取自主题', () => {
  expect(violations(/(?:fontSize|borderRadius):\s*[1-9]/)).toEqual([])
})
test('书架筛选和导入语言使用语言注册表', () => {
  expect(violations(/(?:lang\.code === |languageName\(|lang \?\? |value: )'(?:ja|en)'/)).toEqual([])
})

test('界面组件不能直接删除或写入数据库表', () => {
  expect(violations(/\b(?:soundTable|contentStore|explainTable|dataStore)\.(?:remove\w*|put\w*|write|setContent|change\w*)\(/)).toEqual([])
})
