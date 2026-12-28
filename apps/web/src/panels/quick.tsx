import { styled } from '@mui/material/styles'
import type { DesktopLookup, QuickBridge, QuickState } from '@yuibook/shared/desktop'
import { useEffect, useMemo, useState } from 'react'
import { ids } from '../testids.ts'
import { corner, role, typeSize } from '../theme/index.ts'
import { Button, IconButton, SkeletonLines, TextInput } from '../ui/index.ts'
import { bridgeOf, openPanel } from './panel.tsx'

const Root = styled('section')({
  padding: '12px 16px 16px',
  maxHeight: 600,
  overflowY: 'auto',
  background: role('surface'),
  color: role('on-surface'),
  '& > header': { display: 'flex', alignItems: 'center', gap: 6, minHeight: 32, WebkitAppRegion: 'drag', userSelect: 'none', '& > b': { flex: 1, fontSize: typeSize.bodySmall, fontWeight: 600 }, '& button': { WebkitAppRegion: 'no-drag' } },
  '& img': { display: 'block', width: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: corner.surface, margin: '8px 0' },
  '& > small': { display: 'block', margin: '8px 0', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > h2': { margin: '6px 0 4px', fontSize: typeSize.subtitle, lineHeight: '28px', fontWeight: 600, overflowWrap: 'anywhere' },
  '& > p': { margin: '4px 0', fontSize: typeSize.body, lineHeight: '24px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '& > footer': { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 12 },
})

/** 读到的先给人看。按了“查询”才交给主窗口去查，关掉就丢掉 */
function Quick({ state: { draft, answer, text }, bridge }: { state: QuickState; bridge: QuickBridge }) {
  const [typed, type] = useState('')
  const [fresh, restart] = useState(false)
  const image = draft?.kind === 'image' && !fresh ? draft : null
  // 每按一次快捷键都是新的内容，上一次打的字不留
  useEffect(() => {
    type(draft?.kind === 'text' ? draft.text : '')
    restart(false)
  }, [draft])
  const url = useMemo(() => image && URL.createObjectURL(new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.type })), [image])
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])
  const ready: DesktopLookup | null = image ?? (typed.trim() ? { kind: 'text', text: typed.trim().slice(0, 2000) } : null)
  const submit = () => ready && void bridge.submit(ready)
  const shown = fresh ? null : answer
  return (
    <Root data-testid={ids.panel.quick} data-state={shown?.state ?? 'draft'} aria-label={text.title}>
      <header>
        <b>{text.title}</b>
        <IconButton testId={ids.panel.quickClose} icon="close" label={text.close ?? ''} onClick={() => void bridge.close()} />
      </header>
      {!shown && (
        <>
          {url ? (
            <img data-testid={ids.panel.quickImage} src={url} alt={text.image} />
          ) : (
            <TextInput
              testId={ids.panel.quickInput}
              label={text.text ?? ''}
              value={typed}
              multiline
              maxRows={6}
              autoFocus
              fullWidth
              look="field"
              onChange={type}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
                e.preventDefault()
                submit()
              }}
            />
          )}
          {!draft && <small>{text.empty}</small>}
          <small>{text.cost}</small>
          <footer>
            {url && (
              <Button testId={ids.panel.quickRemove} onClick={() => restart(true)}>
                {text.removeImage}
              </Button>
            )}
            <Button testId={ids.panel.quickSubmit} variant="filled" disabled={!ready} onClick={submit}>
              {text.submit}
            </Button>
          </footer>
        </>
      )}
      {shown?.state === 'asking' && (
        <div role="status" aria-label={text.asking} style={{ display: 'grid', gap: 10 }}>
          <small>{text.asking}</small>
          <SkeletonLines widths={[86, 65, 94]} />
        </div>
      )}
      {shown?.state === 'failed' && (
        <>
          <h2>{text.failed}</h2>
          <p role="alert">{shown.problem}</p>
        </>
      )}
      {shown?.state === 'done' && (
        <>
          <h2 data-testid={ids.panel.quickTitle}>{shown.title}</h2>
          {shown.lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 顺序不会变，内容可能一样
            <p key={i}>{line}</p>
          ))}
        </>
      )}
      {shown && shown.state !== 'asking' && (
        <footer>
          <Button testId={ids.panel.quickAgain} onClick={() => restart(true)}>
            {text.again}
          </Button>
          {shown.favorite !== null && (
            <Button testId={ids.panel.quickFavorite} icon="bookmark" pressed={shown.favorite} disabled={shown.favorite} onClick={() => void bridge.favorite()}>
              {shown.favorite ? text.favorited : text.favorite}
            </Button>
          )}
          <Button testId={ids.panel.quickOpen} variant="tonal" onClick={() => void bridge.open()}>
            {text.open}
          </Button>
        </footer>
      )}
    </Root>
  )
}
const bridge = bridgeOf<QuickBridge>('yuibookQuick')
if (bridge)
  openPanel(
    bridge,
    () => void bridge.close(),
    (state) => <Quick state={state} bridge={bridge} />,
  )
