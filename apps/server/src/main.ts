import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { serve } from '@hono/node-server'
import { createApp } from './app.ts'
import { readConfig } from './config.ts'
import { openDb } from './db/index.ts'
import { scheduleSweeps } from './sync/files.ts'

const config = readConfig(process.env)
mkdirSync(config.data, { recursive: true })
const db = openDb(join(config.data, 'yuibook.db'))
const { app, files, apps, changes } = await createApp(db, config)
const sweeps = [changes.sweep, apps.sweep, files.sweep].map((sweep) => scheduleSweeps(sweep, true))
const server = serve({ fetch: app.fetch, port: config.port }, () => console.log(`同步服务已启动，监听端口 ${config.port}，应用地址：${config.url}`))

const stop = () => {
  for (const stopSweep of sweeps) stopSweep()
  server.close(() => {
    db.close()
    process.exit(0)
  })
  // 设备的通知连接一直开着，等正在做的做完就断开它们
  setTimeout(() => 'closeAllConnections' in server && server.closeAllConnections(), 500).unref()
  setTimeout(() => process.exit(0), 3000).unref()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
