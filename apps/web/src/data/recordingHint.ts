import { nameHere } from './space.ts'

const shown = new Set<string>()

/** 仅在即将显示提示时调用。每份录音单独记，撤销更换后也不用再提醒。 */
export function firstRecordingHint(bookId: string, audioId: string): boolean {
  const key = `${nameHere('yuibook.recordingHint')}/${bookId}/${audioId}`
  if (shown.has(key)) return false
  shown.add(key)
  try {
    if (localStorage.getItem(key)) return false
    localStorage.setItem(key, '1')
  } catch {
    // 本机空间不足或禁止存储时，本次使用仍然只提醒一次，播放照常继续。
  }
  return true
}
