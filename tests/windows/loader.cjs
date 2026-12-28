/**
 * 让应用等 Playwright 连好再开始。没有它，页面打开到一半时去连，偶尔会一直等下去。
 * Playwright 自带的那一份还会加上几十个 Chromium 开关（例如后台不减速），和真的运行不一样，所以不用。
 */
const { app } = require('electron')
const real = app.whenReady()
const emit = app.emit.bind(app)
let args = []
app.emit = (event, ...rest) => {
  if (event !== 'ready') return emit(event, ...rest)
  args = rest
  return app.listenerCount('ready') > 0
}
let go = () => undefined
const waiting = new Promise((done) => {
  go = done
})
app.whenReady = () => waiting
globalThis.__playwright_run = async () => {
  go(await real)
  emit('ready', ...args)
}
