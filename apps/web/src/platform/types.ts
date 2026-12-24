/** 放录音。网页用 <audio>，以后的 APK 用原生播放器 */
export interface AudioPlayer {
  /**
   * 占住播放器：iPad 只在点一下之后马上出声才算数，声音要等一会儿才有时，先放一段无声的。
   * 已经放过声音的不用再占。
   */
  hold(): void
  play(url: string, from: number, rate: number): Promise<void>
  resume(): void
  pause(): void
  seek(at: number): void
  setRate(rate: number): void
  time(): number
  ended(): boolean
  /** 屏幕关着时定时器会变慢，靠播放器自己的通知 */
  onTime(listener: () => void): void
  /** 放到一半断了：边下边听的录音，后面的拿不到 */
  onBroken(listener: (cause?: unknown) => void): void
}
