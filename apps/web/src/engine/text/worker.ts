import { connect } from '../worker.ts'
import type { Desk } from './desk.ts'

/** open 接收一次性读出的完整缓冲区。书的指纹必须先算好。 */
export const openDesk = (): Desk & { close(): void } =>
  connect<Desk>(
    () => new Worker(new URL('../../workers/book.ts', import.meta.url), { type: 'module' }),
    ['open', 'cover', 'plan', 'chapter', 'images', 'image'],
    (name, [bytes]) => (name === 'open' && bytes instanceof Uint8Array && bytes.buffer instanceof ArrayBuffer && bytes.byteLength === bytes.buffer.byteLength ? [bytes.buffer] : []),
  )
