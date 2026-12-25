import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type Ref, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { corner, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, TextInput } from '../../ui/index.ts'
import { useAskImage } from './AskForm.tsx'
import { lookup } from './store.ts'

const HomeForm = styled('form')({
  width: '100%',
})
/** 独立查询首页的一体化输入框：上半段多行输入，下半段独立操作行，绝不重叠 */
const Surface = styled('div')(({ theme }) => ({
  background: role('paper'),
  borderRadius: corner.surface,
  border: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)`,
  boxShadow: `0 3px 12px -8px color-mix(in srgb, ${role('on-surface')} 18%, transparent)`,
  cursor: 'text',
  transition: 'border-color .16s ease, box-shadow .16s ease',
  '&:focus-within': {
    borderColor: role('primary'),
    boxShadow: `0 0 0 2px color-mix(in srgb, ${role('primary')} 16%, transparent)`,
  },
  // 手机：20px 上左留白，54px 初始书写区，18px 间距到操作行
  '--composer-top': '20px',
  '--composer-side': '20px',
  '--composer-field': '54px',
  '--composer-gap': '18px',
  '--composer-font': `${typeSize.bodyLarge}px`,
  '@container lookup-main (max-width: 380px)': {
    '--composer-font': `${typeSize.body}px`,
  },
  [theme.breakpoints.up('sm')]: {
    '--composer-top': '24px',
    '--composer-side': '24px',
    '--composer-field': '72px',
    '--composer-gap': '20px',
    '--composer-font': `${typeSize.bodyLarge}px`,
  },
  '@container lookup-main (max-width: 480px)': {
    '--composer-top': '20px',
    '--composer-side': '20px',
    '--composer-field': '54px',
    '--composer-gap': '18px',
  },
}))
const WritingArea = styled('div')({
  padding: 'var(--composer-top) var(--composer-side) 0',
})
const ComposerInput = styled(TextInput)({
  width: '100%',
  display: 'block',
  '& .MuiInputBase-input': {
    display: 'block',
    width: '100%',
    minHeight: 'var(--composer-field)',
    fontSize: 'var(--composer-font)',
    lineHeight: '27px',
    letterSpacing: '.005em',
    color: role('on-surface'),
    overflowWrap: 'anywhere',
    outline: 'none',
    caretColor: role('primary'),
    scrollbarWidth: 'thin',
  },
  '& .MuiInputBase-input::placeholder': {
    color: role('on-surface-variant'),
    opacity: 0.85,
  },
})
const ActionRow = styled('div')(({ theme }) => ({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '8px 10px',
  marginTop: 'var(--composer-gap)',
  padding: '0 14px 14px var(--composer-side)',
  minHeight: 44,
  cursor: 'default',
  [theme.breakpoints.up('sm')]: {
    padding: '0 18px 16px var(--composer-side)',
  },
  '@container lookup-main (max-width: 480px)': {
    padding: '0 14px 14px var(--composer-side)',
  },
}))
const ImagePick = styled(Button)({
  height: 44,
  minHeight: 44,
  padding: '0 10px 0 8px',
  marginLeft: -8,
  borderRadius: corner.row,
  color: role('on-surface-variant'),
  fontSize: typeSize.caption,
  fontWeight: 500,
  backgroundColor: 'transparent',
  gap: 8,
  '& .MuiButton-startIcon': { margin: 0, '& > svg': { width: 22, height: 22, strokeWidth: 1.6 } },
  '@media (hover: hover)': {
    '&:hover': { color: role('primary'), backgroundColor: `color-mix(in srgb, ${role('primary')} 7%, transparent)` },
  },
})
const Spacer = styled('span')({ flex: 1, minWidth: 8, alignSelf: 'stretch', cursor: 'text' })
const EnterHint = styled('span')({
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  whiteSpace: 'nowrap',
  '@container lookup-main (max-width: 500px)': { display: 'none' },
})
const SubmitPill = styled(Button)({
  height: 44,
  minHeight: 44,
  minWidth: 80,
  padding: '0 22px',
  borderRadius: corner.pill,
  fontSize: typeSize.bodySmall,
  fontWeight: 600,
  letterSpacing: '.03em',
  '&.Mui-disabled': {
    opacity: 1,
    backgroundColor: `light-dark(${role('surface-container')}, ${role('surface-container-high')})`,
    color: role('on-surface-variant'),
  },
})
const Disclosure = styled('p')({
  margin: '10px 4px 0',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 6,
  fontSize: typeSize.captionSmall,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  textWrap: 'pretty',
  '& > svg': { flex: 'none', marginTop: 2.5, width: 15, height: 15 },
})

interface HomeComposerProps {
  value: string
  onChange(value: string): void
  inputRef?: Ref<HTMLTextAreaElement>
}
/** 独立查询首页的输入区：无深色底、无开头问号气泡、无放大镜 */
export function HomeComposer({ value, onChange, inputRef }: HomeComposerProps) {
  const { t } = useTranslation('lookup')
  const wide = useMediaQuery('(min-width: 600px) and (hover: hover)')
  const internalRef = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const askImage = useAskImage(null)
  const submit = () => {
    if (value.trim()) void lookup.ask(value, { bookId: null })
  }
  const setRefs = (el: HTMLTextAreaElement | null) => {
    internalRef.current = el
    if (typeof inputRef === 'function') inputRef(el)
    else if (inputRef && 'current' in inputRef) (inputRef as { current: HTMLTextAreaElement | null }).current = el
  }
  return (
    <HomeForm
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <Surface
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('button, textarea, input')) internalRef.current?.focus({ preventScroll: true })
        }}
      >
        <WritingArea>
          <ComposerInput
            testId={ids.lookup.input}
            label={t('ask.label')}
            multiline
            maxRows={6}
            value={value}
            onChange={onChange}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              submit()
            }}
            placeholder={wide ? t('ask.hintComposerDesktop') : t('ask.hintComposer')}
            inputRef={setRefs}
            input={{ autoCapitalize: 'off', spellCheck: false, enterKeyHint: 'search' }}
          />
        </WritingArea>
        <ActionRow>
          <ImagePick testId={ids.lookup.image} icon="photo" onClick={() => file.current?.click()}>
            {t('ask.imageLabel')}
          </ImagePick>
          <Spacer />
          <EnterHint>{t('ask.enterHint')}</EnterHint>
          <SubmitPill testId={ids.lookup.submit} variant="filled" type="submit" disabled={!value.trim()}>
            {t('ask.submit')}
          </SubmitPill>
        </ActionRow>
      </Surface>
      <Disclosure>
        <Icon name="shield" size={15} />
        <span>{t('ask.imageHint')}</span>
      </Disclosure>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        data-testid={ids.lookup.file}
        onChange={(e) => {
          const picked = e.target.files?.[0]
          if (picked) askImage(picked)
          e.target.value = ''
        }}
      />
    </HomeForm>
  )
}

const CompactForm = styled('form')({
  flex: 1,
  minWidth: 0,
})
const CompactPill = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  minHeight: 48,
  padding: '3px 5px 3px 16px',
  borderRadius: corner.surface,
  background: role('paper'),
  border: `1px solid color-mix(in srgb, ${role('outline-variant')} 72%, transparent)`,
  transition: 'border-color .16s ease, box-shadow .16s ease',
  '&:focus-within': {
    borderColor: role('primary'),
    boxShadow: `0 0 0 2px color-mix(in srgb, ${role('primary')} 14%, transparent)`,
  },
})
const CompactInput = styled(TextInput)({
  flex: 1,
  minWidth: 0,
  minHeight: 44,
  '& .MuiInputBase-input': {
    fontSize: typeSize.body,
    lineHeight: '24px',
    padding: '8px 0',
    outline: 'none',
    caretColor: role('primary'),
  },
  '& .MuiInputBase-input::placeholder': {
    color: role('on-surface-variant'),
    opacity: 0.85,
  },
})
const CompactSubmit = styled(IconButton)({
  width: 40,
  height: 40,
  borderRadius: '50%',
  backgroundColor: role('primary'),
  color: role('on-primary'),
  '&:hover': { backgroundColor: role('primary') },
  '&.Mui-disabled': {
    opacity: 1,
    backgroundColor: `light-dark(${role('surface-container')}, ${role('surface-container-high')})`,
    color: role('on-surface-variant'),
  },
})

interface CompactAskFormProps {
  value: string
  onChange(value: string): void
  onFocusChange?(focused: boolean): void
}
/** 结果页顶部的紧凑新查询框 */
export function CompactAskForm({ value, onChange, onFocusChange }: CompactAskFormProps) {
  const { t } = useTranslation('lookup')
  const file = useRef<HTMLInputElement>(null)
  const askImage = useAskImage(null)
  const submit = () => {
    if (value.trim()) void lookup.ask(value, { bookId: null })
  }
  return (
    <CompactForm
      onFocus={() => onFocusChange?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocusChange?.(false)
      }}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <CompactPill>
        <CompactInput
          testId={ids.lookup.input}
          label={t('ask.label')}
          multiline
          maxRows={3}
          value={value}
          onChange={onChange}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            submit()
          }}
          placeholder={t('ask.other')}
          input={{ autoCapitalize: 'off', spellCheck: false, enterKeyHint: 'search' }}
        />
        <IconButton testId={ids.lookup.image} icon="photo" size="medium" label={t('ask.image')} hint={t('ask.imageHint')} onClick={() => file.current?.click()} />
        <CompactSubmit testId={ids.lookup.submit} disabled={!value.trim()} icon="send" type="submit" label={t('ask.submit')} />
      </CompactPill>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        data-testid={ids.lookup.file}
        onChange={(e) => {
          const picked = e.target.files?.[0]
          if (picked) askImage(picked)
          e.target.value = ''
        }}
      />
    </CompactForm>
  )
}
