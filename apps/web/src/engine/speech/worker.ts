import { connect } from '../worker.ts'
import type { Press } from './press.ts'

/** 用到时才开。出错了就换一个新的 */
let open: (Press & { close(): void }) | null = null
export const press: Press['press'] = async (...args) => {
  open ??= connect<Press>(new Worker(new URL('../../workers/voice.ts', import.meta.url), { type: 'module' }), ['press'], 'speech')
  const mine = open
  try {
    return await mine.press(...args)
  } catch (error) {
    if (open === mine) open = null
    mine.close()
    throw error
  }
}
