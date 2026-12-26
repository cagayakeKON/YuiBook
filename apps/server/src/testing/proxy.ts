import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { setTimeout as wait } from 'node:timers/promises'
import { serve } from '@hono/node-server'
import type { Server } from './device.ts'

// YUI_TEST_CADDY 指向本机的 Caddy 2。仅监听回环地址，测试退出后关闭。
export async function postMcp(server: Server, init: RequestInit) {
  const exe = process.env.YUI_TEST_CADDY
  if (!exe) return server.app.request('https://yui.test/mcp', init)
  const local = '127.0.0.1'
  const port = createServer().listen(0, local)
  await once(port, 'listening')
  const address = port.address()
  port.close()
  if (!address || typeof address === 'string') throw new Error('未分配端口')
  const base = `http://${local}:${address.port}`
  const backend = serve({ fetch: server.app.fetch, port: 0, hostname: local })
  await once(backend, 'listening')
  const info = backend.address()
  if (!info || typeof info === 'string') throw new Error('后端未启动')
  const child = spawn(exe, ['run', '--config', '-', '--adapter', 'caddyfile'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
  let failure: Error | undefined
  child.on('error', (e) => {
    failure = e
  })
  child.stdin.end(`{
 admin off
 auto_https off
 persist_config off
}
${base} {
 bind ${local}
 reverse_proxy ${local}:${info.port}
}`)
  try {
    for (let i = 0; i < 100; i++) {
      if (failure) throw failure
      if (child.exitCode !== null) throw new Error('Caddy 未启动')
      const health = await fetch(`${base}/api/health`).catch(() => null)
      if (health?.ok) {
        const reply = await fetch(`${base}/mcp`, init)
        return new Response(await reply.arrayBuffer(), { status: reply.status, headers: reply.headers })
      }
      await wait(50)
    }
    throw new Error('等待代理超时')
  } finally {
    child.kill()
    backend.close()
  }
}
