import { CONTENT_DB, createContentStore } from '../data/content/index.ts'
import { createEar, type Ear } from '../engine/align/ear.ts'
import { serve } from '../engine/worker.ts'
import { dictionary } from './dictionary.ts'

/** 后台线程：识别出的字和全书的原文比，画面不会卡住 */
serve<Ear>(createEar(createContentStore(CONTENT_DB).loadText, dictionary))
