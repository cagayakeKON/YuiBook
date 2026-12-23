import wasm from 'wasm-media-encoders/wasm/mp3?url'
import { createPress, type Press } from '../engine/speech/press.ts'
import { serve } from '../engine/worker.ts'
import { openMp3 } from '../platform/web/encode.ts'

/** 后台线程：把收到的朗读切好、压成 MP3，画面不会卡住 */
serve<Press>(createPress(() => openMp3(wasm)))
