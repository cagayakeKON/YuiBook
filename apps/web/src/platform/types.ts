export interface AudioPlayMeta {
  category?: 'recording' | 'ai' | 'chapter'
  fileId?: string
  version?: string | number
  playOnly?: boolean
  isClip?: boolean
  sentenceIndex?: number
  sentenceId?: string
  endAt?: number
}

export interface NativePlaybackSyncState {
  bookId: string | null
  sentenceIndex: number
  sentenceId: string | null
  position: number
  playing: boolean
  buffering?: boolean
  waitingGap: boolean
  ended: boolean
  error?: string
  pauseReason?: string
}

/** 放录音。网页用 <audio>，以后的 APK 用原生播放器 */
export interface AudioPlayer {
  /**
   * 占住播放器：iPad 只在点一下之后马上出声才算数，声音要等一会儿才有时，先放一段无声的。
   * 已经放过声音的不用再占。
   */
  hold(): void
  play(url: string, from: number, rate: number, meta?: AudioPlayMeta): Promise<void>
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
  /** Android 原生 Media3 接管时间线与句间切换时为 true，避免 JS 定时器竞争 */
  readonly isNativeTimeline?: boolean
  /** 订阅原生播放器状态快照（锁屏暂停、蓝牙切句、跟读停顿、自然结束、前台恢复） */
  onNativeSync?(listener: (state: NativePlaybackSyncState) => void): () => void
}

/** 系统朗读出错信息 */
export interface SpeechError {
  reason?: string | undefined
  cause?: unknown
}
/** 系统朗读生命周期回调：仅在真实开始出声时触发 onStart */
export interface SpeechEvents {
  onStart?: () => void
  onEnd: () => void
  onError?: (error?: SpeechError) => void
}

export type InstallGuideKind = 'ios-safari' | 'ios-other' | 'desktop-chrome' | 'desktop-edge' | 'android-chrome' | 'mac-safari' | 'shortcut-only' | 'embedded'
export type OfflineStatus = 'disabled' | 'unsupported' | 'preparing' | 'ready' | 'failed'

export interface PwaSnapshot {
  /** 原生安卓 APK 外壳，不展示网页安装邀请 */
  nativeShell: boolean
  /** 当前以主屏幕或独立应用窗口启动 */
  standalone: boolean
  /** 本页收到浏览器确认安装完成事件 */
  installed: boolean
  /** 已捕获且尚未消费的原生安装事件 */
  canPrompt: boolean
  /** 正在等待浏览器安装确认 */
  prompting: boolean
  /** 最近一次原生安装确认结果 */
  promptOutcome: 'accepted' | 'dismissed' | null
  /** 按设备和浏览器能力决定的安装帮助类型 */
  guide: InstallGuideKind
  /** 是否处于 HTTPS 或 localhost 安全上下文 */
  secureContext: boolean
  /** 独立于安装状态的离线启动准备状态 */
  offlineStatus: OfflineStatus
  /** 新版本已在后台准备好，旧窗口全部关闭后下次打开生效 */
  updateReady: boolean
  /** 当前浏览器环境已关闭过 Safari 首次导入引导 */
  dismissedImportGuide: boolean
  /** 当前独立应用已关闭过空示例书架登录提示 */
  dismissedStandaloneHint: boolean
}
