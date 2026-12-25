import { styled } from '@mui/material/styles'
import { defaultLanguage, detectLanguage } from '@yuibook/languages'
import { favoriteKinds } from '@yuibook/shared'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { draftOf, type FavoriteForm, faceOf, favoritePlace, formOf, getData, isFromBook, knownWord, nativeLang, run, saveFavorite, useData } from '../../data/index.ts'
import { type EditFavorite, editFavoriteDialog, SaveActions, useCloseDraft } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { BookText, Button, Dialog, Field, FieldRow, Seal, Segmented, toast } from '../../ui/index.ts'
import { TagChips } from './Tags.tsx'

const Head = styled('div')({
  '& > b': { display: 'block', fontSize: typeSize.headingLarge, lineHeight: '48px', fontWeight: 600, overflowWrap: 'anywhere', color: role('on-surface') },
  '& > p': { display: 'flex', alignItems: 'center', gap: 8, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > p > [lang]': { marginRight: 8 },
})
const Kinds = styled(Segmented<FavoriteForm['kind']>)({ display: 'flex', margin: '18px 0 -2px' })
const TagsLabel = styled('p')(({ theme }) => ({ ...theme.typography.body2, color: role('on-surface-variant'), margin: '18px 0 10px' }))
const Hint = styled('p')({ fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), marginTop: 14, '&:empty': { marginTop: 0 }, '&[role=alert]': { color: role('error') } })

const BLANK: FavoriteForm = { kind: 'word', text: '', reading: '', meaning: '', detail: '', example: '', translation: '' }

/** 打字时就先填好书里有的读音和意思。用户自己写过的不动 */
function useForm({ draft, text = '', kind = 'word', explainLang }: EditFavorite) {
  const [native] = useState(() => explainLang ?? nativeLang())
  const suggest = (f: FavoriteForm) => {
    const found = f.kind === 'word' ? knownWord(getData(), f.text, '', native) : null
    return { reading: found?.reading ?? '', meaning: found?.meaning ?? '' }
  }
  const [start] = useState(() => {
    const form = draft ? formOf(getData(), draft) : { ...BLANK, text, kind }
    const filled = draft ? { reading: '', meaning: '' } : suggest(form)
    return { form: draft ? form : { ...form, ...filled }, filled }
  })
  const [{ form, filled }, setState] = useState(start)
  const change = (part: Partial<FavoriteForm>) =>
    setState((s) => {
      const next = { ...s.form, ...part }
      if (draft || !('text' in part || 'kind' in part)) return { ...s, form: next }
      const now = suggest(next)
      for (const key of ['reading', 'meaning'] as const) if (!next[key] || next[key] === s.filled[key]) next[key] = now[key]
      return { form: next, filled: now }
    })
  return { start: start.form, form, filled, change, native }
}

