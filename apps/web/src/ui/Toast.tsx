import Snackbar from '@mui/material/Snackbar'
import SnackbarContent from '@mui/material/SnackbarContent'
import { create } from 'zustand'
import { partOf } from '../testids.ts'
import { Button } from './buttons.tsx'

interface Action {
  label: string
  run(): void
  /** 按钮不是“撤销”、但也能反悔的，写上怎么反悔，给 Ctrl Z 用 */
  undo?(): void
}
interface Message {
  id: number
  text: string
  action?: Action | undefined
  open: boolean
}
const useToast = create<Message>(() => ({ id: 0, text: '', open: false }))

/** 说一声做了什么。能反悔的事都带一个“撤销” */
export function toast(text: string, action?: Action) {
  useToast.setState((s) => ({ id: s.id + 1, text, action, open: true }))
}
export const closeToast = () => useToast.setState({ open: false })
/** 键盘上的撤销和提示里的是同一个 */
export function undoToast(): boolean {
  const { open, action } = useToast.getState()
  if (!open || !action) return false
  closeToast()
  if (action.undo) action.undo()
  else action.run()
  return true
}

export function Toaster({ testId }: { testId: string }) {
  const m = useToast()
  return (
    <Snackbar
      key={m.id}
      open={m.open}
      autoHideDuration={m.action ? 6000 : 2600}
      onClose={(_, reason) => reason !== 'clickaway' && closeToast()}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{ bottom: 'calc(var(--toast-base, 24px) + var(--toast-lift, 0px) + env(safe-area-inset-bottom, 0px)) !important' }}
    >
      <SnackbarContent
        data-testid={testId}
        message={m.text}
        action={
          m.action && (
            <Button
              testId={partOf.action(testId)}
              onClick={() => {
                closeToast()
                m.action?.run()
              }}
              sx={{ height: 44 }}
            >
              {m.action.label}
            </Button>
          )
        }
      />
    </Snackbar>
  )
}
