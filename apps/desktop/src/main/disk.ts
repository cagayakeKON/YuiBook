import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs'
import { dirname } from 'node:path'

/** 先写完、落到磁盘上，再换掉原来的。断电时要么是旧的，要么是新的 */
export function writeWhole(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true })
  const temp = `${path}.${process.pid}.tmp`
  try {
    const file = openSync(temp, 'w')
    try {
      const bytes = typeof data === 'string' ? Buffer.from(data) : data
      for (let at = 0; at < bytes.byteLength; ) at += writeSync(file, bytes, at)
      fsyncSync(file)
    } finally {
      closeSync(file)
    }
    replace(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
/** 杀毒软件扫描时会短暂占着文件，稍等再换 */
export function replace(from: string, to: string): void {
  for (let turn = 0; ; turn++) {
    try {
      renameSync(from, to)
      return
    } catch (error) {
      if (turn >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * 2 ** turn)
    }
  }
}
export function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}
export function readJson(path: string): unknown {
  const text = readText(path)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/**
 * Chromium 把加密用的钥匙放在 Local State 里，第一次打开以后要过几秒到十几秒才写。
 * 在那之前结束进程，钥匙就没有了，已经加密的都解不开，所以要等它写好。只有第一次打开会等。
 */
export function createSettled(path: string, patience = 30_000): () => Promise<void> {
  const written = () => typeof (readJson(path) as { os_crypt?: { encrypted_key?: unknown } } | null)?.os_crypt?.encrypted_key === 'string'
  let done = false
  return async () => {
    for (const end = Date.now() + patience; !done && !written() && Date.now() < end; ) await new Promise((resolve) => setTimeout(resolve, 200))
    done = true
  }
}
