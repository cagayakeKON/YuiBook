/** pnpm dev：同时打开应用（5180）和同步服务（5182）。服务停了不影响应用；应用关了，服务也关 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { startServer } from './server.mjs'

const server = startServer()
const web = spawn('pnpm --filter @yuibook/web dev', { cwd: fileURLToPath(new URL('..', import.meta.url)), shell: true, stdio: 'inherit' })
web.on('exit', (code) => {
  server.kill()
  process.exit(code ?? 0)
})
