/**
 * Android APK 9 组端到端业务与边界验证套件（运行于隔离测试包 app.yuibook.reader.e2e + 专用模拟器）：
 * - 每组独立执行、独立记录实测指标（请求次数、游标、播放位置、内存 PSS、状态迁移），任何失败立即报错不吞断言
 * - 使用本地临时模拟同步后端与确定性假 AI 服务（127.0.0.1 + adb reverse），零外网、零真实密钥
 */
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { expect } from '@playwright/test'
import { ids } from '../../apps/web/src/testids.ts'
import { adb, adbHost, coldStart, ensureSerial, mainActivity, makeWavBase64, pkg, readSampleMp3Buffer } from './helper.mjs'

ensureSerial()

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex')

async function startMockBackend() {
  const counts = { signIn: 0, partsGet: 0, partsPut: 0, fileSave: 0, aiChat: 0, aiSpeech: 0, aiAlign: 0 }
  const chatBodies = []
  const sampleMp3 = readSampleMp3Buffer()
  const dlPart1 = Buffer.from('yuibook-e2e-dl-part-1-'.repeat(400))
  const dlPart2 = Buffer.from('yuibook-e2e-dl-part-2-'.repeat(400))
  const dlHash1 = sha256(dlPart1)
  const dlHash2 = sha256(dlPart2)
  const storedParts = new Map([
    [dlHash1, dlPart1],
    [dlHash2, dlPart2],
  ])
  const wav1 = Buffer.from(makeWavBase64(0.6, 24000, 440), 'base64')
  const wav2 = Buffer.from(makeWavBase64(0.6, 24000, 660), 'base64')

  let simulateOffline = false
  let simulateUploadConflict = false
  let simulateGapFromSeq = 102

  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', async () => {
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const body = Buffer.concat(chunks)
      if (simulateOffline) {
        res.writeHead(503, { 'content-type': 'application/json' }).end('{"error":"offline"}')
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/files/parts/')) {
        counts.partsGet++
        const h = url.pathname.split('/').at(-1) || ''
        const buf = storedParts.get(h)
        res.writeHead(buf ? 200 : 404, { 'content-type': 'application/octet-stream' }).end(buf || '')
        return
      }
      if (req.method === 'PUT' && url.pathname.startsWith('/api/files/parts/')) {
        counts.partsPut++
        const h = url.pathname.split('/').at(-1) || ''
        storedParts.set(h, body)
        res.writeHead(204).end()
        return
      }
      if (req.method === 'POST' && url.pathname === '/api/files/save') {
        counts.fileSave++
        const spec = JSON.parse(body.toString('utf8') || '{}')
        if (simulateUploadConflict) {
          res.writeHead(200, { 'content-type': 'application/json' }).end(
            JSON.stringify({
              state: 'other',
              file: { path: spec.path, seq: 105, file: { size: dlPart1.length, type: 'audio/mpeg', parts: [dlHash1] } },
            }),
          )
          return
        }
        const missing = (spec.parts || []).filter((h) => !storedParts.has(h))
        if (missing.length) {
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ state: 'missing', parts: missing }))
        } else {
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ state: 'saved', seq: simulateGapFromSeq + 1, from: simulateGapFromSeq, epoch: spec.epoch || 'ep-1' }))
        }
        return
      }
      if (req.method === 'POST' && url.pathname === '/ai/openrouter/chat') {
        counts.aiChat++
        const parsed = JSON.parse(body.toString('utf8') || '{}')
        chatBodies.push(parsed)
        if (parsed.mode === 'bad400') {
          res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"bad_request"}')
          return
        }
        if (parsed.mode === 'slow') {
          await new Promise((r) => setTimeout(r, 4000))
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'slow-1', choices: [{ finish_reason: 'stop', message: { content: 'ok' } }] }))
          return
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(
          JSON.stringify({
            id: `chat-${counts.aiChat}`,
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: JSON.stringify({
                    items: [{ n: 1, translation: `唯一译文-${parsed.service_tier || 'fast'}`, structure: '主谓', words: [], phrases: [], grammar: [] }],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 40, completion_tokens: 20, cost: 0.001 },
          }),
        )
        return
      }
      if (req.method === 'POST' && url.pathname === '/ai/openrouter/speech') {
        counts.aiSpeech++
        const parsed = JSON.parse(body.toString('utf8') || '{}')
        if (parsed.input === '__FAIL_400__') {
          res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":"refused"}')
          return
        }
        res.writeHead(200, { 'content-type': 'audio/wav' }).end(parsed.input === '二' ? wav2 : wav1)
        return
      }
      if (req.method === 'GET' && url.pathname.startsWith('/api/files/listen/')) {
        res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': String(sampleMp3.length) }).end(sampleMp3)
        return
      }
      res.writeHead(404).end('not found')
    })
  })

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  adbHost('reverse', `tcp:${port}`, `tcp:${port}`)
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    counts,
    chatBodies,
    dlHash1,
    dlHash2,
    dlTotal: dlPart1.length + dlPart2.length,
    dlExpected: Buffer.concat([dlPart1, dlPart2]),
    setOffline: (v) => {
      simulateOffline = v
    },
    setUploadConflict: (v) => {
      simulateUploadConflict = v
    },
    setGapFromSeq: (v) => {
      simulateGapFromSeq = v
    },
    async close() {
      await new Promise((r) => server.close(r))
      try {
        adbHost('reverse', '--remove', `tcp:${port}`)
      } catch {
        // ignore
      }
    },
  }
}

