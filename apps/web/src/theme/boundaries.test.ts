import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { underline } from './mixins.ts'

const root = new URL('../features/', import.meta.url)
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !f.includes('.test.'))
const violations = (pattern: RegExp) => files.filter((f) => pattern.test(readFileSync(new URL(f.replaceAll('\\', '/'), root), 'utf8')))
test('功能组件的字号、正圆角取自主题', () => {
  expect(violations(/(?:fontSize|borderRadius):\s*[1-9]/)).toEqual([])
})
test('书架筛选和导入语言使用语言注册表', () => {
  expect(violations(/(?:lang\.code === |languageName\(|lang \?\? |value: )'(?:ja|en)'/)).toEqual([])
})

// Safari 26.2 以前，text-decoration 一行里写了虚线、粗细或颜色，整行都不算，线就没有了
test('下划线的样式分开写，旧 Safari 才画得出来', () => {
  expect(violations(/textDecoration:\s*[`'"](?!none[`'"]|underline[`'"]|inherit[`'"])/)).toEqual([])
  expect(underline('dotted', 1.5, 'red')).toEqual({ textDecorationLine: 'underline', textDecorationStyle: 'dotted', textDecorationThickness: '1.5px', textDecorationColor: 'red' })
})

test('界面组件不能直接删除或写入数据库表', () => {
  expect(violations(/\b(?:soundTable|contentStore|explainTable|dataStore)\.(?:remove\w*|put\w*|write|setContent|change\w*)\(/)).toEqual([])
})
