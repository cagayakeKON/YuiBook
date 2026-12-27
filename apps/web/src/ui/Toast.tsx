import Snackbar from '@mui/material/Snackbar'
import SnackbarContent from '@mui/material/SnackbarContent'
import { create } from 'zustand'
import { attempt, background, type Failure } from '../errors.ts'
import { partOf } from '../testids.ts'
import { SAFE_BOTTOM } from '../theme/index.ts'
import { Button } from './buttons.tsx'
import { createUndoStack, type Step } from './undoStack.ts'
import { useToastMiddle } from './useToastPlace.ts'

interface Action {
  label: string
  run(): void
  discard?: (() => void) | undefined
  /** 按钮不是“撤销”、但也能反悔的，写上怎么反悔，给 Ctrl Z 用 */
  undo?(): void
  /** 按钮不是反悔，是去看看、接着改。提示消失就没有了，不记进撤销里 */
  passing?: boolean
  /** 不是用户刚做的事引起的，可能没在看，留久一点 */
  unasked?: boolean
  /** 只是顺便一提。打开弹窗时让开，不压在弹窗上 */
  aside?: boolean
}
interface Message {
  id: number
  text: string
  action?: Action | undefined
  /** 这条提示对应的那一步 */
  step?: Step | undefined
  open: boolean
}
const useToast = create<Message>(() => ({ id: 0, text: '', open: false }))
const stack = createUndoStack()
const show = (text: string, action?: Action, step?: Step) => useToast.setState((s) => ({ id: s.id + 1, text, action, step, open: true }))

/** 说一声做了什么。能反悔的事都带一个“撤销”。返回的函数只收起这一次提示 */
export function toast(text: string, action?: Action): () => void {
  const now = useToast.getState()
  if (now.open) stack.cover(now.step)
  const step: Step | undefined = action && !action.passing ? { text, discard: action.discard, undo: action.undo ?? action.run, label: action.undo ? undefined : action.label } : undefined
  if (step) stack.push(step)
  const id = now.id + 1
  useToast.setState({ id, text, action, step, open: true })
  return () => {
    if (useToast.getState().id === id) closeToast()
  }
}
export const useToastOpen = () => useToast((s) => s.open)
export const toastOpen = () => useToast.getState().open
export const closeToast = () => useToast.setState({ open: false })
/** 打开弹窗时，顺便一提的那条让开。撤销和出错的提示留着 */
export function withdrawAside() {
  const { open, action } = useToast.getState()
  if (open && action?.aside) closeToast()
}
/** 页面已经给出同一条信息时，只收起这条提示，不碰待撤销操作或其他消息。 */
export function dismissNotice(text: string) {
  const current = useToast.getState()
  if (current.open && !current.action && current.text === text) closeToast()
}
/** 键盘上的撤销和提示里的是同一个。提示消失以后也能一步步退回去，那时用 done 说一声 */
export function undoToast(done?: string): boolean {
  const { open } = useToast.getState()
  closeToast()
  const back = stack.undo()
  if (!back) return false
  // 连着做了几件事，前一条提示被顶掉了：退完这一步，再把前一步的“撤销”拿出来
  const { next } = back
  if (next?.label) show(next.text, { label: next.label, run: next.undo }, next)
  else if (!open && done) show(done)
  return true
}
/** 点提示里的按钮 */
function press({ action, step }: Message) {
  if (step && !action?.undo) return void undoToast()
  closeToast()
  action?.run()
}

export function Toaster({ testId }: { testId: string }) {
  const m = useToast()
  const middle = useToastMiddle((s) => s.at)
  return (
    <Snackbar
      key={m.id}
      data-toast-room=""
      open={m.open}
      autoHideDuration={m.action?.unasked ? 20_000 : m.action ? 6000 : 2600}
      onClose={(_, reason) => reason !== 'clickaway' && closeToast()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ pointerEvents: 'none', '& button': { pointerEvents: 'auto' }, top: 'var(--toast-top, auto)', bottom: `var(--toast-bottom, calc(var(--toast-base, 24px) + var(--toast-lift, 0px) + ${SAFE_BOTTOM})) !important`, left: { sm: `${middle === undefined ? '50%' : `${middle}px`} !important` } }}
    >
      <SnackbarContent
        data-testid={testId}
        message={m.text}
        action={
          m.action && (
            <Button testId={partOf.action(testId)} onClick={() => press(m)} sx={{ height: 44 }}>
              {m.action.label}
            </Button>
          )
        }
      />
    </Snackbar>
  )
}

/** 仅在写入成功后登记撤销。通过按钮或键盘撤销时都接住异步错误。 */
export async function withUndo(work: () => Promise<() => void | Promise<void>>, text: string, label: string, failure: Failure) {
  const result = await attempt(work, failure)
  if (result.ok) toast(text, { label, run: () => void background(result.value, { area: 'storage', code: 'storage.undo', level: 'error' }) })
}
