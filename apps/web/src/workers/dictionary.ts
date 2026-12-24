import { type Dictionary, openDictionary } from '@yuibook/languages/analyze'
import { unzip } from 'fflate'
import { DICTIONARY_URL } from '../engine/text/dictionary.ts'

let ready: Promise<Dictionary> | null = null
async function open(): Promise<Dictionary> {
  const [lindera, reply] = await Promise.all([import('lindera-wasm'), fetch(DICTIONARY_URL)])
  if (!reply.ok) throw new Error('import.dictionary')
  const [bytes] = await Promise.all([reply.arrayBuffer(), lindera.default()])
  const files = await new Promise<Record<string, Uint8Array>>((done, fail) => unzip(new Uint8Array(bytes), (error, data) => (error ? fail(error) : done(data))))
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
