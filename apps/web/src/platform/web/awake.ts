/** 花钱的事做到一半时，不让屏幕自己锁上：锁了就会停下。自己锁屏、切走都照常。返回的函数取消 */
export function stayAwake(): () => void {
  let over = false
  let lock: WakeLockSentinel | null = null
  const ask = async () => {
    if (over || document.hidden || !navigator.wakeLock) return
    // 省电的时候可以不答应，那就算了
    lock = await navigator.wakeLock.request('screen').catch(() => null)
    if (over) void lock?.release()
  }
  // 切走再回来，要重新说一次
  document.addEventListener('visibilitychange', ask)
  void ask()
  return () => {
    over = true
    document.removeEventListener('visibilitychange', ask)
    void lock?.release().catch(() => undefined)
  }
}
