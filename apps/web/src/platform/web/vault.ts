/**
 * 密钥加密以后存在这台设备上。不经过 data/，免得混进会同步、会导出的数据里。
 * 加密用的钥匙由浏览器保管，取不出来。这能防住“直接翻看浏览器存的文件”，防不住混进网页里的脚本，
 * 所以网页只许运行自己的脚本（见 vite.config.ts）。
 */
interface Stored {
  id: string
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
  /** 最后四个字，画面上用来认是哪一把 */
  tail: string
}
export interface VaultMirror {
  save(id: string, secret: string): Promise<void>
  remove(id: string): Promise<void>
}
export interface Vault {
  /** 存了哪几把，只有最后四个字 */
  tails(): Promise<Record<string, string>>
  read(id: string): Promise<string | null>
  save(id: string, secret: string): Promise<void>
  /** 返回的函数把它放回去，手里拿着的也是加密的那一份；若配置了原生镜像则一并恢复 */
  remove(id: string): Promise<() => Promise<void>>
}

const settled = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((done, fail) => {
    r.onsuccess = () => done(r.result)
    r.onerror = () => fail(r.error)
  })
const LOCK = 'lock'

export function createVault(name: string, { keepTail = true, mirror }: { keepTail?: boolean; mirror?: VaultMirror } = {}): Vault {
  let opening: Promise<IDBDatabase> | null = null
  const open = () => {
    opening ??= (() => {
      const r = indexedDB.open(name, 1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('keys', { keyPath: 'id' })
        r.result.createObjectStore('locks')
      }
      return settled(r)
    })()
    // 这次打不开，下次再试
    opening.catch(() => {
      opening = null
    })
    return opening
  }
  const store = async (which: 'keys' | 'locks', mode: IDBTransactionMode) => (await open()).transaction(which, mode).objectStore(which)
  const lock = async (): Promise<CryptoKey> => {
    const old: CryptoKey | undefined = await settled((await store('locks', 'readonly')).get(LOCK))
    if (old) return old
    const made = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    // 两个标签页同时做了一把，用先存进去的
    const locks = await store('locks', 'readwrite')
    const first: CryptoKey | undefined = await settled(locks.get(LOCK))
    if (first) return first
    await settled(locks.put(made, LOCK))
    return made
  }
  const decrypt = async (stored: Stored): Promise<string> => {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: stored.iv }, await lock(), stored.data)
    return new TextDecoder().decode(plain)
  }
  return {
    async tails() {
      const all: Stored[] = await settled((await store('keys', 'readonly')).getAll())
      return Object.fromEntries(all.map((s) => [s.id, s.tail]))
    },
    async read(id) {
      const found: Stored | undefined = await settled((await store('keys', 'readonly')).get(id))
      if (!found) return null
      return decrypt(found)
    },
    async save(id, secret) {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lock(), new TextEncoder().encode(secret))
      await settled((await store('keys', 'readwrite')).put({ id, iv, data, tail: keepTail ? secret.slice(-4) : '' } satisfies Stored))
      await mirror?.save(id, secret)
    },
    async remove(id) {
      const old: Stored | undefined = await settled((await store('keys', 'readonly')).get(id))
      const plain = old ? await decrypt(old).catch(() => null) : null
      await settled((await store('keys', 'readwrite')).delete(id))
      await mirror?.remove(id)
      return async () => {
        if (old) await settled((await store('keys', 'readwrite')).put(old))
        if (plain !== null) await mirror?.save(id, plain)
      }
    },
  }
}