function Editor({ value, open }: { value: EditFavorite; open: boolean }) {
  const { t } = useTranslation(['favorites', 'common'])
  // 在另一种语言的查询里点“编辑收藏”，编辑的仍是原来收藏的那一份。
  const [draft] = useState(() => (value.draft ? (getData().records.favorites.get(value.draft.id) ?? value.draft) : undefined))
  const { onSaved } = value
  const state = useData((s) => s)
  const { start, form, change, native } = useForm({ ...value, draft })
  const old = draft ? state.records.favorites.get(draft.id) : undefined
  const [first] = useState(() => ({ note: draft ? (state.records.notes.get(draft.id)?.text ?? '') : '', tags: old?.tags ?? value.tags ?? [] }))
  const [note, setNote] = useState(first.note)
  const [tags, setTags] = useState<string[]>(first.tags)
  const content = useRef<HTMLInputElement>(null)
  const [extras, setExtras] = useState(!!(first.note || first.tags.length || start.translation))
  const [empty, setEmpty] = useState(false)
  const fixed = isFromBook(draft)
  const target = draftOf(state, form, draft, native)
  const known = !fixed && form.text.trim() !== '' && target.id !== draft?.id && state.records.favorites.has(target.id)
  const from = !draft && isFromBook(target) ? state.library.book(target.source.from === 'book' ? target.source.bookId : undefined) : undefined
  const changed = JSON.stringify([start, first.note, first.tags]) !== JSON.stringify([form, note, tags])
  const close = useCloseDraft(editFavoriteDialog, changed)
  /** 存好了没有。没写内容时停在那一栏 */
  const save = (): boolean => {
    if (!form.text.trim()) {
      setEmpty(true)
      content.current?.focus()
      content.current?.scrollIntoView({ block: 'center' })
      return false
    }
    editFavoriteDialog.close()
    if (old && !changed) return true
    const other = known ? state.records.notes.get(target.id)?.text : undefined
    // 换成已经收藏过的内容时，两边的笔记都留着
    const notes = [...new Set([other, note].map((x) => x?.trim()).filter((x) => !!x))].join('\n')
    const undo = run(saveFavorite({ favorite: { ...target, tags }, note: notes, ...(old ? { replaces: old.id } : {}) }))
    toast(old ? t('common:message.saved') : t('common:message.favorited'), { label: t('common:action.undo'), run: undo })
    onSaved?.(target.id)
    return true
  }
  /** 一次要写好几条时，存好马上开一张新的，种类和标签接着用 */
  const again = () => {
    if (save()) editFavoriteDialog.open({ kind: form.kind, tags, ...(value.explainLang ? { explainLang: value.explainLang } : {}), ...(onSaved ? { onSaved } : {}) })
  }
  const lang = form.text.trim() ? detectLanguage(form.text).code : defaultLanguage.code
  const place = fixed && old ? favoritePlace(state.library, old) : null
  const hint = empty ? t('edit.empty') : known ? t('edit.known') : from ? t('edit.inBook', { title: from.title }) : ''
  const field = (key: 'reading' | 'meaning' | 'detail' | 'example' | 'translation', testId: string, label: string, book = false) => <Field testId={testId} label={label} value={form[key]} onChange={(v) => change({ [key]: v })} multiline maxRows={8} {...(book ? { lang, book } : {})} />
  return (
    <Dialog
      testId={ids.favorites.editDialog}
      open={open}
      size="form"
      title={!draft ? t('edit.titleNew') : old ? t('edit.titleEdit') : t('edit.titleChange')}
      onClose={close}
      onSubmit={save}
      actions={<SaveActions cancelId={ids.favorites.editCancel} saveId={ids.favorites.editSave} onCancel={close} />}
      extra={
        !draft && (
          <Button testId={ids.favorites.editAgain} edge="start" onClick={again}>
            {t('edit.again')}
          </Button>
        )
      }
    >
      {fixed ? (
        <Head>
          <BookText as="b" lang={lang}>
            {form.text}
          </BookText>
          {place && (
            <p>
              <Seal face={faceOf(place.book)} size={24} />
              <BookText lang={place.book.lang}>{place.book.title}</BookText>
              {t('common:sentenceNumber', { n: place.index + 1 })}
            </p>
          )}
        </Head>
      ) : (
        <div>
          {!draft && <Kinds testId={ids.favorites.editKind} label={t('kinds')} value={form.kind} onChange={(kind) => change({ kind })} options={favoriteKinds.map((k) => ({ value: k, label: t(`edit.${k}`) }))} />}
          <Field
            testId={ids.favorites.editText}
            inputRef={content}
            label={`${t(`edit.${form.kind}`)} · ${t('edit.required')}`}
            value={form.text}
            onChange={(text) => {
              setEmpty(false)
              change({ text })
            }}
            lang={lang}
            book
            autoFocus
            multiline
            maxRows={8}
            error={empty}
            placeholder={t('edit.contentHint')}
            sx={form.kind === 'sentence' ? { fontSize: typeSize.subtitleLarge, lineHeight: '32px' } : { fontSize: typeSize.titleLarge, lineHeight: '36px', py: 3.5 }}
          />
        </div>
      )}
      <Hint data-testid={ids.favorites.editHint} role={empty ? 'alert' : 'status'}>
        {hint}
      </Hint>
      <FieldRow reverse>
        {form.kind === 'word' && field('reading', ids.favorites.editReading, t('edit.reading'), true)}
        {field('meaning', ids.favorites.editMeaning, t(form.kind === 'sentence' ? 'edit.translated' : 'edit.meaning'))}
      </FieldRow>
      {!fixed && form.kind === 'grammar' && field('detail', ids.favorites.editUsage, t('edit.usage'))}
      {!fixed && form.kind !== 'sentence' && <>{field('example', ids.favorites.editExample, t('edit.example'), true)}</>}
      {extras ? (
        <>
          {!fixed && form.kind !== 'sentence' && field('translation', ids.favorites.editTranslation, t('edit.translation'))}
          <Field testId={ids.favorites.editNote} label={t('edit.note')} value={note} onChange={setNote} multiline maxRows={8} placeholder={t('edit.noteHint')} />
          <TagsLabel>{t('tags')}</TagsLabel>
          <TagChips selected={tags} onChange={(id, on) => setTags((all) => (on ? [...all, id] : all.filter((x) => x !== id)))} />
        </>
      ) : (
        <Button sx={{ mt: 2, maxWidth: '100%', height: 'auto', minHeight: 44, py: 1, whiteSpace: 'normal', overflowWrap: 'anywhere', textAlign: 'start', '& svg': { flexShrink: 0 } }} icon="plus" testId={ids.favorites.extras} onClick={() => setExtras(true)}>
          {!fixed && form.kind !== 'sentence' ? t('edit.more') : t('edit.notes')}
        </Button>
      )}
    </Dialog>
  )
}
/** 新增和编辑是同一个弹窗 */
export function EditFavoriteDialog() {
  const { open, value, session } = editFavoriteDialog.use()
  return value ? <Editor key={session} value={value} open={open} /> : null
}
