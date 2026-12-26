/**
 * pnpm e2e：先打包，再用打包好的应用跑完整操作。
 * 只跑 iPad 横屏、手机和电脑宽屏；加 --all 再跑六种尺寸的画面检查。
 * 其余的参数直接交给 Playwright，例如 pnpm e2e reader.spec.ts --project=phone。
 * 加 --servers 改跑换同步服务器的测试：将同一份网页打包到独立目录，配置在 tests/servers.config.ts。
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const rest = args.filter((a) => !['--all', '--no-build', '--servers'].includes(a))
const run = (line, cwd = root) => spawnSync(line, { cwd, shell: true, stdio: 'inherit' }).status ?? 1

if (args.includes('--servers')) {
  const { SERVERS_DIST } = await import('../tests/fakes/hosts.ts')
  if (!args.includes('--no-build') && (run('pnpm dict') || run(`pnpm --filter @yuibook/web exec vite build --emptyOutDir --outDir "${SERVERS_DIST}"`))) process.exit(1)
  process.exit(run(`pnpm exec playwright test --config servers.config.ts ${rest.join(' ')}`, `${root}/tests`))
}

if (!args.includes('--no-build') && run('pnpm build')) process.exit(1)
const projects = args.includes('--all') || rest.some((a) => a.startsWith('--project')) ? [] : ['--project=ipad', '--project=phone', '--project=desktop']
process.exit(run(`pnpm exec playwright test ${[...projects, ...rest].join(' ')}`, `${root}/tests`))
