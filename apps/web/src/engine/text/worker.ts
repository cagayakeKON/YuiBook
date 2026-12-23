import { connect } from '../worker.ts'
import type { Desk } from './desk.ts'

export const openDesk = (): Desk & { close(): void } => connect<Desk>(new Worker(new URL('../../workers/book.ts', import.meta.url), { type: 'module' }), ['open', 'cover', 'plan', 'chapter', 'images', 'image'], 'import')
