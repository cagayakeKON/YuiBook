import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, posix, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

// 使用网页已有的 Vite 解析 TS 和 TSX，保留类型导入和重导出的区别。
const { parseSync } = createRequire(new URL('../apps/web/package.json', import.meta.url))('vite')

export { parseSync }

const root = fileURLToPath(new URL('..', import.meta.url))
const engine = 'apps/web/src/engine/'
const packages = new Map()
for (const name of readdirSync(join(root, 'packages'))) {
  const folder = `packages/${name}`
  const pkg = JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8'))
  for (const [key, path] of Object.entries(pkg.exports)) packages.set(pkg.name + key.slice(1), posix.join(folder, path))
}

export function sources() {
  const files = new Map()
  const roots = new Set(['apps/web/src', 'apps/server/src', ...Array.from(packages.values(), posix.dirname)])
  for (const folder of roots) {
    const directory = join(root, folder)
    const recursive = folder.endsWith('/src')
    for (const item of readdirSync(directory, { withFileTypes: true, recursive })) {
      if (!item.isFile() || !/\.tsx?$/.test(item.name) || /(?:\.test|\.d)\.tsx?$/.test(item.name)) continue
      const path = join(item.parentPath, item.name)
      const name = relative(root, path).replaceAll('\\', '/')
      if (!name.includes('/testing/')) files.set(name, readFileSync(path, 'utf8'))
    }
  }
  return files
}

function restricted(file, path, exported) {
  if (path === 'apps/web/src/platform/web/vault.ts') return file !== `${engine}keys.ts` && file !== 'apps/web/src/platform/web/sessionStore.ts'
  if (path === 'apps/web/src/platform/web/sessionStore.ts') return file !== 'apps/web/src/main.tsx'
  if (path === 'apps/web/src/data/sync/session.ts')
    return (
      file !== 'apps/web/src/main.tsx' &&
      !['sync/server.ts', 'sync/index.ts', 'sync/sessionBell.ts', 'account.ts', 'connection.ts'].includes(file.replace('apps/web/src/data/', ''))
    )
  if (path === `${engine}keys.ts`) return !file.startsWith(`${engine}openrouter/`) && !file.startsWith(`${engine}deepgram/`)
  if (path === `${engine}openrouter/key.ts`) return !file.startsWith(`${engine}openrouter/`) || exported === 'secret' || exported === '*'
  return false
}

/** 动态导入也要检查密钥边界，但不会造成静态初始化循环。 */
export function checkImports(files) {
  const problems = new Set()
  const graph = new Map()
  for (const [file, text] of files) {
    const edges = new Set()
    graph.set(file, edges)
    const add = (name, lazy = false, exported) => {
      const base = name.startsWith('.') ? posix.join(posix.dirname(file), name.split('?')[0]) : packages.get(name)
      if (!base) return
      const path = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((candidate) => files.has(candidate)) ?? base
      if (restricted(file, path, exported)) problems.add(`${file} 不能直接引用或公开密钥模块 ${path}`)
      if (!lazy && files.has(path)) edges.add(path)
    }
    const { module } = parseSync(file, text)
    for (const { moduleRequest, entries } of module.staticImports) if (!entries.length || entries.some((e) => !e.isType)) add(moduleRequest.value)
    for (const { entries } of module.staticExports) {
      for (const e of entries) if (!e.isType && e.moduleRequest) add(e.moduleRequest.value, false, e.importName.name ?? '*')
    }
    for (const { moduleRequest } of module.dynamicImports) {
      const source = text.slice(moduleRequest.start, moduleRequest.end)
      if (/^['"`].*['"`]$/.test(source)) add(source.slice(1, -1), true)
    }
  }
  const visited = new Set()
  const stack = []
  function visit(file) {
    const start = stack.indexOf(file)
    if (start !== -1) problems.add(`循环引用：${[...stack.slice(start), file].join(' → ')}`)
    if (visited.has(file)) return
    visited.add(file)
    stack.push(file)
    for (const next of graph.get(file)) visit(next)
    stack.pop()
  }
  for (const file of graph.keys()) visit(file)
  return [...problems]
}
