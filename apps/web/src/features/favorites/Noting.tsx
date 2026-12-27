import { styled } from '@mui/material/styles'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { type FavoriteView, useData } from '../../data/index.ts'
import { tagDialog } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { corner, ellipsis, role, typeSize, visuallyHidden } from '../../theme/index.ts'
import { Button, Field, IconButton } from '../../ui/index.ts'
import { TwoNotes, useNote } from '../saving/index.ts'

const Root = styled('section')({
  marginTop: 6,
  '&[data-word-notes]': {
    marginTop: 12,
    '& > .tools': {
      display: 'flex',
      alignItems: 'center',
      flexWrap: 'wrap',
      gap: 2,
      marginRight: -8,
      '& > button': { width: 44, height: 44, '--icon-fg': role('on-surface-variant') },
      '& > .tags': {
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'end',
        flexWrap: 'wrap',
        maxWidth: '100%',
        margin: 0,
        gap: 0,
        marginLeft: 'auto',
        '& > button': { height: 44, padding: '0 5px', marginLeft: 0, minWidth: 44, color: role('on-surface-variant'), background: 'transparent', '&::after': { inset: 0 } },
        '& .add': { width: 44, '& .tag-name': visuallyHidden },
        '& .own .label': { maxWidth: 100 },
        '& .own .MuiButton-startIcon': { margin: 0 },
      },
    },
    '& > .text': { marginTop: 6, padding: '10px 13px', borderRadius: corner.row, background: role('surface-container-low') },
  },
  '& > header': { display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, '& > h2': { margin: 0, fontSize: typeSize.bodySmall, lineHeight: '24px', fontWeight: 600 } },
  '& > .text': { margin: '0 0 4px', fontSize: typeSize.caption, lineHeight: 1.8, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '& .MuiInputBase-root': { minHeight: 92, margin: '2px 0 6px', padding: '11px 13px', alignItems: 'flex-start', borderRadius: corner.row, fontSize: typeSize.bodySmall, lineHeight: 1.75, background: role('surface-container-low') },
})
const Tags = styled('div')({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 6,
  marginTop: 8,
  '& > .MuiButton-root': {
    position: 'relative',
    height: 36,
    minWidth: 0,
    maxWidth: '100%',
    padding: '0 13px',
    gap: 6,
    fontSize: typeSize.captionSmall,
    fontWeight: 400,
    '&::after': { content: '""', position: 'absolute', inset: '-4px 0' },
    '& > .MuiButton-startIcon': { margin: 0, '& > svg': { width: 15, height: 15 } },
  },
  '& > .own': { background: role('surface-container'), '--text-fg': role('on-surface-variant'), color: role('on-surface-variant') },
  '& .label': ellipsis,
  // 一个标签都没有时，“加标签”和上面的字对齐
  '& > button:only-child': { marginLeft: -13 },
})

function Writing({ v, onDone }: { v: FavoriteView; onDone(): void }) {
  const { t } = useTranslation('favorites')
  const [text, setText] = useNote(v.record)
  const input = useRef<HTMLTextAreaElement>(null)
  // 点的那一下就要放进去，不然 iPad 不打开键盘
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.focus({ preventScroll: true })
    el.setSelectionRange(el.value.length, el.value.length)
    el.scrollIntoView({ block: 'nearest' })
  }, [])
  return (
    <Field
      testId={ids.favorites.noteInput}
      label={t('note.label')}
      hideLabel
      look="note"
      multiline
      minRows={3}
      maxRows={9}
      value={text}
      onChange={setText}
      placeholder={t('note.hint')}
      inputRef={input}
      onBlur={() => {
        // 切到别的窗口再回来，还能接着写
        if (document.hasFocus()) onDone()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
        // 只是写完了，不关详情
        e.preventDefault()
        e.stopPropagation()
        onDone()
      }}
    />
  )
}
/** 自己的笔记和标签。平时是一段字，点了铅笔才变成输入框，写着就在存 */
export function Noting({ v, phoneStudy = false, places }: { v: FavoriteView; phoneStudy?: boolean; places?: ReactNode }) {
  const { t } = useTranslation('favorites')
  const [editing, setEditing] = useState(false)
  const both = useData((s) => s.records.notes.get(v.id))
  const edit = useRef<HTMLButtonElement>(null)
  const done = () => {
    const kept = document.activeElement?.tagName === 'TEXTAREA'
    setEditing(false)
    // 按 Esc 写完的，焦点回到铅笔；点了别处的不抢
    if (kept) requestAnimationFrame(() => edit.current?.focus({ preventScroll: true }))
  }
  const write = () => setEditing(true)
  const two = both?.others?.length ? both.others : null
  const tags = (
    <Tags className="tags">
      {v.tags.map((tag) => (
        <Button key={tag.id} className="own" testId={ids.favorites.detailTag} data-id={tag.name} icon="tag" onClick={() => tagDialog.open({ ids: [v.id] })}>
          <span className="label">{tag.name}</span>
        </Button>
      ))}
      <Button className="add" testId={ids.favorites.detailAddTag} icon={phoneStudy && !v.tags.length ? 'tag' : 'plus'} aria-label={t('pick.tag')} onClick={() => tagDialog.open({ ids: [v.id] })}>
        <span className="tag-name">{t('tag.one')}</span>
      </Button>
    </Tags>
  )
  return (
    <Root data-word-notes={phoneStudy ? '' : undefined} data-blank={!v.note && !editing && !two && !both?.by ? '' : undefined}>
      {phoneStudy && (
        <div className="tools">
          {places}
          {tags}
          {!editing && !two && <IconButton ref={edit} testId={ids.favorites.noteEdit} icon="edit" iconSize={18} label={t(v.note ? 'note.edit' : 'note.write')} onClick={write} />}
        </div>
      )}
      {(!phoneStudy || !!both?.by || !!two) && (
        <header>
          <h2 style={{ overflowWrap: 'anywhere' }}>{both?.by && !two ? t('note.author', { by: both.by }) : t('note.mine')}</h2>
          {!phoneStudy &&
            !two &&
            !editing &&
            (v.note ? (
              <IconButton ref={edit} testId={ids.favorites.noteEdit} icon="edit" iconSize={18} edge="end" label={t('note.edit')} onClick={write} />
            ) : (
              <Button ref={edit} testId={ids.favorites.noteEdit} edge="end" icon="edit" sx={{ fontSize: typeSize.captionSmall, '& > .MuiButton-startIcon > svg': { width: 16, height: 16 } }} onClick={write}>
                {t('note.write')}
              </Button>
            ))}
        </header>
      )}
      {two ? (
        <TwoNotes id={v.id} text={both?.text ?? ''} others={two} />
      ) : editing ? (
        <Writing v={v} onDone={done} />
      ) : (
        v.note && (
          <p className="text" data-testid={ids.favorites.noteText}>
            {v.note}
          </p>
        )
      )}
      {!phoneStudy && tags}
    </Root>
  )
}
