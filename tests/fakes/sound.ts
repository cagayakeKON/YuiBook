/**
 * 假的播放器和系统朗读，在页面里运行。测试用的浏览器有的放不了 MP3，有的没有声音可选，
 * 所以真的放出声音靠真机，这里只测播放的逻辑。
 * 录音按真的时间往前走；文件内容以 bad 开头的，当作打不开；以 slow 开头的，要等一会儿才打开。
 */
export function fakeSound() {
  const heard: string[] = []
  // speechMs 是系统朗读念一条要多久。要在念到一半时动手的测试把它放长，机器忙也来得及
  const page = Object.assign(window, { heard, speechMs: 600, speechStartMs: 0, speechError: null as string | boolean | null })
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
        .then((text) => setTimeout(() => (text.startsWith('bad') ? this.onerror?.() : this.onloadedmetadata?.()), text.startsWith('slow') ? 800 : 0))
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
  class FakeUtterance {
    voice = null
    lang = ''
    rate = 1
    onstart: (() => void) | null = null
    onend: (() => void) | null = null
    onerror: ((e: { error?: string }) => void) | null = null
    text: string
    constructor(text: string) {
      this.text = text
    }
  }
  let startTimer: ReturnType<typeof setTimeout> | undefined
  let endTimer: ReturnType<typeof setTimeout> | undefined
  let active: FakeUtterance | null = null
  const synth = Object.assign(new EventTarget(), {
    getVoices: () => [
      { name: '测试日语', lang: 'ja-JP' },
      { name: '测试英语', lang: 'en-US' },
    ],
    cancel() {
      clearTimeout(startTimer)
      clearTimeout(endTimer)
      const prev = active
      active = null
      if (prev) setTimeout(() => prev.onerror?.({ error: 'canceled' }), 0)
    },
    speak(u: FakeUtterance) {
      heard.push(`朗读 ${u.text}`)
      active = u
      const fail = page.speechError
      if (fail) {
        startTimer = setTimeout(
          () => {
            if (active === u) active = null
            u.onerror?.(typeof fail === 'string' ? { error: fail } : {})
          },
          page.speechStartMs > 0 ? page.speechStartMs : 20,
        )
        return
      }
      const begin = () => {
        if (active !== u) return
        u.onstart?.()
        endTimer = setTimeout(() => {
          if (active !== u) return
          active = null
          u.onend?.()
        }, page.speechMs)
      }
      if (page.speechStartMs > 0) startTimer = setTimeout(begin, page.speechStartMs)
      else begin()
    },
  })
  const replace = (name: string, value: unknown) => Object.defineProperty(window, name, { value, configurable: true, writable: true })
  replace('Audio', FakeAudio)
  replace('SpeechSynthesisUtterance', FakeUtterance)
  replace('speechSynthesis', synth)
}
