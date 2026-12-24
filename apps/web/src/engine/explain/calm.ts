/** 写出来的隔这么久才放到画面上一次，不用每个字都放 */
const FRAME = 60

/** 来得很快的东西，隔一会儿只给最新的 */
export function calm<T>(show: (latest: T) => void, every = FRAME) {
  let latest: { value: T } | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  const give = () => {
    timer = null
    if (latest) show(latest.value)
  }
  return {
    add(value: T) {
      latest = { value }
      timer ??= setTimeout(give, every)
    },
    stop() {
      if (timer) clearTimeout(timer)
    },
  }
}
