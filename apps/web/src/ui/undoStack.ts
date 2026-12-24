/** 做过的、还能反悔的事，最近的在最后。提示条消失以后也还在，一直按 Ctrl Z 能一步步退回去 */
export interface Step {
  /** 当时提示条上写的 */
  text: string
  undo(): void
  discard?: (() => void) | undefined
  /** 再给用户看时，按钮上写什么。没有就不再给看 */
  label?: string | undefined
  /** 提示条还开着时就被后一条顶掉了，用户没来得及按 */
  covered?: boolean
}
const MOST = 30
export function createUndoStack() {
  const steps: Step[] = []
  return {
    push(step: Step) {
      steps.push(step)
      if (steps.length > MOST) steps.shift()?.discard?.()
    },
    /** 后一条提示来了，前一条还没看完 */
    cover(step: Step | undefined) {
      const last = steps.at(-1)
      if (last && last === step) last.covered = true
    },
    /** 退回最近的一步。next 是再前面那一步，被顶掉过的才要重新给用户看 */
    undo(): { next: Step | undefined } | null {
      const step = steps.pop()
      if (!step) return null
      step.undo()
      const next = steps.at(-1)
      return { next: next?.covered ? next : undefined }
    },
  }
}
