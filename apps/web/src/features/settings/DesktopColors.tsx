import { styled } from '@mui/material/styles'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, matchThemeSwatch, parseThemeColor, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, Pressable, setThemeColorPreview, TextInput, useThemeColorPreview } from '../../ui/index.ts'

const Group = styled('div')({
  containerType: 'inline-size',
  marginTop: 18,
  '& header': { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0 8px' },
  '& b': { fontSize: typeSize.bodySmall, fontWeight: 550 },
  '& small': { marginLeft: 8, color: role('on-surface-variant'), fontWeight: 400, fontSize: typeSize.captionSmall },
})
const Follow = styled(Pressable)({
  '&&': { display: 'flex', alignItems: 'center', minHeight: 44, gap: 9, fontSize: typeSize.captionSmall, color: role('on-surface-variant'), borderRadius: corner.pill },
  '& i': { display: 'flex', width: 38, height: 23, borderRadius: corner.inner, padding: 3, background: role('outline') },
  '& i::before': { content: '""', width: 17, height: 17, background: role('surface'), borderRadius: corner.inner },
  '&[aria-pressed=true] i': { background: role('primary') },
  '&[aria-pressed=true] i::before': { marginLeft: 'auto', background: role('on-primary') },
})
const Palette = styled('div')({
  display: 'grid',
  gridTemplateColumns: 'repeat(10,minmax(0,1fr))',
  margin: '0 -3px',
  '& > div, & [role=radiogroup]': { display: 'contents' },
  '&&& button': { display: 'grid', placeItems: 'center', height: 44, width: '100%', minWidth: 0, padding: 0, borderRadius: '50%' },
  '&&& button > span': { display: 'grid', placeItems: 'center', width: 'clamp(21px,6.7cqi,32px)', height: 'auto', aspectRatio: '1', borderRadius: '50%', position: 'relative' },
  '&&& button[data-selected] > span': { boxShadow: '0 0 0 2px ' + role('surface') + ', 0 0 0 4px ' + role('primary') },
  '& .white': { background: 'linear-gradient(135deg,#fff 64%,#e8eaf6 64%)', color: '#3f51b5', border: '1px solid #ccd0dc' },
  '& .custom': { background: 'conic-gradient(#ec8288,#fbbc60,#86be80,#5cbbce,#6277c8,#b27ad3,#ec8288)', color: role('on-surface') },
  '& .custom::before': { position: 'absolute', content: '""', inset: '15%', borderRadius: '50%', background: role('paper') },
  '& .custom svg': { position: 'relative' },
  '@container (max-width:439px)': { gridTemplateColumns: 'repeat(5,1fr)', '&&& button > span': { width: 30 } },
})
const Editor = styled('div')({
  marginTop: 12,
  padding: '7px 10px',
  borderRadius: corner.control,
  background: role('paper'),
  border: '1px solid ' + role('outline-variant'),
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  flexWrap: 'wrap',
  '& input[type=color]': { padding: 2, width: 44, height: 44, border: 0, background: 'none', cursor: 'pointer' },
  '& button': { minHeight: 44 },
  '& .MuiInputBase-root': { width: 94, fontSize: typeSize.bodySmall },
  '& input': { paddingInline: 4, minHeight: 44, boxSizing: 'border-box' },
  '& [role=alert]': { width: '100%', fontSize: typeSize.captionSmall, color: role('error') },
})
const WHITE = '#ffffff'
export function DesktopColors({ select, initialColor, children }: { select: (color: string | null) => void; initialColor: string; children: ReactNode }) {
  const { t } = useTranslation(['settings', 'common'])
  const value = useSettings((s) => s.themeColor)
  const [draft, setDraft] = useState<string | null>(null)
  const previous = useRef(WHITE)
  const open = useRef<HTMLButtonElement>(null)
  const hex = parseThemeColor(draft)
  const current = useThemeColorPreview((s) => s.color) ?? value
  const swatch = matchThemeSwatch(current)
  const white = current === WHITE
  const custom = !!current && !white && !swatch
  const name = white ? t('desktop.white') : swatch ? t(`themeColor.swatches.${swatch.id}`) : current?.toUpperCase()
  useEffect(() => {
    if (value) previous.current = value
    setDraft(null)
    setThemeColorPreview(null)
  }, [value])
  useEffect(() => () => setThemeColorPreview(null), [])
  const preview = (input: string) => {
    const code = input.startsWith('#') ? input : '#' + input
    setDraft(code)
    setThemeColorPreview(parseThemeColor(code))
  }
  const end = (apply: boolean) => {
    if (apply && hex) select(hex)
    setDraft(null)
    setThemeColorPreview(null)
    open.current?.focus({ preventScroll: true })
  }
  return (
    <Group>
      <header>
        <b>
          {t('themeColor.label')}
          {name && <small data-testid={ids.settings.themeColorValue}>{name}</small>}
        </b>
        <Follow
          data-testid={ids.settings.themeColor}
          data-id="book"
          aria-pressed={!value}
          onClick={() => {
            setDraft(null)
            select(value ? null : previous.current)
          }}
        >
          {t('themeColor.followBook')}
          <i />
        </Follow>
      </header>
      <Palette
        onClickCapture={(e) => {
          if ((e.target as Element).closest('[data-id]')) setDraft(null)
        }}
        onKeyDown={(e) => {
          if (['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) setDraft(null)
        }}
      >
        <Pressable data-testid={ids.settings.themeColor} data-id="white" aria-pressed={white} aria-label={t('desktop.white')} title={t('desktop.white')} data-selected={white ? '' : undefined} onClick={() => select(WHITE)}>
          <span className="white">{white && <Icon name="check" size={16} />}</span>
        </Pressable>
        {children}
        <Pressable ref={open} data-testid={ids.settings.colors} aria-label={t('themeColor.customColor')} aria-expanded={draft !== null} data-selected={custom ? '' : undefined} title={t('themeColor.customColor')} onClick={() => (draft !== null ? end(false) : setDraft(initialColor.toUpperCase()))}>
          <span className="custom">{custom ? <Icon name="check" size={15} /> : <Icon name="plus" size={15} />}</span>
        </Pressable>
      </Palette>
      {draft !== null && (
        <Editor
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              end(false)
            }
          }}
        >
          <input type="color" data-testid={ids.settings.themeColorCustom} aria-label={t('themeColor.customColor')} value={hex ?? initialColor} onChange={(e) => preview(e.target.value.toUpperCase())} />
          <TextInput
            testId={ids.settings.colorHex}
            label={t('desktop.hex')}
            input={{ maxLength: 7, 'aria-invalid': !hex }}
            value={draft}
            onChange={preview}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hex) end(true)
            }}
          />
          <Button testId={ids.settings.colorCancel} size="small" sx={{ ml: 'auto' }} onClick={() => end(false)}>
            {t('common:action.cancel')}
          </Button>
          <Button testId={ids.settings.colorApply} size="small" variant="filled" disabled={!hex} onClick={() => end(true)}>
            {t('desktop.apply')}
          </Button>
          {!hex && (
            <div role="alert" data-testid={ids.settings.colorError}>
              {t('desktop.invalid')}
            </div>
          )}
        </Editor>
      )}
    </Group>
  )
}
