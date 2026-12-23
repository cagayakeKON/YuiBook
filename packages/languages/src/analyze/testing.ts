/** 测试用：在 Node 里打开真的词典。没有词典时先运行 pnpm dict */
import { readFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import * as lindera from 'lindera-wasm'
import { openDictionary } from './lindera.ts'
import type { Dictionary } from './types.ts'

let opened: Dictionary | null = null
export function testDictionary(): Dictionary {
  if (opened) return opened
  lindera.initSync({ module: readFileSync(new URL('lindera_wasm_bg.wasm', import.meta.resolve('lindera-wasm'))) })
  const files = unzipSync(readFileSync(new URL('../../../../apps/web/public/dict/ipadic-7.4.2.zip', import.meta.url)))
  opened = openDictionary(lindera, (name) => files[`lindera-ipadic/${name}`] as Uint8Array)
  return opened
}
