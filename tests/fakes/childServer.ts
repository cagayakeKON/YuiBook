/** 由 net.ts 单独开的一个进程：serve 是启动同步服务，别的当作命令。开它的测试没了，它也结束 */
process.on('disconnect', () => process.exit())
const [what, ...rest] = process.argv.slice(2)
if (what === 'serve') await import('../../apps/server/src/main.ts')
else {
  process.argv.splice(2, process.argv.length, what ?? '', ...rest)
  await import('../../apps/server/src/cli.ts')
  process.disconnect?.()
}
