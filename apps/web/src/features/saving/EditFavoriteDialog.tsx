import { styled } from '@mui/material/styles'
import useMediaQuery from '@mui/material/useMediaQuery'
import { defaultLanguage, detectLanguage } from '@yuibook/languages'
import { atSource, favoriteKinds, sourceKey } from '@yuibook/shared'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, draftOf, type FavoriteForm, faceOf, favoritePlace, formOf, getData, isFromBook, knownWord, nativeLang, run, saveFavorite, selectedDraft, useData } from '../../data/index.ts'
import { type EditFavorite, editFavoriteDialog, SaveActions } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, ellipsis, role, typeSize, wellColor } from '../../theme/index.ts'
import { BookText, Button, Dialog, Field, Icon, Pressable, Seal, Segmented, toast, useBackLayer } from '../../ui/index.ts'
import { TAG_LENGTH, tagNamed } from './Tags.tsx'

const Head = styled('div')({
  '& > b': { display: 'block', fontSize: typeSize.headingLarge, lineHeight: '48px', fontWeight: 600, overflowWrap: 'anywhere', color: role('on-surface') },
  '& > p': { display: 'flex', alignItems: 'center', gap: 8, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > p > [lang]': { marginRight: 8 },
})

/** 按定稿原型还原的主表单容器：分段药丸、柔和填充圆角输入框、细分隔附加行 */
const AddBody = styled('div')({
  '& [role=group]': {
    display: 'flex',
    width: '100%',
    background: wellColor,
    margin: '0 0 16px',
    padding: 4,
    gap: 3,
    borderRadius: corner.surfaceLarge,
    '& button': {
      borderRadius: corner.surface,
      background: 'none',
      minWidth: 0,
      minHeight: 38,
      height: 'auto',
      whiteSpace: 'normal',
      overflowWrap: 'anywhere',
      color: role('on-surface-variant'),
      padding: '7px 4px',
      fontSize: typeSize.caption,
      lineHeight: '20px',
      flex: 1,
      margin: 0,
      border: 0,
      boxShadow: 'none',
      transition: 'background-color .18s, color .18s',
      '&:first-of-type': { flex: 1.4 },
      '&[aria-pressed=true]': {
        boxShadow: 'none',
        background: role('primary-container'),
        color: role('primary'),
        fontWeight: 650,
      },
    },
  },
  '& .fav-input': {
    margin: '12px 0 0',
    position: 'relative',
    '& label': {
      fontWeight: 500,
      fontSize: typeSize.caption,
      lineHeight: '20px',
      margin: '0 0 5px 2px',
    },
    '& .MuiInputBase-root': {
      boxSizing: 'border-box',
      background: wellColor,
      borderRadius: corner.compactControl,
      border: 0,
      minHeight: 48,
      padding: '11px 13px',
      boxShadow: 'none',
      color: role('on-surface'),
      fontSize: typeSize.body,
      lineHeight: '24px',
      '&::before, &::after': { display: 'none' },
    },
    '&:focus-within .MuiInputBase-root': {
      boxShadow: `inset 0 0 0 1.8px ${role('primary')}`,
    },
    '&:has([aria-invalid=true]) .MuiInputBase-root': {
      boxShadow: `inset 0 0 0 1.6px ${role('error')}`,
    },
  },
  '& .head-field .MuiInputBase-root': {
    minHeight: 53,
    fontSize: typeSize.subtitleLarge,
    lineHeight: '28px',
  },
})

const Hint = styled('p')({
  fontSize: typeSize.caption,
  lineHeight: '20px',
  color: role('on-surface-variant'),
  margin: '6px 2px',
  '&:empty': { margin: 0 },
  '&[role=alert]': { color: role('error') },
})

const Addition = styled('div')({
  marginTop: 13,
})

const AdditionRow = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  gap: 11,
  width: '100%',
  minHeight: 49,
  padding: '6px 1px',
  borderRadius: corner.chip,
  fontSize: typeSize.bodySmall,
  color: role('on-surface'),
  textAlign: 'left',
  '& + button, .extra-body + &': {
    borderTop: `1px solid ${role('outline-variant')}`,
    borderTopLeftRadius: 0,
    borderTopRightRadius: 0,
  },
  '& > span': { flex: 1, whiteSpace: 'nowrap' },
  '& > svg': { width: 21, height: 21, color: role('on-surface-variant'), flex: 'none' },
  '& > svg:last-child': { width: 18, height: 18, transition: 'transform .18s cubic-bezier(.2,0,0,1)' },
  '&[aria-expanded=true] > svg:last-child': { transform: 'rotate(180deg)' },
  '& > i': { width: 7, height: 7, borderRadius: '50%', background: role('primary'), flex: 'none' },
  '& > strong': { fontSize: typeSize.caption, flex: '0 1 auto', maxWidth: '58%', minWidth: 0, fontWeight: 500, color: role('primary'), ...ellipsis },
  '& > b': { fontSize: typeSize.labelSmall, lineHeight: '22px', color: role('primary'), borderRadius: corner.inner, padding: '0 7px', background: role('primary-container'), flex: 'none' },
})

