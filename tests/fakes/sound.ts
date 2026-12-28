/**
 * 用假的媒体时钟测试 AI 缓存和录音，出声效果另用真机验收。
 * 录音按真的时间往前走；文件内容以 bad 开头的，当作打不开；以 slow 开头的，要等一会儿才打开。
 */
export function fakeSound() {
  const heard: string[] = []
  const page = Object.assign(window, { heard, speechStartMs: 0, speechError: null as string | null })
  // 网页不许用 fetch 读 blob 地址（应用也不用，录音直接交给播放器），所以记下每个地址是哪个文件
  const files = new Map<string, Blob>()
  const make = URL.createObjectURL.bind(URL)
  URL.createObjectURL = (file: Blob) => {
    const url = make(file)
    files.set(url, file)
    return url
  }

  class FakeAudio extends EventTarget {
    preload = ''
    playbackRate = 1
    readyState = 4
    duration = 60
    paused = true
    onloadedmetadata: (() => void) | null = null
    onerror: (() => void) | null = null
    #src = ''
    /** 是不是应用自己压的 MP3（AI 念的），不然是配上的录音 */
    #said: Promise<boolean> = Promise.resolve(false)
    #at = 0
    #since = 0
    get src() {
      return this.#src
    }
    set src(url: string) {
      this.#src = new URL(url, location.href).href
      this.#said = Promise.resolve(false)
      if (!url.startsWith('blob:')) return
      this.#said = (files.get(url)?.slice(0, 1).arrayBuffer() ?? Promise.resolve(new ArrayBuffer(0))).then((b) => new Uint8Array(b)[0] === 0xff)
      void files
        .get(url)
        ?.text()
        .then((text) => {
          this.duration = Number(/^duration=(\d+)$/.exec(text)?.[1]) || 60
          setTimeout(() => (text.startsWith('bad') ? this.onerror?.() : this.onloadedmetadata?.()), text.startsWith('slow') ? 800 : 0)
        })
    }
    get currentTime() {
      return this.paused ? this.#at : this.#at + ((performance.now() - this.#since) / 1000) * this.playbackRate
    }
    set currentTime(at: number) {
      this.#at = at
      this.#since = performance.now()
    }
    get ended() {
      return false
    }
    async play() {
      if (!this.#src.startsWith('data:')) {
        if (page.speechStartMs) await new Promise((r) => setTimeout(r, page.speechStartMs))
        if (page.speechError) throw new DOMException(page.speechError, 'NotAllowedError')
      }
      this.currentTime = this.#at
      this.paused = false
      // 无声的那一小段只是占住播放器
      if (this.#src.startsWith('data:')) return
      const at = this.#at.toFixed(1)
      heard.push(`${(await this.#said) ? 'AI' : '录音'} ${at}`)
    }
    pause() {
      this.#at = this.currentTime
      this.paused = true
    }
  }
  const replace = (name: string, value: unknown) => Object.defineProperty(window, name, { value, configurable: true, writable: true })
  replace('Audio', FakeAudio)
  // 防回归：调用系统语音会出现在听到的记录里。
  replace('speechSynthesis', { speak: () => heard.push('朗读') })
}
