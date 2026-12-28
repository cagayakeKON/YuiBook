import { styled } from '@mui/material/styles'
import type { DesktopCommand, MiniBridge, MiniState } from '@yuibook/shared/desktop'
import { useState } from 'react'
import { ids } from '../testids.ts'
import { corner, ellipsis, role, typeSize } from '../theme/index.ts'
import { Button, IconButton } from '../ui/index.ts'
import { bridgeOf, fill, openPanel } from './panel.tsx'

const RATES = [0.75, 1, 1.25, 1.5]
const Root = styled('section')({
  position: 'relative',
  padding: '10px 14px 12px',
  background: role('surface'),
  color: role('on-surface'),
  // 没有边框的窗口，按住空白的地方拖动
  WebkitAppRegion: 'drag',
  userSelect: 'none',
  '& button': { WebkitAppRegion: 'no-drag' },
  '& > header': { display: 'flex', alignItems: 'center', gap: 6, '& > span': { flex: 1, minWidth: 0, fontSize: typeSize.captionSmall, lineHeight: '20px', color: role('on-surface-variant'), ...ellipsis } },
  '& > p': { margin: '2px 0 0', fontSize: typeSize.body, lineHeight: '26px', fontWeight: 500, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3, overflow: 'hidden', overflowWrap: 'anywhere' },
  '& > p + p': { fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant') },
  '& > .line': {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    margin: '8px 0 6px',
    fontSize: typeSize.captionSmall,
    color: role('on-surface-variant'),
    fontVariantNumeric: 'tabular-nums',
    '& > progress': { flex: 1, height: 4, border: 0, borderRadius: corner.pill, overflow: 'hidden', appearance: 'none', '&::-webkit-progress-bar': { background: role('outline-variant') }, '&::-webkit-progress-value': { background: role('primary') } },
  },
  '& > .controls': { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 },
})
const clock = (seconds: number) => {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return [...(h ? [h, String(m).padStart(2, '0')] : [m]), String(s).padStart(2, '0')].join(':')
}

/** 看到的和主窗口是同一份，按钮只发指令，真正播放的只有主窗口那一个 */
function Mini({ state: { playing: now, text }, bridge }: { state: MiniState; bridge: MiniBridge }) {
  const [translated, translate] = useState(false)
  const send = (command: DesktopCommand) => void bridge.send(command)
  const close = <IconButton testId={ids.panel.miniClose} icon="close" label={text.close ?? ''} onClick={() => void bridge.close()} />
  if (!now)
    return (
      <Root data-testid={ids.panel.mini} aria-label={text.title}>
        <header>
          <span>{text.title}</span>
          {close}
        </header>
        <p>{text.empty}</p>
      </Root>
    )
  const rate = RATES[(RATES.indexOf(now.rate) + 1) % RATES.length] ?? 1
  return (
    <Root data-testid={ids.panel.mini} data-state={now.playing ? 'playing' : 'paused'} aria-label={text.title}>
      <header>
        <span title={now.title}>{[now.title, now.chapter].filter(Boolean).join(' · ')}</span>
        <IconButton testId={ids.panel.miniShow} icon="book" label={text.show ?? ''} onClick={() => send({ name: 'show' })} />
        {close}
      </header>
      <p data-testid={ids.panel.miniSentence}>{now.sentence}</p>
      {translated && now.translation && <p data-testid={ids.panel.miniTranslation}>{now.translation}</p>}
      <div className="line">
        <progress max={Math.max(1, now.duration)} value={now.position} aria-label={text.title} />
        <span>{fill(text.position, { at: clock(now.position), all: clock(now.duration) })}</span>
      </div>
      <div className="controls">
        <Button testId={ids.panel.miniRate} size="small" aria-label={fill(text.speed, { rate: now.rate })} onClick={() => send({ name: 'rate', value: rate })}>
          {now.rate}×
        </Button>
        <IconButton testId={ids.panel.miniPrevious} size="medium" icon="previous" label={text.previous ?? ''} disabled={!now.previous} onClick={() => send({ name: 'previous' })} />
        <IconButton testId={ids.panel.miniToggle} size="medium" busy={now.playing && now.busy} icon={now.playing ? 'pause' : 'play'} label={(now.playing ? text.pause : text.play) ?? ''} onClick={() => send({ name: now.playing ? 'pause' : 'play' })} />
        <IconButton testId={ids.panel.miniNext} size="medium" icon="next" label={text.next ?? ''} disabled={!now.next} onClick={() => send({ name: 'next' })} />
        <IconButton testId={ids.panel.miniLoop} icon="loop" label={text.loop ?? ''} pressed={now.loop} onClick={() => send({ name: 'loop', value: now.loop ? 0 : 1 })} />
        <IconButton testId={ids.panel.miniGap} icon="gap" label={text.gap ?? ''} pressed={now.gap} onClick={() => send({ name: 'gap', value: now.gap ? 0 : 1 })} />
        <IconButton testId={ids.panel.miniTranslate} icon="translate" label={text.translation ?? ''} pressed={translated} disabled={!now.translation} onClick={() => translate(!translated)} />
      </div>
    </Root>
  )
}
const bridge = bridgeOf<MiniBridge>('yuibookMini')
if (bridge)
  openPanel(
    bridge,
    () => void bridge.close(),
    (state) => <Mini state={state} bridge={bridge} />,
  )
