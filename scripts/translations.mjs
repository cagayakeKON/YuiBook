import { parseSync } from './imports.mjs'

export const plural = (key) => key.replace(/_(zero|one|two|few|many|other)$/, '')
const literal = (node) => (node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined)

/** 每个组件跟踪自己的 t。翻译函数也可以改名，或者以 TFunction 参数传进来。 */
function collect(program, use) {
  function walk(node, names, inherited) {
    if (!node?.type) return
    let scope = names
    let choices = inherited
    if (node.type === 'BlockStatement' || node.params) {
      scope = new Map(names)
      choices = new Map(inherited)
      for (const param of node.params ?? []) {
        const type = param.typeAnnotation?.typeAnnotation
        if (type?.typeName?.name === 'TFunction') scope.set(param.name, literal(type.typeArguments?.params[0]?.literal) ?? 'common')
        if (param.type !== 'ObjectPattern') continue
        for (const prop of type?.members ?? []) {
          const values = prop.typeAnnotation?.typeAnnotation?.types?.map((option) => literal(option.literal))
          if (values?.every(Boolean)) choices.set(prop.key.name, values)
        }
      }
    }
    if (node.type === 'VariableDeclarator' && node.id.type === 'ObjectPattern') {
      const init = node.init
      const input = init?.callee?.name === 'useTranslation' ? init.arguments[0] : null
      const ns = init?.callee?.name === 'useTranslation' ? (literal(input?.elements?.[0] ?? input) ?? 'common') : scope.get('t')
      if (ns) for (const prop of node.id.properties) if (prop.key?.name === 't') scope.set(prop.value.name, ns)
    }
    if (node.type === 'JSXOpeningElement' && node.name.name === 'Trans') {
      const attr = (key) => node.attributes.find((a) => a.name?.name === key)?.value
      const ns = literal(attr('ns')) ?? scope.get(attr('t')?.expression?.name ?? 't') ?? 'common'
      const key = literal(attr('i18nKey'))
      if (key) use(key.includes(':') ? key : `${ns}:${key}`)
    }
    if (node.type === 'CallExpression' && scope.has(node.callee.name)) {
      const ns = scope.get(node.callee.name)
      function key(input) {
        if (!input) return
        if (input.type === 'ConditionalExpression') {
          key(input.consequent)
          key(input.alternate)
        } else if (input.type === 'TSAsExpression') key(input.expression)
        else if (input.type === 'Identifier' && choices.has(input.name)) {
          for (const name of choices.get(input.name)) use(`${ns}:${name}`)
        } else {
          const name = input.type === 'TemplateLiteral' ? input.quasis.map((q) => q.value.cooked).join('*') : literal(input)
          if (name) use(name.includes(':') ? name : `${ns}:${name}`)
        }
      }
      key(node.arguments[0])
    }
    for (const child of Object.values(node)) {
      if (Array.isArray(child)) for (const part of child) walk(part, scope, choices)
      else if (child?.type) walk(child, scope, choices)
    }
  }
  walk(program, new Map(), new Map())
}

/**
 * Windows 桌面版的主进程和两扇小窗不用 react-i18next，用到的键另外找。
 * 主进程里带点的整串就是键，写错的由类型检查拦下；拼出来的（menu.${name}）只算同一个文件里写到过的名字。小窗用的是主进程给的那一段。
 */
export function desktopTexts(files) {
  const used = new Set()
  for (const [file, text] of files) {
    const section = /^apps\/web\/src\/panels\/(mini|quick)\.tsx$/.exec(file)?.[1]
    if (section) for (const [, name] of text.matchAll(/\btext\.(\w+)/g)) used.add(`desktop:${section}.${name}`)
    if (!file.startsWith('apps/desktop/src/main/')) continue
    for (const [, key] of text.matchAll(/'((?:menu|tray|notify|quit|files|error)\.\w+)'/g)) used.add(`desktop:${key}?`)
    for (const [, group] of text.matchAll(/\bt\(`(\w+)\.\$\{/g)) {
      const names = new Set([...text.matchAll(/'(\w+)'/g)].map((m) => m[1]))
      for (const name of names) used.add(`desktop:${group}.${name}?`)
    }
  }
  return used
}

/** 动态部分只匹配一段，不能跨命名空间或把同名子树全部算作已用。 */
export function checkTranslations(files, keys, native = []) {
  const problems = []
  const available = new Set(keys.map(plural))
  // 问号结尾的是可能用到的，没有这个键也不算漏
  const maybe = [...native].filter((key) => key.endsWith('?')).map((key) => key.slice(0, -1))
  const sure = [...native].filter((key) => !key.endsWith('?'))
  const used = new Set([...sure, ...maybe])
  for (const key of sure) if (!available.has(key)) problems.push(`原生代码缺少翻译 ${key}`)
  for (const [file, text] of files) {
    if (!/useTranslation|TFunction/.test(text)) continue
    collect(parseSync(file, text).program, (name) => {
      if (!name.includes('*')) {
        if (!available.has(name)) problems.push(`${file} 缺少翻译 ${name}`)
        used.add(name)
        return
      }
      const parts = name.split('*').map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      const pattern = new RegExp(`^${parts.join('[^.:]+')}$`)
      const matches = [...available].filter((k) => pattern.test(k))
      if (!matches.length) problems.push(`${file} 没有符合 ${name} 的翻译`)
      for (const key of matches) used.add(key)
    })
  }
  for (const key of available) if (!used.has(key) && !/^pos:(tag|form)\./.test(key)) problems.push(`${key} 没有地方用到`)
  return problems
}

/** 词性、变形、重音的叫法，每种母语一份，要一样全 */
export function checkTerms({ 'zh-Hans': base, ...others }, holes) {
  const problems = []
  for (const [lang, entries] of Object.entries(others)) {
    const mine = new Map(entries)
    for (const [key, text] of base) {
      const other = mine.get(key)
      if (!other) problems.push(`terms/${lang}.json 少了 ${key}`)
      else if (holes(other) !== holes(text)) problems.push(`terms/${lang}.json 的 ${key} 占位符和中文不一样`)
      mine.delete(key)
    }
    for (const key of mine.keys()) problems.push(`terms/${lang}.json 多了 ${key}`)
    if (lang === 'en')
      for (const [key, text] of entries) if (/[\u3040-\u30ff\u4e00-\u9fff]/.test(text)) problems.push(`terms/en.json 的 ${key} 不是英语：${text}`)
  }
  return problems
}
