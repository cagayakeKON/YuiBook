import type { Messages } from '@yuibook/locales'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { diagnostics, type LogLine } from '../diagnostics.ts'
import { ids } from '../testids.ts'
import { Button } from './buttons.tsx'

/** 屏幕与剪贴板共用同一个脱敏快照，说明文字随界面语言切换。 */
export function useLogDetails() {
  const { t } = useTranslation()
  return (line: LogLine) => `${line.details} · ${t(`diagnostics.events.${line.code.replaceAll('.', '_') as keyof Messages['common']['diagnostics']['events']}`)}${line.trace ? ` · ${line.trace}` : ''}`
}

/** 启动失败时也可复制。剪贴板受限或内容太长时提供只读文本供手动选择。 */
export function LogCopy({ lines, copyText }: { lines?: readonly LogLine[]; copyText: (text: string) => Promise<boolean> }) {
  const { t } = useTranslation()
  const details = useLogDetails()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState('')
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2200)
    return () => clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    if (manual) field.current?.select()
  }, [manual])
  const copy = async () => {
    const text = (lines ?? diagnostics.summary().lines).map((row) => `${row.date} ${row.time}  ${row.level.toUpperCase()}  ${details(row)}`).join('\n')
    if (!text || busy) return
    setBusy(true)
    const ok = await copyText(text)
    setBusy(false)
    setCopied(ok)
    setManual(ok ? '' : text)
  }
  return (
    <>
      <Button testId={ids.app.logCopy} variant={lines ? 'filled' : 'text'} disabled={busy || lines?.length === 0} busy={busy} icon={copied ? 'check' : 'copy'} onClick={copy} aria-live="polite">
        {copied ? t('message.copied') : t('diagnostics.copy')}
      </Button>
      {manual && (
        <div style={{ width: '100%', flexBasis: '100%' }}>
          <p role="alert" data-testid={ids.app.logFailure}>
            {t('diagnostics.manual')}
          </p>
          <textarea ref={field} data-testid={ids.app.logManual} readOnly rows={4} spellCheck={false} aria-label={t('diagnostics.title')} value={manual} style={{ display: 'block', width: '100%', userSelect: 'text', fontFamily: 'monospace', fontSize: 14 }} />
        </div>
      )}
    </>
  )
}
