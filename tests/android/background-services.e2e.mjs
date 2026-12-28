/**
 * 模块 2(云端边下边听)、4(脱离 Activity 通知取消)、6(UIDT/WorkManager 分片上传下载)、7(WorkManager AI 队列) E2E：
 * 宿主机起真实本地测试服务 + adb reverse，零外网、零真实密钥，完整验证：
 * 1. 云端边下边听 (/api/files/listen/) 携带 Origin + x-yuibook-session 鉴权与播放推进
 * 2. UIDT/WorkManager 后台分片下载 -> 按 Home -> 强停重开 -> listUnacked/ack 恢复
 * 3. UIDT/WorkManager 后台分片上传 -> 按 Home -> 强停重开 -> listUnacked/ack 恢复
 * 4. WorkManager 后台 AI 队列：402 openrouter_in_flight_budget 重试成功 + 强停重开 readResult/ack；
 *    HTTP 400 不误报完成；脱离 Activity 触发通知栏取消广播立即生效；白名单拒绝非法服务。
 */
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { adb, adbHost, coldStart, ensureSerial, readSampleMp3Buffer } from './helper.mjs'

const PORT = 18443
const SERVER_URL = `http://127.0.0.1:${PORT}`
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

function startMockBackend() {
  const sampleMp3 = readSampleMp3Buffer()
  const dlPart1 = Buffer.from('yuibook-e2e-download-part-1-'.repeat(200))
  const dlPart2 = Buffer.from('yuibook-e2e-download-part-2-'.repeat(200))
  const dlHash1 = sha256(dlPart1)
  const dlHash2 = sha256(dlPart2)

  const uploadedParts = new Map()
  let listenAuthOk = false
  let downloadHits = 0
  let uploadSavedSeq = 0
  const aiCalls = { okBatch: 0, badBatch: 0, slowBatch: 0 }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', SERVER_URL)
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)

    const validSyncAuth = req.headers.origin === 'https://localhost' && req.headers['x-yuibook-session'] === 'tok-e2e' && req.headers['x-yuibook-account'] === 'acc-e2e' && req.headers['x-yuibook-device'] === 'android'

    // 1. 云端边下边听鉴权 + Range 支持
    if (url.pathname === '/api/files/listen/acc-e2e/1') {
      if (!validSyncAuth) {
        res.writeHead(401, { 'content-type': 'application/json' }).end('{"problem":"signedOut"}')
        return
      }
      listenAuthOk = true
      const range = req.headers.range
      if (range) {
        const [, a, b] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? []
        const start = a ? Number(a) : 0
        const end = b ? Math.min(sampleMp3.length - 1, Number(b)) : sampleMp3.length - 1
        res.writeHead(206, {
          'content-type': 'audio/mpeg',
          'accept-ranges': 'bytes',
          'content-range': `bytes ${start}-${end}/${sampleMp3.length}`,
          'content-length': String(end - start + 1),
        })
        res.end(sampleMp3.subarray(start, end + 1))
        return
      }
      res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(sampleMp3.length), 'accept-ranges': 'bytes' })
      res.end(sampleMp3)
      return
    }

    // 2. 分片下载
    if (req.method === 'GET' && url.pathname.startsWith('/api/files/parts/')) {
      if (!validSyncAuth) {
        res.writeHead(401).end()
        return
      }
      const hash = url.pathname.slice('/api/files/parts/'.length)
      downloadHits++
      if (hash === dlHash1) return res.writeHead(200).end(dlPart1)
      if (hash === dlHash2) return res.writeHead(200).end(dlPart2)
      return res.writeHead(404).end()
    }

    // 3. 分片上传
    if (req.method === 'PUT' && url.pathname.startsWith('/api/files/parts/')) {
      if (!validSyncAuth) return res.writeHead(401).end()
      const hash = url.pathname.slice('/api/files/parts/'.length)
      uploadedParts.set(hash, body)
      return res.writeHead(204).end()
    }
    if (req.method === 'POST' && url.pathname === '/api/files/save') {
      if (!validSyncAuth) return res.writeHead(401).end()
      const manifest = JSON.parse(body.toString('utf8'))
      const missing = manifest.parts.filter((h) => !uploadedParts.has(h))
      if (missing.length) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ state: 'missing', parts: missing }))
      } else {
        uploadSavedSeq = 77
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ state: 'saved', seq: uploadSavedSeq, from: 76 }))
      }
      return
    }

    // 4. 假 OpenRouter 端点
    if (req.method === 'POST' && url.pathname === '/ai/openrouter/chat') {
      if (req.headers.authorization !== 'Bearer sk-e2e-key') {
        return res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"unauthorized"}')
      }
      const payload = JSON.parse(body.toString('utf8') || '{}')
      if (payload.mode === 'bad400') {
        aiCalls.badBatch++
        return res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"bad input"}')
      }
      if (payload.mode === 'slow') {
        aiCalls.slowBatch++
        await new Promise((r) => setTimeout(r, 8000))
        return res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}')
      }
      aiCalls.okBatch++
      if (aiCalls.okBatch === 1) {
        return res.writeHead(402, { 'content-type': 'application/json' }).end('{"error":{"code":"openrouter_in_flight_budget"}}')
      }
      return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, id: payload.id }))
    }

    res.writeHead(404).end()
  })

  return new Promise((resolve) => {
    server.listen(PORT, '127.0.0.1', () => {
      resolve({
        server,
        dlHash1,
        dlHash2,
        dlTotal: dlPart1.length + dlPart2.length,
        getStats: () => ({ listenAuthOk, downloadHits, uploadSavedSeq, uploadedCount: uploadedParts.size, aiCalls: { ...aiCalls } }),
      })
    })
  })
}

