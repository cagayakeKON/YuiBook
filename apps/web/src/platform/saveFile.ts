import { isAndroidNative, saveNativeFile } from './android/bridge.ts'

/** 零 errors.ts 依赖的文本/JSON 文件导出入口，供 diagnostics.ts 与 platform/index.ts 共用 */
export async function saveTextFile(name: string, content: string, mimeType = 'application/json'): Promise<void> {
  if (isAndroidNative()) {
    const saved = await saveNativeFile(name, content, mimeType)
    if (!saved) throw new Error('app.download')
    return
  }
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000)
  }
}