const ExtraBody = styled('div')({
  paddingBottom: 12,
  '@keyframes reveal-form': { from: { opacity: 0.35, transform: 'translateY(-4px)' } },
  animation: 'reveal-form .19s cubic-bezier(.2,0,0,1)',
  '& > .fav-input:first-of-type': { marginTop: 2 },
})

/** 按定稿原型还原的独立标签选择子视图 */
const TagPickerRoot = styled('div')({
  height: 'min(445px, 60dvh)',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
})

const LookTags = styled('div')({
  flex: 'none',
  minHeight: 46,
  borderRadius: corner.control,
  padding: '0 8px 0 13px',
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  background: wellColor,
  color: role('on-surface-variant'),
  '&:focus-within': { boxShadow: `inset 0 0 0 1.8px ${role('primary')}` },
  '& > svg': { width: 18, height: 18, flex: 'none' },
  '& > input': {
    background: 'none',
    outline: 0,
    border: 'none',
    minWidth: 0,
    flex: 1,
    font: 'inherit',
    fontSize: typeSize.body,
    color: role('on-surface'),
    '&::placeholder': { fontSize: typeSize.bodySmall, color: role('on-surface-variant'), opacity: 0.8 },
  },
  '& > button': {
    width: 34,
    height: 34,
    display: 'grid',
    placeItems: 'center',
    border: 0,
    background: 'none',
    color: 'inherit',
    borderRadius: '50%',
    cursor: 'pointer',
    '& > svg': { width: 18, height: 18 },
  },
})

const SwitchTags = styled('div')({
  flex: 'none',
  display: 'flex',
  gap: 20,
  marginTop: 8,
  borderBottom: `1px solid ${role('outline-variant')}`,
  '& > button': {
    position: 'relative',
    minHeight: 40,
    padding: '8px 2px',
    border: 0,
    background: 'none',
    font: 'inherit',
    fontSize: typeSize.caption,
    fontWeight: 500,
    color: role('on-surface-variant'),
    cursor: 'pointer',
    '&[aria-pressed=true]': {
      color: role('primary'),
      fontWeight: 650,
      '&::after': {
        content: '""',
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        height: 3,
        borderRadius: '4px 4px 0 0',
        background: role('primary'),
      },
    },
  },
})

const TagRoll = styled('div')({
  flex: 1,
  minHeight: 0,
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  padding: '14px 0',
  maskImage: 'linear-gradient(to bottom, #000 calc(100% - 9px), transparent)',
  scrollbarWidth: 'thin',
  scrollbarColor: `${role('outline-variant')} transparent`,
})

const NewOneBtn = styled(Pressable)({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 44,
  padding: '6px 4px',
  marginBottom: 10,
  fontSize: typeSize.bodySmall,
  fontWeight: 500,
  color: role('primary'),
  '& > svg': { width: 19, height: 19, flex: 'none' },
  '& > span': { overflowWrap: 'anywhere', minWidth: 0 },
})

