/**
 * pnpm e2e：先打包，再用打包好的应用跑完整操作。
 * 只跑 iPad 横屏和手机；加 --all 再跑六种尺寸的画面检查。
 * 其余的参数直接交给 Playwright，例如 pnpm e2e reader.spec.ts --project=phone。
 * 加 --servers 改跑换同步服务器的测试：另外打包一份写明能连哪几台的，配置在 tests/servers.config.ts。
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const rest = args.filter((a) => !['--all', '--no-build', '--servers'].includes(a))
const run = (line, cwd = root, env = {}) => spawnSync(line, { cwd, shell: true, stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1

if (args.includes('--servers')) {
  const { LISTED, SERVERS_DIST } = await import('../tests/fakes/hosts.ts')
  if (!args.includes('--no-build') && (run('pnpm dict') || run(`pnpm --filter @yuibook/web exec vite build --emptyOutDir --outDir "${SERVERS_DIST}"`, root, { YUIBOOK_SYNC_SERVERS: LISTED.join(',') }))) process.exit(1)
  process.exit(run(`pnpm exec playwright test --config servers.config.ts ${rest.join(' ')}`, `${root}/tests`))
}

if (!args.includes('--no-build') && run('pnpm build')) process.exit(1)
const projects = args.includes('--all') || rest.some((a) => a.startsWith('--project')) ? [] : ['--project=ipad', '--project=phone']
process.exit(run(`pnpm exec playwright test ${[...projects, ...rest].join(' ')}`, `${root}/tests`))
