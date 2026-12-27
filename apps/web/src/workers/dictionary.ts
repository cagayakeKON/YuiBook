import { type Dictionary, openDictionary } from '@yuibook/languages/analyze'
import { unzipSync } from 'fflate'
import { DICTIONARY_URL } from '../engine/text/dictionary.ts'

let ready: Promise<Dictionary> | null = null
async function open(): Promise<Dictionary> {
  const [lindera, reply] = await Promise.all([import('lindera-wasm'), fetch(DICTIONARY_URL)])
  if (!reply.ok) throw new Error('import.dictionary')
  const [bytes] = await Promise.all([reply.arrayBuffer(), lindera.default()])
  // 已在读书线程里。异步 unzip 会为大条目另开 blob: Worker，正式版 CSP 会拦截它。
  const files = unzipSync(new Uint8Array(bytes))
  return openDictionary(lindera, (name) => files[`lindera-ipadic/${name}`] as Uint8Array)
}
/** 词典只读一次。没读成下次再试 */
export const dictionary = () => {
  ready ??= open().catch(() => {
    ready = null
    // 下载、解压和初始化都属于词典不可用。主线程按这一类错误判断是否等待联网。
    throw new Error('import.dictionary')
  })
  return ready
}
