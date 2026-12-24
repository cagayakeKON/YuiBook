import { styled } from '@mui/material/styles'
import { BarChart, type BarProps } from '@mui/x-charts/BarChart'
import { createContext, useContext, useRef } from 'react'
import { elevation, fonts, radius, role } from '../theme/index.ts'

/** 图里的一种。颜色固定跟着它走，少了别的也不换 */
export interface Part {
  id: string
  label: string
  color: string
  values: readonly number[]
}
interface StackedBarsProps {
  testId: string
  /** 念给读屏软件听的一句话。每一根的数字在旁边的表格里 */
  label: string
  parts: readonly Part[]
  /** 下面写的，和指着时写的 */
  slots: readonly { id: string; tick: string; title: string }[]
  /** 左边的刻度，和指着时每一种的数字 */
  tick(value: number): string
  format(value: number): string
  /** 选中的那一根。别的变淡 */
  chosen: string | null
  onChoose(id: string): void
  onSlide?(id: string): void
}

const Chosen = createContext<number | null>(null)
/** 一段。上下两段之间留 2 像素，不靠颜色也分得开 */
function Block({ seriesId: _s, dataIndex, ownerState: _o, xOrigin: _x, yOrigin, skipAnimation: _a, layout: _l, color: _c, ...rect }: BarProps) {
  const chosen = useContext(Chosen)
  if (rect.height <= 0) return null
  const gap = rect.y + rect.height < yOrigin - 0.5 ? 2 : 0
  return <rect {...rect} height={Math.max(1, rect.height - gap)} opacity={chosen === null || chosen === dataIndex ? 1 : 0.35} />
}

/** 叠起来的柱子。只有打开用量时才取这个文件，所以不从 ui/index.ts 出去 */
export default function StackedBars({ testId, label, parts, slots, tick, format, chosen, onChoose, onSlide }: StackedBarsProps) {
  const drag = useRef<{ x: number; moved: boolean } | null>(null)
  const at = slots.findIndex((s) => s.id === chosen)
  const titles = new Map(slots.map((s) => [s.id, s]))
  const sum = (i: number) => parts.reduce((n, p) => n + (p.values[i] ?? 0), 0)
  const few = slots.length < 10
  return (
    <Chosen value={at < 0 ? null : at}>
      <Root
        role="img"
        aria-label={label}
        data-testid={testId}
        onPointerDown={(e) => {
          if (onSlide && e.isPrimary) drag.current = { x: e.clientX, moved: false }
        }}
        onPointerMove={(e) => {
          const start = drag.current
          if (!start || !e.buttons || !e.isPrimary || (!start.moved && Math.abs(start.x - e.clientX) < 5)) return
          start.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          const bounds = e.currentTarget.getBoundingClientRect()
          const x = (e.clientX - bounds.left - AXIS) / Math.max(1, bounds.width - AXIS - 20)
          const id = slots[Math.max(0, Math.min(slots.length - 1, Math.floor(x * slots.length)))]?.id
          if (id) onSlide?.(id)
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
      >
        <BarChart
          height={HEIGHT}
          margin={{ top: 12, right: 20, bottom: 0, left: 0 }}
          series={parts.map((p) => ({ id: p.id, label: p.label, color: p.color, data: [...p.values], stack: 'all', valueFormatter: (v) => (v ? format(v) : null) }))}
          xAxis={[
            {
              data: slots.map((s) => s.id),
              scaleType: 'band',
              categoryGapRatio: few ? 0.55 : slots.length < 20 ? 0.45 : 0.25,
              disableLine: true,
              disableTicks: true,
              height: 28,
              tickLabelStyle: TICK,
              // 30 天时每 5 天写一个，今天一定写
              tickLabelInterval: slots.length > 20 ? (_, i) => (slots.length - 1 - i) % 5 === 0 : 'auto',
              tickLabelMinGap: 14,
              valueFormatter: (id: string, { location }) => {
                const s = titles.get(id)
                return location === 'tooltip' ? `${s?.title ?? ''}  ${format(sum(slots.findIndex((x) => x.id === id)))}` : (s?.tick ?? '')
              },
            },
          ]}
          yAxis={[{ width: AXIS, tickLabelStyle: TICK, tickNumber: 4, disableLine: true, disableTicks: true, valueFormatter: (v: number) => tick(v) }]}
          grid={{ horizontal: true }}
          borderRadius={4}
          hideLegend
          skipAnimation
          disableKeyboardNavigation
          slots={{ bar: Block }}
          slotProps={{ tooltip: { trigger: 'axis', position: 'top', sx: TIP } }}
          onAxisClick={(_, data) => {
            const id = data && slots[data.dataIndex]?.id
            if (id && !drag.current?.moved) onChoose(id)
          }}
        />
      </Root>
    </Chosen>
  )
}
const AXIS = 60
const HEIGHT = 220
/** 要写在这里，图才知道一个日期有多宽，挤的时候少写几个 */
const TICK = { fontFamily: fonts.ui, fontSize: 12, fontWeight: 400 }
/** 指着时浮出来的数字。手指点了以后，下面的数字会变成那一天的，不用再浮出来 */
const TIP = {
  '@media (hover: none)': { display: 'none' },
  '& .MuiChartsTooltip-paper': { border: 0, borderRadius: `${radius.row}px`, background: role('paper'), boxShadow: elevation.float, padding: '10px 14px', marginBottom: '8px' },
  '& .MuiChartsTooltip-table': { borderSpacing: 0, '& caption': { border: 0, padding: '0 0 4px', fontSize: 14, fontWeight: 500, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' } },
  '& .MuiChartsTooltip-cell': { padding: '3px 0', fontSize: 14, lineHeight: '20px', '& p': { fontSize: 14 } },
  '& .MuiChartsTooltip-valueCell': { paddingLeft: '20px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' },
}
const Root = styled('div')({
  height: HEIGHT,
  cursor: 'pointer',
  touchAction: 'pan-y',
  '& .MuiChartsAxis-tickLabel': { fill: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& .MuiChartsGrid-line': { stroke: role('outline-variant'), strokeWidth: 1, strokeDasharray: 'none' },
  '& .MuiChartsAxisHighlight-root': { fill: role('on-surface'), fillOpacity: 0.06, rx: radius.small },
})
