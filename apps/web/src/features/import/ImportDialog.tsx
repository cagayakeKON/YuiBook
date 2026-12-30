import { styled } from '@mui/material/styles'
import { defaultLanguage, language, languages } from '@yuibook/languages'
import { type DragEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { STOCK_LOOKS } from '../../data/look.ts'
import { guess, likenessOf, unlikely } from '../../engine/text/index.ts'
import { paths, useGo } from '../../navigation.ts'
import { canDrop } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { bookFont, ellipsis, lineClamp, radius, role, typeSize } from '../../theme/index.ts'
import { type BookFace, BookText, Button, ChoiceRow, Cover, closeToast, Dialog, Field, FieldRow, Icon, NativePick, Segmented } from '../../ui/index.ts'
import { SafariImportGuide, usePwa, usePwaController } from '../pwa/index.ts'
import { PageProgress, PdfOptionsFold, PdfWarnings } from './PdfDetails.tsx'
import { chooseFile, closeImport, confirmImport, type Message, pasteText, retryFile, setImport, useImport } from './store.ts'

const Status = styled('p')({
  marginTop: 10,
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  fontVariantNumeric: 'tabular-nums',
  '&[data-look=error]': { color: role('error') },
})
const Language = styled(ChoiceRow)({ marginTop: 12, '& + &': { marginTop: 4 }, '& > p': { margin: 0, flex: '1 1 100%' } })
const Chapters = styled('div')({
  borderRadius: radius.field,
  background: role('surface-container'),
  maxHeight: 'min(24vh,220px)',
  overflow: 'hidden auto',
  scrollbarWidth: 'thin',
  padding: '10px 18px',
  marginTop: 16,
  '& li': {
    display: 'flex',
    gap: 12,
    fontSize: typeSize.bodySmall,
    lineHeight: '30px',
    '& > span': { flex: 1, ...ellipsis, minWidth: '3em' },
    '& > small': { flex: '0 1 auto', ...ellipsis, fontSize: typeSize.caption, color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  },
  '& li:not([data-kind=body])': { color: role('on-surface-variant') },
})
const Opening = styled('div')({ margin: '12px 0 0', fontSize: typeSize.body, lineHeight: '26px', '& > *': { display: 'block', ...lineClamp(2) } })
const Existing = styled('div')({
  marginTop: 14,
  padding: '14px 18px',
  borderRadius: radius.field,
  background: role('primary-container'),
  color: role('on-primary-container'),
  fontSize: typeSize.bodySmall,
  lineHeight: '24px',
  '& > div': { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 },
})

/** 第一步：选文件是大多数人要做的，只给它一个大按钮 */
const Choose = styled('div')({
  display: 'grid',
  justifyItems: 'center',
  marginTop: 16,
  padding: '40px 20px 24px',
  borderRadius: radius.outer,
  background: role('paper'),
  '& > svg': { width: 32, height: 32, marginBottom: 20, color: role('primary') },
  '& > p': { margin: '10px 0 0', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > button:last-child': { marginTop: 24 },
  '&[data-over]': { boxShadow: `inset 0 0 0 2px ${role('primary')}` },
})

interface ImportDialogProps {
  onOpenAccount?(): void
  onOpenCloud?(): void
  onOpenJobs?(): void
}

export function ImportDialog({ onOpenAccount, onOpenCloud, onOpenJobs }: ImportDialogProps = {}) {
  const { t } = useTranslation(['import', 'common'])
  const go = useGo()
  const pwaState = usePwa()
  const pwaController = usePwaController()
  const { open, step, progress, file, failedName, pasting, preview, cover, title, author, text, pdf, picked, explainLang, message, existing } = useImport()
  const picker = useRef<HTMLInputElement>(null)
  const pickTrigger = useRef<HTMLButtonElement>(null)
  const pasteField = useRef<HTMLElement>(null)
  const submitButton = useRef<HTMLButtonElement>(null)
  const [dots, setDots] = useState(false)
  const [over, setOver] = useState(false)
  const body = text
  const [expanded, setExpanded] = useState<typeof preview>(null)
  const likeness = useMemo(() => preview?.likeness ?? likenessOf(body), [preview, body])
  const guessed = preview ? preview.language : guess(likeness)
  const lang = picked ?? guessed
  // 打开导入弹窗时收起先前停留在底部的提示条，避免遮挡取消或导入按钮（撤销栈仍保留给键盘撤销）。
  useEffect(() => {
    if (open) closeToast()
  }, [open])
  // 读得快时不闪一下“正在读”
  useEffect(() => {
    if (step === 'idle') return setDots(false)
    const id = setTimeout(setDots, 200, true)
    return () => clearTimeout(id)
  }, [step])
  const autoName = Array.from(text.trim()).slice(0, 8).join('')
  const name = title.trim() || autoName
  const face: BookFace = {
    id: 'preview',
    title: name || t('titlePreview'),
    section: '',
    author: '',
    lang: language(lang ?? defaultLanguage.code),
    look: { ...STOCK_LOOKS.pick(name), focus: null, title: 'top' },
    cover: cover ? 'image' : 'title',
    image: cover?.image ?? '',
  }
  const dropped = (e: DragEvent) => {
    // 弹窗开着时，整个窗口不收文件，这一块自己收
    e.preventDefault()
    setOver(false)
    const [chosen] = e.dataTransfer.files
    if (chosen) void chooseFile(chosen)
  }
  const submit = async (again = false) => {
    const id = await confirmImport({ lang, title: name || t('unnamed'), again })
    if (id) {
      if (pwaState.guide === 'ios-safari' && !pwaState.standalone) pwaController.dismissImportGuide()
      go(paths.read(id))
    }
  }
  const focusPrimary = () => {
    if (!file && !pasting && !failedName) pickTrigger.current?.focus()
    else if (pasting) pasteField.current?.focus()
    else submitButton.current?.focus()
  }
  const say = (m: Message): string => {
    if (m.code === 'space') return t('problem.space', { size: m.size })
    return t(`problem.${m.code}`)
  }
  const languageName = (code: string) => t(`common:language.${code as keyof typeof import('@yuibook/locales').resources['zh-Hans']['common']['language']}`)
  const stats = () => {
    if (!preview) return body.trim() && t('characters', { count: body.replace(/\s/g, '').length })
    const { characters, images, lost } = preview
    const values = { chapters: preview.chapters.length, characters, images, lostCharacters: lost.characters, ruby: lost.ruby, lostImages: lost.images }
    const missing = Object.values(lost).some((n) => n > 0)
    // PDF 不读插图，说有几页比说“0 张插图”有用
    if (preview.pdf) return t(missing ? 'pdf.statsLost' : 'pdf.stats', { ...values, pages: preview.pdf.pages })
    return t(missing ? 'statsLost' : 'stats', values)
  }
  const languageHint = () => {
    if (message?.code === 'language') return say(message)
    const hasText = preview || body.trim()
    if (lang && hasText && unlikely(likeness, lang)) return t('language.unlikely', { language: languageName(lang) })
    if (guessed && !picked) return t('language.guessed', { language: languageName(guessed) })
    return !lang && hasText ? t('problem.language') : ''
  }
  const hint = languageHint()
  const wrong = message && message.code !== 'language' ? say(message) : null
  const input = (
    <input
      ref={picker}
      hidden
      type="file"
      accept=".epub,.pdf,.txt,application/epub+zip,application/pdf,text/plain"
      data-testid={ids.import.file}
      onChange={(e) => {
        const chosen = e.target.files?.[0]
        if (chosen) void chooseFile(chosen)
        e.target.value = ''
      }}
    />
  )
  const pick = () => picker.current?.click()
  const canRetryFile = file && !preview && step === 'idle'
  const safariGuide = (
    <SafariImportGuide
      hasDraft={Boolean(file || failedName || text.trim())}
      onContinue={focusPrimary}
      onOpenAccount={onOpenAccount}
      onOpenCloud={onOpenCloud}
      onOpenJobs={onOpenJobs}
    />
  )
  if (!file && !pasting && !failedName)
    return (
      <Dialog testId={ids.import.dialog} open={open} title={t('title')} onClose={closeImport} closeId={ids.import.cancel}>
        {safariGuide}
        <Choose data-over={over ? '' : undefined} onDragOver={() => setOver(true)} onDragLeave={() => setOver(false)} onDrop={dropped}>
          <Icon name="book" />
          <Button ref={pickTrigger} testId={ids.import.pickFile} variant="filled" size="large" onClick={pick}>
            {t('file')}
          </Button>
          {canDrop() && <p>{t('dropHere')}</p>}
          <Button testId={ids.import.clearFile} onClick={pasteText}>
            {t('noFile')}
          </Button>
        </Choose>
        {wrong && (
          <Status role="alert" data-testid={ids.import.status} data-state="error" data-look="error">
            {wrong}
          </Status>
        )}
        {input}
      </Dialog>
    )
  return (
    <Dialog
      testId={ids.import.dialog}
      open={open}
      size="wide"
      title={t('title')}
      description={file?.name || failedName || t('nameHint')}
      onClose={closeImport}
      onSubmit={() => void submit()}
      aside={preview ? <Cover face={face} /> : null}
      actions={
        <>
          <Button testId={ids.import.cancel} onClick={closeImport}>
            {t('common:action.cancel')}
          </Button>
          <Button
            ref={submitButton}
            testId={ids.import.submit}
            variant="filled"
            type="submit"
            disabled={step !== 'idle' || !lang || (!preview && !text.trim())}
          >
            {t('submit')}
          </Button>
        </>
      }
    >
      {safariGuide}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', alignItems: 'center', marginTop: 16 }}>
        <Button ref={pickTrigger} testId={ids.import.pickFile} variant="tonal" disabled={step === 'starting'} onClick={pick}>
          {file || failedName ? t('otherFile') : t('file')}
        </Button>
        {canRetryFile && (
          <Button testId={ids.import.retryFile} variant="filled" disabled={step !== 'idle'} onClick={() => void retryFile()}>
            {t('retryFile')}
          </Button>
        )}
        {(file || failedName) && (
          <Button testId={ids.import.clearFile} edge="start" disabled={step === 'starting'} onClick={pasteText}>
            {t('paste')}
          </Button>
        )}
      </div>
      {pasting && (
        <Field
          inputRef={pasteField}
          testId={ids.import.text}
          label={t('body')}
          value={text}
          onChange={(v) => setImport({ text: v, message: null })}
          lang={face.lang.code}
          area="clamp(92px,23dvh,210px)"
        />
      )}
      {preview && file?.plain && <Status>{t('readAsText', { extension: file.plain })}</Status>}
      <Status
        role="status"
        data-testid={ids.import.status}
        data-state={wrong ? 'error' : step === 'idle' ? 'ready' : 'loading'}
        data-look={wrong ? 'error' : undefined}
      >
        {wrong ? wrong : step !== 'idle' ? dots && t(step === 'reading' ? 'reading' : step === 'arranging' ? 'arranging' : 'starting') : stats()}
      </Status>
      {dots && progress && <PageProgress {...progress} />}
      {preview?.pdf && <PdfWarnings report={preview.pdf} />}
      {preview?.pdf && <PdfOptionsFold value={pdf} />}

      {preview && (
        <>
          {' '}
          <Opening data-testid={ids.import.opening}>
            {preview.opening.slice(0, 2).map((line, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 固定的两行
              <BookText key={n} lang={face.lang}>
                {line}
              </BookText>
            ))}
          </Opening>
        </>
      )}
      {(preview || pasting) && (
        <>
          {' '}
          <Language role="group" aria-label={t('language.title')}>
            <b>{t('language.title')}</b>
            <Segmented
              testId={ids.import.language}
              label={t('language.title')}
              value={lang ?? ''}
              onChange={(v) => setImport({ picked: v, message: null })}
              options={languages.map(({ code }) => ({ value: code, label: languageName(code) }))}
            />
            {hint && (
              <Status data-look={!lang ? 'error' : undefined} role={!lang ? 'alert' : undefined}>
                {hint}
              </Status>
            )}
          </Language>
          {explainLang && (
            <Language>
              <b>{t('common:explainLanguage')}</b>
              <NativePick
                testId={ids.import.explainLanguage}
                label={t('common:explainLanguage')}
                value={explainLang}
                onChange={(value) => setImport({ explainLang: value })}
              />
            </Language>
          )}
          <FieldRow>
            <Field
              testId={ids.import.title}
              label={t('name')}
              placeholder={autoName || t('optional')}
              value={title}
              onChange={(v) => setImport({ title: v })}
              lang={face.lang.code}
              maxLength={80}
            />
            <Field
              testId={ids.import.author}
              label={t('author')}
              value={author}
              onChange={(v) => setImport({ author: v })}
              lang={face.lang.code}
              placeholder={t('optional')}
            />
          </FieldRow>
        </>
      )}
      {preview && (
        <>
          {' '}
          <Chapters data-testid={ids.import.chapters} lang={face.lang.code} style={{ fontFamily: bookFont(face.lang) }}>
            <ol>
              {preview.chapters.map((c, n) =>
                expanded !== preview && preview.chapters.length > 6 && n >= 2 && n < preview.chapters.length - 2 ? (
                  n === 2 ? (
                    <li key="ellipsis" aria-hidden>
                      …
                    </li>
                  ) : null
                ) : (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 章的顺序不会变，标题可能一样
                  <li key={n} data-kind={c.kind}>
                    <span>{c.title || t('chapter', { n: n + 1 })}</span>
                    <small>{c.characters > 0 && t('characters', { count: c.characters })}</small>
                  </li>
                ),
              )}
            </ol>
          </Chapters>
          {preview.chapters.length > 6 && (
            <Button testId={ids.import.expand} edge="start" sx={{ mt: 1 }} onClick={() => setExpanded(expanded === preview ? null : preview)}>
              {expanded === preview ? t('collapse') : t('showChapters', { count: preview.chapters.length })}
            </Button>
          )}
        </>
      )}
      {existing && (
        <Existing role="alert">
          {t('existing.text')}
          <div>
            <Button
              testId={ids.import.openExisting}
              variant="filled"
              onClick={() => {
                closeImport()
                go(paths.read(existing))
              }}
            >
              {t('existing.open')}
            </Button>
            <Button testId={ids.import.importAgain} onClick={() => void submit(true)}>
              {t('existing.again')}
            </Button>
          </div>
        </Existing>
      )}
      {input}
    </Dialog>
  )
}
