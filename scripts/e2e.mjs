/**
 * pnpm e2e：先打包，再用打包好的应用跑完整操作。
 * 只跑 iPad 横屏和手机；加 --all 再跑五种尺寸的画面检查。
 * 其余的参数直接交给 Playwright，例如 pnpm e2e reader.spec.ts --project=phone。
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const args = process.argv.slice(2)
const rest = args.filter((a) => a !== '--all' && a !== '--no-build')
const run = (line, cwd = root) => spawnSync(line, { cwd, shell: true, stdio: 'inherit' }).status ?? 1

if (!args.includes('--no-build') && run('pnpm build')) process.exit(1)
const projects = args.includes('--all') || rest.some((a) => a.startsWith('--project')) ? [] : ['--project=ipad', '--project=phone']
process.exit(run(`pnpm exec playwright test ${[...projects, ...rest].join(' ')}`, `${root}/tests`))
