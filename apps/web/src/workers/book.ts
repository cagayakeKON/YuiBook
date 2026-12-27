import { createDesk, type Desk } from '../engine/text/desk.ts'
import { serve } from '../engine/worker.ts'
import { dictionary } from './dictionary.ts'

/** 后台线程：读书、分句、分词都在这里，画面不会卡住 */
serve<Desk>(createDesk(dictionary), 'import.parse')
