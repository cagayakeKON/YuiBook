import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkImports } from './imports.mjs'
import { checkTerms, checkTranslations } from './translations.mjs'

const engine = 'apps/web/src/engine/'
const check = (files) => checkImports(new Map(Object.entries(files).map(([name, text]) => [engine + name, text])))

test('报出入口重导出和子模块之间的运行时循环', () => {
  const problems = check({ 'index.ts': "export * from './chat.ts'", 'chat.ts': "import { run, type M } from './index.ts'" })
  assert.equal(problems.length, 1)
  assert.match(problems[0], /index\.ts.*chat\.ts.*index\.ts/)
  assert.equal(check({ 'index.ts': "export * from './nested'", 'nested/index.ts': "import '../index'" }).length, 1)
})

test('纯类型、注释、异步加载不产生静态循环，TSX 参与检查', () => {
  const view = "export {view} from './view.tsx'"
  const file = (text) => check({ 'index.ts': view, 'view.tsx': text })
  assert.deepEqual(
    file(
      "import type X from './index.ts'; import {type T} from './index.ts'; export type { Y } from './index.ts'; // import './index.ts'\nconst x = () => import('./index.ts')",
    ),
    [],
  )
  assert.equal(file("import './index.ts'; export const view = <div />").length, 1)
})

test('只有供应商能拿密钥，OpenRouter 的内部文件只供自己用，入口不能重导出密钥', () => {
  const files = {
    'keys.ts': '',
    'openrouter/key.ts': '',
    'openrouter/index.ts': "export {openrouter} from './key.ts'",
    'openrouter/chat.ts': "import { secret } from './key.ts'",
    'deepgram/index.ts': "import { keyed } from '../keys.ts'",
  }
  assert.deepEqual(check(files), [])
  for (const source of [
    "import { keyed } from './keys.ts'",
    "import('./openrouter/key.ts')",
    "import('./openrouter/key')",
    "export * from './openrouter/key.ts'",
    "import { createVault } from '../platform/web/vault.ts'",
  ]) {
    assert.equal(check({ ...files, 'other.ts': source }).length, 1)
  }
  for (const source of ["export { secret as other } from './key.ts'", "export * from './key.ts'"])
    assert.equal(check({ ...files, 'openrouter/index.ts': source }).length, 1)
})

test('发布验收串行执行快速检查、覆盖率和浏览器单测，任意一步失败都阻止后续步骤', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const commands = scripts['check:release']?.split(/\s*&&\s*/)
  assert.ok(commands?.includes('pnpm check'))
  assert.ok(commands.includes('pnpm test --coverage'))
  assert.ok(commands.includes('pnpm test:browser'))
})

const messages = (text, keys) => checkTranslations([['component.tsx', text]], keys)

test('按各组件的命名空间查重名翻译，普通字符串、注释不能抵消漏用', () => {
  const code = `
    function A(){ const {t} = useTranslation(['reader', 'common']); t('open'); t('common:answer') }
    function B(){ const {t} = useTranslation(); const open = 'open'; /* t('open') */ }
  `
  assert.deepEqual(messages(code, ['reader:open', 'common:answer', 'common:open']), ['common:open 没有地方用到'])
})

test('动态键须有相符的翻译，不能跨命名空间、层级或脱离前后缀', () => {
  const text = `const { t: say } = useTranslation('account'); say(\`keys.\${id}.hint\`)`
  assert.deepEqual(messages(text, ['account:keys.a.hint', 'reader:keys.a.hint', 'account:keys.a.b.hint']), [
    'reader:keys.a.hint 没有地方用到',
    'account:keys.a.b.hint 没有地方用到',
  ])
  assert.match(messages(text, [])[0], /account:keys\.\*\.hint/)
})

test('参数传入的翻译函数、条件表达式和复数可核对', () => {
  const text = "function describe(t: TFunction<'shelf'>) { return t(active ? 'new' : 'count', { count: 2 }) }"
  assert.deepEqual(messages(text, ['shelf:new', 'shelf:count_other']), [])
})

test('Trans 和组件属性里的动态翻译遵守所在组件的命名空间和联合类型', () => {
  const text = "function Label({kind}: {kind: 'a'|'b'}) { const {t} = useTranslation('reader'); return <Trans t={t} i18nKey=\"title\">{t(kind)}</Trans> }"
  assert.deepEqual(messages(text, ['reader:title', 'reader:a', 'reader:b', 'common:a']), ['common:a 没有地方用到'])
})

test('词性的叫法，每种母语都要写全，要填的地方也一样，英语里不能混进汉字', () => {
  const holes = (text) => (text.includes('{{n}}') ? 'n' : '')
  const base = [
    ['word.NOUN', '名词'],
    ['accent', '重音 {{n}}'],
  ]
  const check = (en) => checkTerms({ 'zh-Hans': base, en }, holes)
  assert.deepEqual(
    check([
      ['word.NOUN', 'noun'],
      ['accent', 'accent {{n}}'],
    ]),
    [],
  )
  assert.equal(check([['accent', 'accent']]).length, 2)
  assert.equal(
    check([
      ['word.NOUN', '名词'],
      ['accent', 'accent {{n}}'],
      ['word.VERB', 'verb'],
    ]).length,
    2,
  )
})
