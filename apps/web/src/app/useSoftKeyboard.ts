import { useEffect, useRef, useState } from 'react'
import { isAndroidNative } from '../platform/index.ts'

const PHONE_MAX_WIDTH = 599.95
const KEYBOARD_MIN_DELTA = 120

function isEditable(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA') return !(el as HTMLTextAreaElement).readOnly && !(el as HTMLTextAreaElement).disabled
  if (el.tagName === 'INPUT') {
    const input = el as HTMLInputElement
    if (input.readOnly || input.disabled) return false
    const nonText = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])
    return !nonText.has(input.type)
  }
  return false
}

/**
 * 监测手机端软键盘是否处于展开状态。
 * - Android 原生外壳直接信任 MainActivity 通过 WindowInsetsCompat.Type.ime() 下发的精确状态，
 *   外接硬件键盘不会误触发。
 * - 手机浏览器与 PWA 仅在焦点位于可编辑控件且 visualViewport 高度明显收缩时判定为软键盘展开，
 *   避免仅凭聚焦把硬件键盘误判为软键盘。
 */
export function useSoftKeyboard(active = true): boolean {
  const [open, setOpen] = useState(() => (typeof document !== 'undefined' ? document.documentElement.dataset.ime === 'open' : false))
  const baseline = useRef<{ orient: 'p' | 'l'; height: number }>({
    orient: typeof window !== 'undefined' && window.innerWidth > window.innerHeight ? 'l' : 'p',
    height: typeof window !== 'undefined' ? (window.visualViewport?.height ?? window.innerHeight) : 0,
  })

  useEffect(() => {
    if (!active) return
    const native = isAndroidNative()
    const compute = () => {
      const phone = window.innerWidth <= PHONE_MAX_WIDTH
      if (!phone) {
        setOpen(false)
        return
      }
      if (native) {
        setOpen(document.documentElement.dataset.ime === 'open')
        return
      }
      const vh = window.visualViewport?.height ?? window.innerHeight
      const orient: 'p' | 'l' = window.innerWidth > window.innerHeight ? 'l' : 'p'
      if (baseline.current.orient !== orient || vh > baseline.current.height) {
        baseline.current = { orient, height: vh }
      }
      const shrunk = baseline.current.height - vh > KEYBOARD_MIN_DELTA
      setOpen(shrunk && isEditable(document.activeElement))
    }

    const onNativeInsets = () => compute()
    compute()
    window.addEventListener('native-insets', onNativeInsets)
    window.addEventListener('resize', compute)
    window.visualViewport?.addEventListener('resize', compute)
    document.addEventListener('focusin', compute)
    document.addEventListener('focusout', compute)
    return () => {
      window.removeEventListener('native-insets', onNativeInsets)
      window.removeEventListener('resize', compute)
      window.visualViewport?.removeEventListener('resize', compute)
      document.removeEventListener('focusin', compute)
      document.removeEventListener('focusout', compute)
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    if (open) document.documentElement.dataset.keyboard = 'open'
    else delete document.documentElement.dataset.keyboard
    return () => {
      delete document.documentElement.dataset.keyboard
    }
  }, [open, active])

  return open
}
