import { connect } from '../worker.ts'
import type { Ear } from './ear.ts'

export const openEar = (): Ear & { close(): void } => connect<Ear>(new Worker(new URL('../../workers/align.ts', import.meta.url), { type: 'module' }), ['open', 'hear', 'answer', 'place', 'chapter'], 'align')