/** 勾选前后总水平内边距保持 36px（18+18 vs 26+10），避免点击标签时换行跳位 */
const TagCloud = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '10px 8px',
  '& > button': {
    position: 'relative',
    display: 'inline-flex',
    alignItems: 'center',
    maxWidth: '100%',
    borderRadius: corner.pill,
    padding: '7px 18px',
    border: 0,
    background: wellColor,
    color: role('on-surface-variant'),
    font: 'inherit',
    fontSize: typeSize.caption,
    minHeight: 37,
    lineHeight: '21px',
    cursor: 'pointer',
    transition: 'background-color .16s, color .16s',
    '&::after': { content: '""', position: 'absolute', inset: '-4px 0' },
    '& > span': { overflowWrap: 'anywhere', minWidth: 0 },
    '& > svg': { position: 'absolute', opacity: 0, left: 9, transition: 'opacity .14s, left .14s' },
    '&[aria-pressed=true]': {
      paddingInline: '26px 10px',
      background: role('primary-container'),
      color: role('primary'),
      fontWeight: 550,
      boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${role('primary')} 55%, transparent)`,
      '& > svg': { opacity: 1, left: 7 },
    },
  },
})

const TagEmpty = styled('p')({
  color: role('on-surface-variant'),
  textAlign: 'center',
  fontSize: typeSize.caption,
  padding: '24px 0',
})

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
  const phone = useMediaQuery((theme) => theme.breakpoints.down('sm'))
  // 在另一种语言的查询里点“编辑收藏”，编辑的仍是原来收藏的那一份。
  const [draft] = useState(() => (value.draft ? selectedDraft(getData(), value.draft) : undefined))
  const { onSaved } = value
  const state = useData((s) => s)
  const { start, form, change, native } = useForm({ ...value, draft })
  const old = draft ? state.records.favorites.get(draft.id) : undefined
  const [first] = useState(() => ({ note: draft ? (state.records.notes.get(draft.id)?.text ?? '') : '', tags: old?.tags ?? value.tags ?? [] }))
  const [note, setNote] = useState(first.note)
  const [tags, setTags] = useState<string[]>(first.tags)
  const content = useRef<HTMLInputElement>(null)
  const [extras, setExtras] = useState(!!(first.note || start.example || start.translation))
  const [empty, setEmpty] = useState(false)

  // 独立标签选择子视图状态（切进切出不丢主表单输入）
  const [pickingTags, setPickingTags] = useState(false)
  const [tagDraft, setTagDraft] = useState<string[]>(tags)
  const [tagQuery, setTagQuery] = useState('')
  const [selectedOnly, setSelectedOnly] = useState(false)
  useBackLayer(open && pickingTags, () => setPickingTags(false))

  const fixed = isFromBook(draft)
  const sharedText = fixed || !!draft?.otherSources?.length || !!(draft?.source.from === 'lookup' && draft.source.image)
  const target = draftOf(state, form, draft, native)
  const known = !fixed && form.text.trim() !== '' && target.id !== draft?.id && state.records.favorites.has(target.id)
  const from = !draft && isFromBook(target) ? state.library.book(target.source.from === 'book' ? target.source.bookId : undefined) : undefined
  const changed = JSON.stringify([start, first.note, first.tags]) !== JSON.stringify([form, note, tags])

  // 最终反馈规则：取消、返回、点遮罩静默关闭，不弹「未保存 / 继续编辑」
  const close = () => {
    if (pickingTags) {
      setPickingTags(false)
      return
    }
    editFavoriteDialog.close()
  }

  /** 存好了没有。没写内容时停在那一栏；保存成功仅短暂提示，不带撤销按钮 */
  const save = (): boolean => {
    if (pickingTags) {
      setTags(tagDraft)
      setPickingTags(false)
      return true
    }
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
    run(saveFavorite({ favorite: { ...target, tags }, note: notes, ...(old ? { replaces: old.id } : {}) }))
    toast(old ? t('common:message.saved') : t('common:message.favorited'))
    onSaved?.(target.id)
    return true
  }
  /** 一次要写好几条时，存好马上开一张新的，种类和标签接着用 */
  const again = () => {
    if (save()) editFavoriteDialog.open({ kind: form.kind, tags, ...(value.explainLang ? { explainLang: value.explainLang } : {}), ...(onSaved ? { onSaved } : {}) })
  }

  const knownTags = allTags(state.records)
  const selectedTagNames = useMemo(() => tags.map((id) => knownTags.find((x) => x.id === id)?.name).filter((x): x is string => Boolean(x)), [tags, knownTags])
  const trimmedTagQuery = tagQuery.trim().slice(0, TAG_LENGTH)
  const filteredTags = useMemo(() => {
    const base = selectedOnly ? knownTags.filter((x) => tagDraft.includes(x.id)) : knownTags
    if (!trimmedTagQuery) return base
    const low = trimmedTagQuery.toLowerCase()
    return base.filter((x) => x.name.toLowerCase().includes(low))
  }, [knownTags, selectedOnly, tagDraft, trimmedTagQuery])
  const canCreateTag = Boolean(trimmedTagQuery) && !knownTags.some((x) => x.name === trimmedTagQuery)

  const createAndSelectTag = () => {
    const id = tagNamed(trimmedTagQuery)
    setTagQuery('')
    if (id && !tagDraft.includes(id)) setTagDraft((cur) => [...cur, id])
  }

  const openTagPicker = () => {
    setTagDraft(tags)
    setTagQuery('')
    setSelectedOnly(false)
    setPickingTags(true)
  }

  const lang = form.text.trim() ? detectLanguage(form.text).code : defaultLanguage.code
  const place = fixed && old ? favoritePlace(state.library, draft ? atSource(old, sourceKey(draft)) : old) : null
  const hint = empty ? t('edit.empty') : known ? t('edit.known') : from ? t('edit.inBook', { title: from.title }) : ''
  const hasExtraContent = Boolean(note.trim() || (!fixed && form.kind !== 'sentence' && (form.example.trim() || form.translation.trim())))
  const field = (key: 'reading' | 'meaning' | 'detail' | 'example' | 'translation', testId: string, label: string, book = false) => (
    <div className="fav-input">
      <Field testId={testId} label={label} value={form[key]} onChange={(v) => change({ [key]: v })} multiline maxRows={5} {...(book ? { lang, book } : {})} />
    </div>
  )

  return (
    <Dialog
      testId={pickingTags ? ids.favorites.tagPicker : ids.favorites.editDialog}
      open={open}
      size="card"
      title={pickingTags ? t('tag.choose') : !draft ? t('edit.titleNew') : old ? t('edit.titleEdit') : t('edit.titleChange')}
      onClose={close}
      onSubmit={save}
      actions={
        pickingTags ? (
          <>
            <Button testId={ids.favorites.tagPickerCancel} onClick={() => setPickingTags(false)}>
              {t('common:action.cancel')}
            </Button>
            <Button
              testId={ids.favorites.tagPickerDone}
              variant="filled"
              onClick={() => {
                setTags(tagDraft)
                setPickingTags(false)
              }}
            >
              {t('display.done')}
            </Button>
          </>
        ) : (
          <SaveActions cancelId={ids.favorites.editCancel} saveId={ids.favorites.editSave} onCancel={close} />
        )
      }
      extra={
        !pickingTags &&
        !draft && (
          <Button testId={ids.favorites.editAgain} edge="start" onClick={again}>
            {t('edit.again')}
          </Button>
        )
      }
    >
      {pickingTags ? (
        <TagPickerRoot>
          <LookTags>
            <Icon name="search" />
            <input
              type="search"
              data-testid={ids.favorites.tagPickerSearch}
              aria-label={t('tag.searchOrNew')}
              placeholder={t('tag.searchOrNew')}
              value={tagQuery}
              maxLength={TAG_LENGTH}
              onChange={(e) => setTagQuery(e.target.value.slice(0, TAG_LENGTH))}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
                e.preventDefault()
                if (trimmedTagQuery) createAndSelectTag()
              }}
            />
            {tagQuery && (
              <button type="button" aria-label={t('common:action.clear')} onClick={() => setTagQuery('')}>
                <Icon name="close" />
              </button>
            )}
          </LookTags>
          <SwitchTags>
            <button type="button" aria-pressed={!selectedOnly} onClick={() => setSelectedOnly(false)}>
              {t('tag.allCount', { count: knownTags.length })}
            </button>
            <button type="button" data-testid={ids.favorites.tagPickerSelectedOnly} aria-pressed={selectedOnly} onClick={() => setSelectedOnly(true)}>
              {t('tag.selectedOnly', { count: tagDraft.length })}
            </button>
          </SwitchTags>
          <TagRoll role="group" aria-label={t('tags')}>
            {canCreateTag && !selectedOnly && (
              <NewOneBtn data-testid={ids.favorites.tagPickerCreate} onClick={createAndSelectTag}>
                <Icon name="plus" />
                <span>{t('tag.create', { name: trimmedTagQuery })}</span>
              </NewOneBtn>
            )}
            <TagCloud>
              {filteredTags.map((tag) => {
                const on = tagDraft.includes(tag.id)
                return (
                  <button type="button" key={tag.id} data-testid={ids.favorites.tag} data-id={tag.name} aria-pressed={on} onClick={() => setTagDraft((cur) => (on ? cur.filter((x) => x !== tag.id) : [...cur, tag.id]))}>
                    <Icon name="check" size={16} />
                    <span>{tag.name}</span>
                  </button>
                )
              })}
            </TagCloud>
            {filteredTags.length === 0 && (!canCreateTag || selectedOnly) && <TagEmpty>{selectedOnly && !tagDraft.length ? t('tag.empty') : t('source.none')}</TagEmpty>}
          </TagRoll>
        </TagPickerRoot>
      ) : (
        <AddBody>
          {sharedText ? (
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
            <>
              {!draft && <Segmented<FavoriteForm['kind']> testId={ids.favorites.editKind} label={t('kinds')} value={form.kind} onChange={(kind) => change({ kind })} options={favoriteKinds.map((k) => ({ value: k, label: t(`edit.${k}`) }))} />}
              <div className="fav-input head-field">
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
                  autoFocus={!phone}
                  multiline
                  maxRows={5}
                  error={empty}
                  placeholder={t('edit.contentHint')}
                />
              </div>
            </>
          )}
          <Hint data-testid={ids.favorites.editHint} role={empty ? 'alert' : 'status'}>
            {hint}
          </Hint>
          {form.kind === 'word' && field('reading', ids.favorites.editReading, t('edit.reading'), true)}
          {field('meaning', ids.favorites.editMeaning, t(form.kind === 'sentence' ? 'edit.translated' : 'edit.meaning'))}
          {!fixed && form.kind === 'grammar' && field('detail', ids.favorites.editUsage, t('edit.usage'))}
          <Addition>
            <AdditionRow data-testid={ids.favorites.extras} aria-expanded={extras} onClick={() => setExtras((v) => !v)}>
              <Icon name="note" />
              <span>{!fixed && form.kind !== 'sentence' ? t('edit.exampleAndNote') : t('edit.note')}</span>
              {!extras && hasExtraContent && <i />}
              <Icon name="chevronDown" />
            </AdditionRow>
            {extras && (
              <ExtraBody className="extra-body">
                {!fixed && form.kind !== 'sentence' && (
                  <>
                    {field('example', ids.favorites.editExample, t('edit.example'), true)}
                    {field('translation', ids.favorites.editTranslation, t('edit.translation'))}
                  </>
                )}
                <div className="fav-input">
                  <Field testId={ids.favorites.editNote} label={t('edit.note')} value={note} onChange={setNote} multiline maxRows={5} placeholder={t('edit.noteHint')} />
                </div>
              </ExtraBody>
            )}
            <AdditionRow data-testid={ids.favorites.editChooseTags} onClick={openTagPicker}>
              <Icon name="tag" />
              <span>{t('tags')}</span>
              {selectedTagNames.length > 0 && (
                <>
                  <strong>{selectedTagNames.slice(0, 2).join('、')}</strong>
                  {selectedTagNames.length > 2 && <b>{`+${selectedTagNames.length - 2}`}</b>}
                </>
              )}
              <Icon name="chevronRight" />
            </AdditionRow>
          </Addition>
        </AddBody>
      )}
    </Dialog>
  )
}
/** 新增和编辑是同一个弹窗 */
export function EditFavoriteDialog() {
  const { open, value, session } = editFavoriteDialog.use()
  return value ? <Editor key={session} value={value} open={open} /> : null
}
