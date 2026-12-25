import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { type Ref, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { Icon, IconButton, TextInput, toast } from '../../ui/index.ts'
import { lookup } from './store.ts'

const Form = styled('form')({ flex: 1, '&[data-hero]': { flex: 'none', width: 'min(720px,100%)' }, '& > .MuiInputBase-root': { width: '100%' } })

/** 打开一张图片去查。打不开时说一声 */
export function useAskImage(bookId?: string | null): (file: Blob) => void {
  const { t } = useTranslation()
  return (file) =>
    void lookup.askImage(file, bookId).then((ok) => {
      if (!ok) toast(t('message.badImage'))
    })
}

interface AskFormProps {
  bookId?: string | null
  /** 查询首页上的大输入框 */
  hero?: boolean
  value: string
  onChange(value: string): void
  inputRef?: Ref<HTMLTextAreaElement>
}
/** 单词、短语、句子、图片都从这一个输入框进来 */
export function AskForm({ hero = false, value, onChange, inputRef, bookId = null }: AskFormProps) {
  const { t } = useTranslation('lookup')
  const narrow = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  // 空着的时候提示要在一行里放得下
  const tiny = useMediaQuery('(max-width: 375px)')
  const file = useRef<HTMLInputElement>(null)
  const askImage = useAskImage(bookId)
  const submit = () => {
    if (value.trim()) void lookup.ask(value, { bookId })
  }
  return (
    <Form
      data-hero={hero ? '' : undefined}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <TextInput
        testId={ids.lookup.input}
        label={t('ask.label')}
        look="search"
        size={hero ? 'hero' : 'medium'}
        multiline
        maxRows={hero ? 6 : 3}
        value={value}
        onChange={onChange}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
          e.preventDefault()
          submit()
        }}
        placeholder={!hero ? t('ask.other') : tiny ? t('ask.hintTiny') : narrow ? t('ask.hintShort') : t('ask.hint')}
        {...(inputRef ? { inputRef } : {})}
        input={{ autoCapitalize: 'off', spellCheck: false, enterKeyHint: 'search' }}
        startAdornment={<Icon name="ask" size={22} />}
        endAdornment={
          <>
            <IconButton testId={ids.lookup.image} icon="image" label={t('ask.image')} hint={t('ask.imageHint')} onClick={() => file.current?.click()} />
            <IconButton testId={ids.lookup.submit} disabled={!value.trim()} icon="send" type="submit" tone={hero ? 'accent' : 'plain'} label={t('ask.submit')} />
          </>
        }
      />
      {hero && <small style={{ display: 'block', marginTop: 10, lineHeight: '20px', opacity: 0.86 }}>{t('ask.imageHint')}</small>}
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
    </Form>
  )
}