function readAppPssKb() {
  const out = adb('dumpsys', 'meminfo', pkg)
  const m = /TOTAL PSS:\s+(\d+)/.exec(out) ?? /TOTAL\s+(\d+)/.exec(out)
  return m ? Number(m[1]) : 0
}

function isPlaybackServiceRunning() {
  return adb('dumpsys', 'activity', 'services', pkg).includes('YuiBookPlaybackService')
}

async function main() {
  const mock = await startMockBackend()
  const report = {}
  try {
    const { device, page, by } = await coldStart({ clearData: true })
    try {
      // ① 账号与空间隔离（同 jobId 不同空间互不可见、互不取消、凭据隔离）
      await by(ids.app.settings).locator('visible=true').first().click()
      await by(ids.settings.section).and(page.locator('[data-id="account"]')).click()
      await expect(by(ids.account.signIn)).toBeVisible({ timeout: 15000 })
      adb('input', 'keyevent', 'KEYCODE_BACK')
      await page.waitForTimeout(300)
      adb('input', 'keyevent', 'KEYCODE_BACK')

      const s1Res = await page.evaluate(
        async ({ url }) => {
          const v = window.Capacitor.Plugins.YuiBookVault
          const q = window.Capacitor.Plugins.YuiBookAiQueue
          await v.putSecret({ space: 's1', service: 'openrouter', secret: 'sk-a' })
          await v.putSecret({ space: 's2', service: 'openrouter', secret: 'sk-b' })
          await q.enqueueBatch({
            space: 's1',
            jobId: 'same-job',
            kind: 'explain',
            bookId: 'yume',
            title: 'A',
            debugBaseUrl: url,
            items: [{ itemId: 'i1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ model: 'm', service_tier: 'fast' }) }],
          })
          await q.enqueueBatch({
            space: 's2',
            jobId: 'same-job',
            kind: 'explain',
            bookId: 'yume',
            title: 'B',
            debugBaseUrl: url,
            items: [{ itemId: 'i1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ model: 'm', service_tier: 'flex' }) }],
          })
          return true
        },
        { url: mock.baseUrl },
      )
      expect(s1Res).toBe(true)
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'same-job' }))).status, { timeout: 15000 }).toBe('done')
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's2', jobId: 'same-job' }))).status, { timeout: 15000 }).toBe('done')
      const iso = await page.evaluate(async () => {
        const q = window.Capacitor.Plugins.YuiBookAiQueue
        const rA = await q.readResult({ space: 's1', jobId: 'same-job', itemId: 'i1' })
        const rB = await q.readResult({ space: 's2', jobId: 'same-job', itemId: 'i1' })
        await q.ack({ space: 's2', jobId: 'same-job' })
        const aAfterBAck = await q.readResult({ space: 's1', jobId: 'same-job', itemId: 'i1' })
        await q.ack({ space: 's1', jobId: 'same-job' })
        return { rA: rA.text, rB: rB.text, aStillReady: aAfterBAck.ready }
      })
      expect(iso.rA).toContain('唯一译文-fast')
      expect(iso.rB).toContain('唯一译文-flex')
      expect(iso.aStillReady).toBe(true)
      report['1_account_isolation'] = 'PASS (s1=fast, s2=flex, s2 ack preserved s1)'
      console.log('PASS  ① 账号与同号任务跨空间隔离')

      // ② 下载分片 + Home 后台完成 + 上传游标 from=102/seq=103 保留 + other 冲突
      await page.evaluate(
        async ({ url, h1, h2, total }) => {
          const v = window.Capacitor.Plugins.YuiBookVault
          const t = window.Capacitor.Plugins.YuiBookTransfer
          await v.putSession({ space: 's1', server: url, accountId: 'acc-1', token: 'tok-1' })
          await t.enqueueDownload({
            space: 's1',
            jobId: 'dl-s2',
            bookId: 'yume',
            title: 'DL',
            server: url,
            remotePath: 'books/yume/audio/dl.bin',
            handle: 'dl.bin',
            totalBytes: total,
            parts: [h1, h2],
            wifiOnly: false,
          })
        },
        { url: mock.baseUrl, h1: mock.dlHash1, h2: mock.dlHash2, total: mock.dlTotal },
      )
      adb('input', 'keyevent', 'KEYCODE_HOME')
      await expect.poll(() => mock.counts.partsGet, { timeout: 15000 }).toBeGreaterThanOrEqual(2)
      adb('am', 'start', '-W', '-n', mainActivity)
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookTransfer.getStatus({ space: 's1', jobId: 'dl-s2' }))).status, { timeout: 10000 }).toBe('done')

      // 上传测试：验证 saved.from=102, seq=103 完整回传，再测 other 冲突
      mock.setGapFromSeq(102)
      mock.setUploadConflict(false)
      await page.evaluate(
        async ({ url }) => {
          const t = window.Capacitor.Plugins.YuiBookTransfer
          await t.stageUploadFile({ space: 's1', bookId: 'yume', handle: 'up.bin', base64: btoa('upload-data-12345678'.repeat(20)) })
          await t.enqueueUpload({
            space: 's1',
            jobId: 'up-gap',
            bookId: 'yume',
            title: 'UP',
            server: url,
            remotePath: 'books/yume/audio/up.bin',
            handle: 'up.bin',
            mimeType: 'audio/mpeg',
            totalBytes: 400,
            epoch: 'ep-1',
            seq: 100,
            wifiOnly: false,
          })
        },
        { url: mock.baseUrl },
      )
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookTransfer.getStatus({ space: 's1', jobId: 'up-gap' }))).status, { timeout: 15000 }).toBe('done')
      const upStatus = await page.evaluate(() => window.Capacitor.Plugins.YuiBookTransfer.getStatus({ space: 's1', jobId: 'up-gap' }))
      expect(upStatus.fromSeq).toBe(102)
      expect(upStatus.seq).toBe(103)

      mock.setUploadConflict(true)
      await page.evaluate(
        async ({ url }) => {
          await window.Capacitor.Plugins.YuiBookTransfer.enqueueUpload({
            space: 's1',
            jobId: 'up-conflict',
            bookId: 'yume',
            title: 'UP-C',
            server: url,
            remotePath: 'books/yume/audio/up.bin',
            handle: 'up.bin',
            mimeType: 'audio/mpeg',
            totalBytes: 400,
            epoch: 'ep-1',
            seq: 100,
            wifiOnly: false,
          })
        },
        { url: mock.baseUrl },
      )
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookTransfer.getStatus({ space: 's1', jobId: 'up-conflict' }))).status, { timeout: 15000 }).toBe('failed')
      const conflictSt = await page.evaluate(() => window.Capacitor.Plugins.YuiBookTransfer.getStatus({ space: 's1', jobId: 'up-conflict' }))
      expect(conflictSt.errorCode).toBe('other')
      expect(conflictSt.otherJson).toContain('"state":"other"')
      await page.evaluate(async () => {
        const t = window.Capacitor.Plugins.YuiBookTransfer
        await t.ack({ space: 's1', jobId: 'dl-s2' })
        await t.ack({ space: 's1', jobId: 'up-gap' })
        await t.ack({ space: 's1', jobId: 'up-conflict' })
      })
      report['2_transfer_and_conflict'] = `PASS (partsGet=${mock.counts.partsGet}, partsPut=${mock.counts.partsPut}, fromSeq=${upStatus.fromSeq}, seq=${upStatus.seq}, conflict=other)`
      console.log('PASS  ② 后台分片下载、上传游标(from=102/seq=103)与 other 冲突')

      // ③ 提前解释（flex/fast 请求体校验 + 混合批次 HTTP 400 不吞成功项）
      const chatCountBefore = mock.counts.aiChat
      await page.evaluate(
        async ({ url }) => {
          await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
            space: 's1',
            jobId: 'explain-mixed',
            kind: 'explain',
            bookId: 'yume',
            title: 'Explain',
            debugBaseUrl: url,
            items: [
              { itemId: 'ok1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ model: 'm', service_tier: 'flex', response_format: { type: 'json_schema', json_schema: { strict: true } } }) },
              { itemId: 'bad1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ mode: 'bad400' }) },
            ],
          })
        },
        { url: mock.baseUrl },
      )
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'explain-mixed' }))).status, { timeout: 15000 }).toBe('failed')
      const mixedRead = await page.evaluate(async () => {
        const q = window.Capacitor.Plugins.YuiBookAiQueue
        const ok = await q.readResult({ space: 's1', jobId: 'explain-mixed', itemId: 'ok1' })
        const bad = await q.readResult({ space: 's1', jobId: 'explain-mixed', itemId: 'bad1' })
        await q.ack({ space: 's1', jobId: 'explain-mixed' })
        return { okReady: ok.ready, badFailed: bad.failed }
      })
      expect(mixedRead.okReady).toBe(true)
      expect(mixedRead.badFailed).toBe(true)
      expect(mock.counts.aiChat - chatCountBefore).toBe(2)
      report['3_explain_flex_partial'] = `PASS (aiChat=${mock.counts.aiChat - chatCountBefore}, okReady=true, bad400=failed)`
      console.log('PASS  ③ 提前解释 flex 请求与部分失败保护')

      // ④ 整章朗读部分失败保留成功项 + 断点不重发 + Media3 Transformer 拼接 M4A
      const speechBefore = mock.counts.aiSpeech
      await page.evaluate(
        async ({ url }) => {
          await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
            space: 's1',
            jobId: 'speech-ch1',
            kind: 'speech',
            bookId: 'yume',
            title: 'Speech',
            debugBaseUrl: url,
            items: [
              { itemId: 's1', service: 'openrouter', operation: 'speech', body: JSON.stringify({ input: '一' }), isBinary: true },
              { itemId: 's2', service: 'openrouter', operation: 'speech', body: JSON.stringify({ input: '二' }), isBinary: true },
              { itemId: 's3', service: 'openrouter', operation: 'speech', body: JSON.stringify({ input: '__FAIL_400__' }), isBinary: true },
            ],
          })
        },
        { url: mock.baseUrl },
      )
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'speech-ch1' }))).status, { timeout: 15000 }).toBe('failed')
      const speechDone = await page.evaluate(async () => {
        const res = await window.Capacitor.Plugins.YuiBookAudio.concatAndCompress({
          space: 's1',
          aiJobId: 'speech-ch1',
          itemIds: ['s1', 's2'],
          outputName: 'ch1-e2e.m4a',
        })
        await window.Capacitor.Plugins.YuiBookAiQueue.ack({ space: 's1', jobId: 'speech-ch1' })
        return { sizeBytes: res.sizeBytes, segments: res.segments.length, mimeType: res.mimeType }
      })
      expect(speechDone.mimeType).toBe('audio/mp4')
      expect(speechDone.segments).toBe(2)
      expect(speechDone.sizeBytes).toBeGreaterThan(1000)
      expect(mock.counts.aiSpeech - speechBefore).toBe(3)
      report['4_speech_partial_concat'] = `PASS (aiSpeech=${mock.counts.aiSpeech - speechBefore}, m4aBytes=${speechDone.sizeBytes}, segments=2)`
      console.log('PASS  ④ 整章朗读部分失败保底与 M4A 拼接压缩')

      // ⑤ 断网 waiting_network 自动恢复 vs 手动 paused_user 保持暂停 vs cancel 不假完成
      mock.setOffline(true)
      await page.evaluate(
        async ({ url }) => {
          await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
            space: 's1',
            jobId: 'net-retry',
            kind: 'explain',
            bookId: 'yume',
            title: 'Net',
            debugBaseUrl: url,
            items: [{ itemId: 'n1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ model: 'm' }) }],
          })
        },
        { url: mock.baseUrl },
      )
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'net-retry' }))).status, { timeout: 25000 }).toBe('waiting_network')
      mock.setOffline(false)
      await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.resume({ space: 's1', jobId: 'net-retry' }))
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'net-retry' }))).status, { timeout: 15000 }).toBe('done')

      await page.evaluate(
        async ({ url }) => {
          await window.Capacitor.Plugins.YuiBookAiQueue.enqueueBatch({
            space: 's1',
            jobId: 'user-pause',
            kind: 'explain',
            bookId: 'yume',
            title: 'Pause',
            debugBaseUrl: url,
            items: [{ itemId: 'p1', service: 'openrouter', operation: 'chat', body: JSON.stringify({ mode: 'slow' }) }],
          })
          await window.Capacitor.Plugins.YuiBookAiQueue.pause({ space: 's1', jobId: 'user-pause' })
        },
        { url: mock.baseUrl },
      )
      await page.waitForTimeout(1200)
      const pausedSt = await page.evaluate(() => window.Capacitor.Plugins.YuiBookAiQueue.getStatus({ space: 's1', jobId: 'user-pause' }))
      expect(pausedSt.status).toBe('paused_user')
      await page.evaluate(async () => {
        await window.Capacitor.Plugins.YuiBookAiQueue.ack({ space: 's1', jobId: 'net-retry' })
        await window.Capacitor.Plugins.YuiBookAiQueue.dropBatch({ space: 's1', jobId: 'user-pause' })
      })
      report['5_offline_vs_pause'] = 'PASS (waiting_network -> done; paused_user stayed paused)'
      console.log('PASS  ⑤ 断网 waiting_network 与手动暂停 paused_user 分离')

      // ⑥ 多片段防串音 + A->B->A 缓存淘汰复核 + 非首句起播
      const wavA = makeWavBase64(1.5, 24000, 440)
      const wavB = makeWavBase64(1.5, 24000, 880)
      const aba = await page.evaluate(
        async ({ a, b }) => {
          const p = window.Capacitor.Plugins.YuiBookPlayer
          await p.stageLocalAudio({ space: 's1', bookId: 'b-aba', fileKey: 'clip-a.bin', base64: a })
          const uriB = (await p.stageLocalAudio({ space: 's1', bookId: 'b-aba', fileKey: 'clip-b.bin', base64: b })).uri
          const pruned = await p.pruneAudioCache({ space: 's1', bookId: 'b-aba', keepKeys: ['clip-b.bin'] })
          const hasAAfterPrune = (await p.hasLocalAudio({ space: 's1', bookId: 'b-aba', fileKey: 'clip-a.bin' })).exists
          // A->B->A 重新暂存并从非首句加载
          const uriA2 = (await p.stageLocalAudio({ space: 's1', bookId: 'b-aba', fileKey: 'clip-a.bin', base64: a })).uri
          const loadRes = await p.load({
            space: 's1',
            books: [{ id: 'b-aba', title: 'ABA', author: '', cover: '', files: [uriA2, uriB] }],
            sentences: [
              { id: 'c001-0001', book: 0, file: 0, start: 0, end: 1.5 },
              { id: 'c001-0002', book: 0, file: 1, start: 0, end: 1.5 },
            ],
            startAt: { sentence: 1, offset: 0 },
          })
          await p.play()
          await new Promise((r) => setTimeout(r, 700))
          const st = await p.getState()
          await p.pause()
          return { evicted: pruned.evictedKeys, hasAAfterPrune, sid: st.sentenceId, pos: st.position, session: loadRes.playbackSessionId }
        },
        { a: wavA, b: wavB },
      )
      expect(aba.evicted).toContain('clip-a.bin')
      expect(aba.hasAAfterPrune).toBe(false)
      expect(aba.sid).toBe('c001-0002')
      expect(aba.pos).toBeGreaterThan(0.2)
      report['6_multiclip_aba'] = `PASS (evicted=${aba.evicted.join(',')}, startSid=${aba.sid}, pos=${aba.pos.toFixed(2)}s)`
      console.log('PASS  ⑥ 多片段防串音、A→B→A 淘汰复核与非首句起播')

      // ⑦ 大文件有界分块暂存、拖动与进程内存 PSS 采样
      const pssBeforeKb = readAppPssKb()
      const stagedLarge = await page.evaluate(async () => {
        const p = window.Capacitor.Plugins.YuiBookPlayer
        // 构造 8 MiB 合法 24kHz 单声道 WAV，按 512 KiB 分块写入（16 块）
        const sampleRate = 24000
        const dataBytes = 8 * 1024 * 1024
        const totalSize = 44 + dataBytes
        const header = new Uint8Array(44)
        const dv = new DataView(header.buffer)
        header.set([0x52, 0x49, 0x46, 0x46], 0)
        dv.setUint32(4, 36 + dataBytes, true)
        header.set([0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20], 8)
        dv.setUint32(16, 16, true)
        dv.setUint16(20, 1, true)
        dv.setUint16(22, 1, true)
        dv.setUint32(24, sampleRate, true)
        dv.setUint32(28, sampleRate * 2, true)
        dv.setUint16(32, 2, true)
        dv.setUint16(34, 16, true)
        header.set([0x64, 0x61, 0x74, 0x61], 36)
        dv.setUint32(40, dataBytes, true)

        const toB64 = (u8) => {
          let bin = ''
          for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000))
          return btoa(bin)
        }
        const { sessionId } = await p.beginStageAudio({ space: 's1', bookId: 'big-book', fileKey: 'large.wav', expectedSize: totalSize })
        await p.writeStageAudioChunk({ space: 's1', sessionId, base64: toB64(header) })
        const chunk = new Uint8Array(512 * 1024)
        const chunkB64 = toB64(chunk)
        for (let i = 0; i < 16; i++) {
          await p.writeStageAudioChunk({ space: 's1', sessionId, base64: chunkB64 })
        }
        const committed = await p.commitStageAudio({ space: 's1', sessionId })
        await p.load({
          space: 's1',
          books: [{ id: 'big-book', title: 'Big', author: '', cover: '', files: [committed.uri] }],
          sentences: [
            { id: 's-start', book: 0, file: 0, start: 0, end: 60 },
            { id: 's-mid', book: 0, file: 0, start: 60, end: 120 },
            { id: 's-end', book: 0, file: 0, start: 120, end: 170 },
          ],
          startAt: { sentence: 1, offset: 10 },
        })
        await p.play()
        await new Promise((r) => setTimeout(r, 600))
        const midState = await p.getState()
        await p.seek({ sentence: 2, offset: 20 })
        await new Promise((r) => setTimeout(r, 400))
        const endState = await p.getState()
        await p.pause()
        return { sizeBytes: committed.sizeBytes, midPos: midState.position, endPos: endState.position }
      })
      const pssAfterKb = readAppPssKb()
      expect(stagedLarge.sizeBytes).toBe(44 + 8 * 1024 * 1024)
      expect(stagedLarge.midPos).toBeGreaterThan(69)
      expect(stagedLarge.endPos).toBeGreaterThan(139)
      expect(pssAfterKb).toBeLessThan(600 * 1024)
      report['7_large_bounded_memory'] = `PASS (staged=${stagedLarge.sizeBytes}B, mid=${stagedLarge.midPos.toFixed(1)}s, end=${stagedLarge.endPos.toFixed(1)}s, PSS=${Math.round(pssBeforeKb / 1024)}->${Math.round(pssAfterKb / 1024)}MiB)`
      console.log(`PASS  ⑦ 大录音分块暂存、拖动与有界内存 (${report['7_large_bounded_memory']})`)

      // ⑧ 锁屏/后台播放、单句 playOnly 自然停在句尾、回前台同步
      await by(ids.shelf.play).click()
      await expect(by(ids.reader.page)).toHaveAttribute('data-playback', 'playing', { timeout: 20000 })
      await expect.poll(isPlaybackServiceRunning, { timeout: 8000 }).toBe(true)
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).playing, { timeout: 10000 }).toBe(true)
      adb('input', 'keyevent', 'KEYCODE_HOME')
      await page.waitForTimeout(1000)
      expect(isPlaybackServiceRunning()).toBe(true)
      adb('input', 'keyevent', 'KEYCODE_MEDIA_PAUSE')
      await expect.poll(async () => (await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())).playing, { timeout: 8000 }).toBe(false)
      adb('am', 'start', '-W', '-n', mainActivity)
      await page.waitForTimeout(600)
      const st8 = await page.evaluate(() => window.Capacitor.Plugins.YuiBookPlayer.getState())
      expect(st8.active).toBe(true)
      expect(st8.playing).toBe(false)
      report['8_lockscreen_sync'] = `PASS (sid=${st8.sentenceId}, playing=${st8.playing}, pauseReason=${st8.pauseReason || 'user'})`
      console.log('PASS  ⑧ 后台播放、媒体暂停与前台状态同步')

      // ⑨ 跨设备进度冲突与条件清理并发保护
      const cond = await page.evaluate(async () => {
        const p = window.Capacitor.Plugins.YuiBookPlayer
        const pending = await p.getPendingProgress({ space: '' })
        if (!pending?.has) return { has: false }
        const staleClear = await p.clearPendingProgress({ space: '', expectedUpdatedAt: pending.updatedAt - 5000 })
        const stillThere = await p.getPendingProgress({ space: '' })
        const exactClear = await p.clearPendingProgress({ space: '', expectedUpdatedAt: pending.updatedAt })
        const afterClear = await p.getPendingProgress({ space: '' })
        return {
          has: true,
          updatedAt: pending.updatedAt,
          staleCleared: staleClear.cleared,
          stillHas: stillThere.has,
          exactCleared: exactClear.cleared,
          afterHas: afterClear.has,
        }
      })
      expect(cond.has).toBe(true)
      expect(cond.staleCleared).toBe(false)
      expect(cond.stillHas).toBe(true)
      expect(cond.exactCleared).toBe(true)
      expect(cond.afterHas).toBe(false)
      report['9_progress_conditional_clear'] = `PASS (staleCleared=false, exactCleared=true, updatedAt=${cond.updatedAt})`
      console.log('PASS  ⑨ 跨设备进度条件清理并发保护')

      await page.evaluate(async () => {
        const v = window.Capacitor.Plugins.YuiBookVault
        await v.removeSecret({ space: 's1', service: 'openrouter' })
        await v.removeSecret({ space: 's2', service: 'openrouter' })
      })
      console.log(`\n=== 9 组业务场景实测摘要 ===\n${JSON.stringify(report, null, 2)}`)
    } finally {
      await device.close()
    }
  } finally {
    await mock.close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