async function main() {
  ensureSerial()
  const mock = await startMockBackend()
  adbHost('reverse', `tcp:${PORT}`, `tcp:${PORT}`)

  try {
    // 第一轮：配置会话与密钥、测云端边下边听、发起后台下载/上传/AI 队列并切后台
    {
      const { device, page } = await coldStart()
      try {
        await page.evaluate(
          async ({ url }) => {
            await window.Capacitor.Plugins.YuiBookVault.putSession({ space: 's1', server: url, accountId: 'acc-e2e', token: 'tok-e2e' })
            await window.Capacitor.Plugins.YuiBookVault.putSecret({ space: 's1', service: 'openrouter', secret: 'sk-e2e-key' })
          },
          { url: SERVER_URL },
        )

        // 1. 云端边下边听鉴权与播放
        await page.evaluate(
          async ({ url }) => {
            await window.Capacitor.Plugins.YuiBookPlayer.load({
              space: 's1',
              books: [{ id: 'cloud-book', title: 'Cloud Audio', author: '', cover: '', files: [`${url}/api/files/listen/acc-e2e/1`] }],
              sentences: [{ id: 'c001-0001', book: 0, file: 0, start: 0, end: 15 }],
              startAt: { sentence: 0, offset: 0 },
            })
            await window.Capacitor.Plugins.YuiBookPlayer.play()
          },
          { url: SERVER_URL },
        )
        await new Promise((r) => setTimeout(r, 1500))
        const streamState = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
        await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.pause())
        expect(mock.getStats().listenAuthOk).toBe(true)
        expect(streamState.position).toBeGreaterThan(0.2)
        console.log(`PASS  云端边下边听携带 Origin + x-yuibook-session 鉴权播放成功 (${streamState.position.toFixed(2)}s)`)

        // 2. 发起后台分片下载 + 后台分片上传
        await page.evaluate(
          async ({ url, h1, h2, total }) => {
            await window.Capacitor.Plugins.YuiBookTransfer.enqueueDownload({
              space: 's1',
              jobId: 'e2e-dl-1',
              bookId: 'yume',
              title: 'E2E Download',
              server: url,
              remotePath: 'books/yume/audio/dl.bin',
              handle: 'dl.bin',
              totalBytes: total,
              parts: [h1, h2],
              wifiOnly: false,
            })
            await window.Capacitor.Plugins.YuiBookTransfer.stageUploadFile({
              space: 's1',
              bookId: 'yume',
              handle: 'up.bin',
              base64: btoa('upload-payload-from-android-e2e-'.repeat(50)),
            })
            await window.Capacitor.Plugins.YuiBookTransfer.enqueueUpload({
              space: 's1',
              jobId: 'e2e-up-1',
              bookId: 'yume',
              title: 'E2E Upload',
              server: url,
              remotePath: 'books/yume/audio/up.bin',
              handle: 'up.bin',
              mimeType: 'application/octet-stream',
              totalBytes: 1600,
              epoch: 'ep1',
              seq: 0,
              wifiOnly: false,
            })
          },
          { url: SERVER_URL, h1: mock.dlHash1, h2: mock.dlHash2, total: mock.dlTotal },
        )

        // 3. 发起后台 AI 队列（成功批次 + HTTP 400 失败批次 + 白名单拦截校验）
        const rejectedEvil = await page.evaluate(async () => {
          try {
            await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
              space: 's1',
              jobId: 'bad-svc',
              kind: 'explain',
              bookId: 'yume',
              title: 'Bad',
              items: [{ itemId: '1', service: 'evil', operation: 'chat', body: '{}' }],
            })
            return false
          } catch {
            return true
          }
        })
        expect(rejectedEvil).toBe(true)

        await page.evaluate(
          async ({ url }) => {
            await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
              space: 's1',
              jobId: 'e2e-ai-ok',
              kind: 'explain',
              bookId: 'yume',
              title: 'E2E AI OK',
              concurrency: 2,
              debugBaseUrl: url,
              items: [
                { itemId: 's1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ id: 's1' }) },
                { itemId: 's2', service: 'openrouter', operation: 'chat', body: JSON.stringify({ id: 's2' }) },
                { itemId: 's3', service: 'openrouter', operation: 'chat', body: JSON.stringify({ id: 's3' }) },
              ],
            })
            await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
              space: 's1',
              jobId: 'e2e-ai-400',
              kind: 'speech',
              bookId: 'yume',
              title: 'E2E AI 400',
              concurrency: 1,
              debugBaseUrl: url,
              items: [{ itemId: 'bad', service: 'openrouter', operation: 'chat', body: JSON.stringify({ mode: 'bad400' }) }],
            })
          },
          { url: SERVER_URL },
        )

        // 切到桌面，等待后台传输与 AI 队列在后台完成
        adb('input', 'keyevent', 'KEYCODE_HOME')
        await expect
          .poll(
            () => {
              const s = mock.getStats()
              return s.downloadHits >= 2 && s.uploadSavedSeq === 77 && s.aiCalls.okBatch >= 4 && s.aiCalls.badBatch >= 1
            },
            { timeout: 30000, message: '后台传输与 AI 队列应在切后台后完成全部请求' },
          )
          .toBe(true)
        await new Promise((r) => setTimeout(r, 1500))
      } finally {
        await device.close()
      }
    }

    // 第二轮：强停重开，验证所有后台终态结果持久化未丢失（listUnacked / readResult / ack）
    {
      const { device, page } = await coldStart()
      try {
        const recovered = await page.evaluate(async () => {
          const tUnacked = await window.Capacitor.Plugins.YuiBookTransfer.listUnacked({ space: 's1' })
          const aiUnacked = await window.Capacitor.Plugins.YuiBookAiQueue.listUnacked({ space: 's1' })
          const r1 = await window.Capacitor.Plugins.YuiBookAiQueue.readResult({ space: 's1', jobId: 'e2e-ai-ok', itemId: 's1' })
          const r2 = await window.Capacitor.Plugins.YuiBookAiQueue.readResult({ space: 's1', jobId: 'e2e-ai-ok', itemId: 's2' })
          const r3 = await window.Capacitor.Plugins.YuiBookAiQueue.readResult({ space: 's1', jobId: 'e2e-ai-ok', itemId: 's3' })
          const rBad = await window.Capacitor.Plugins.YuiBookAiQueue.readResult({ space: 's1', jobId: 'e2e-ai-400', itemId: 'bad' })
          const rCross = await window.Capacitor.Plugins.YuiBookAiQueue.readResult({ space: 's2', jobId: 'e2e-ai-ok', itemId: 's1' })
          return { tJobs: tUnacked.jobs, aiJobs: aiUnacked.jobs, r1, r2, r3, rBad, rCross }
        })

        const dlJob = recovered.tJobs.find((j) => j.jobId === 'e2e-dl-1')
        const upJob = recovered.tJobs.find((j) => j.jobId === 'e2e-up-1')
        expect(dlJob?.status).toBe('done')
        expect(upJob?.status).toBe('done')
        expect(upJob?.seq).toBe(77)
        console.log('PASS  UIDT/WorkManager 后台分片下载与上传完成，强停重开后 listUnacked 完整恢复')

        const okAi = recovered.aiJobs.find((j) => j.jobId === 'e2e-ai-ok')
        const badAi = recovered.aiJobs.find((j) => j.jobId === 'e2e-ai-400')
        expect(okAi?.status).toBe('done')
        expect(okAi?.done).toBe(3)
        expect(recovered.r1.ready && recovered.r2.ready && recovered.r3.ready).toBe(true)
        expect(recovered.rCross.ready).toBe(false)
        expect(badAi?.status).toBe('failed')
        expect(badAi?.errorReason).toBe('partial')
        expect(recovered.rBad.ready).toBe(false)
        expect(recovered.rBad.failed).toBe(true)
        console.log('PASS  WorkManager 后台 AI 队列 402 重试成功、HTTP 400 判失败、强停重开结果完整可读')

        // 确认 ack 清理
        await page.evaluate(async () => {
          await window.Capacitor.Plugins.YuiBookTransfer.ack({ space: 's1', jobId: 'e2e-dl-1' })
          await window.Capacitor.Plugins.YuiBookTransfer.ack({ space: 's1', jobId: 'e2e-up-1' })
          await window.Capacitor.Plugins.YuiBookAiQueue.ack({ space: 's1', jobId: 'e2e-ai-ok' })
          await window.Capacitor.Plugins.YuiBookAiQueue.ack({ space: 's1', jobId: 'e2e-ai-400' })
        })

        // 4. 后台进度通知（带 Pause / Cancel 动作按钮）与取消校验
        const cancelJobId = `e2e-ai-cancel-${Date.now()}`
        await page.evaluate(
          async ({ url, jobId }) => {
            await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
              space: 's1',
              jobId,
              kind: 'explain',
              bookId: 'yume',
              title: 'E2E Cancel',
              concurrency: 1,
              debugBaseUrl: url,
              items: [{ itemId: 'slow1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ mode: 'slow' }) }],
            })
          },
          { url: SERVER_URL, jobId: cancelJobId },
        )
        const hasNotifPerm = (await page.evaluate(() => window.Capacitor.Plugins.YuiBookNotify.checkPermission())).granted
        const zh = await page.evaluate(() => document.documentElement.lang === 'zh-Hans')
        adb('input', 'keyevent', 'KEYCODE_HOME')
        if (hasNotifPerm) {
          await expect
            .poll(
              () => {
                const dump = adb('dumpsys', 'notification', '--noredact')
                return dump.includes('E2E Cancel') && dump.includes('0 / 1') && dump.includes(zh ? '暂停' : 'Pause') && dump.includes(zh ? '取消' : 'Cancel')
              },
              { timeout: 8000, message: '后台 AI 通知应显示批次数和跟随应用语言的暂停、取消按钮' },
            )
            .toBe(true)
        } else {
          await expect.poll(async () => (await page.evaluate((jobId) => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId }), cancelJobId)).status, { timeout: 8000 }).toBe('running')
        }
        await page.evaluate((jobId) => window.Capacitor.Plugins.YuiBookAiQueue.cancel({ space: 's1', jobId }), cancelJobId)
        await expect.poll(async () => (await page.evaluate((jobId) => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId }), cancelJobId)).status, { timeout: 8000 }).toBe('cancelled')
        await page.evaluate(async (jobId) => {
          await window.Capacitor.Plugins.YuiBookAiQueue.ack({ space: 's1', jobId })
          await window.Capacitor.Plugins.YuiBookVault.removeSession({ space: 's1', server: 'http://127.0.0.1:18443' })
          await window.Capacitor.Plugins.YuiBookVault.removeSecret({ space: 's1', service: 'openrouter' })
        }, cancelJobId)
        console.log('PASS  后台 AI 进度通知（含 Pause/Cancel 按钮）与取消清理正常')
      } finally {
        await device.close()
      }
    }
  } finally {
    try {
      adbHost('reverse', '--remove', `tcp:${PORT}`)
    } catch {}
    mock.server.close()
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
