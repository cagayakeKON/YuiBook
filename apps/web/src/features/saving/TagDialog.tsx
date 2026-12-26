import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, favoriteView, getData, run, tagFavorites, useData } from '../../data/index.ts'
import { SaveActions, tagDialog, useCloseDraft } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { lineClamp } from '../../theme/index.ts'
import { BookText, Dialog, FootNote, toast } from '../../ui/index.ts'
import { TagChips } from './Tags.tsx'

const About = styled('span')({ ...lineClamp(3) })

function Editor({ favorites, hidden = 0, open, onSaved }: { favorites: string[]; hidden?: number; open: boolean; onSaved: (() => void) | undefined }) {
  const { t } = useTranslation(['favorites', 'common'])
  const known = useData((s) => allTags(s.records).length > 0)
  // 每一条都有的，一开始就是按下的
  const [start] = useState(() => {
    const { records } = getData()
    return allTags(records)
      .map((tag) => tag.id)
      .filter((id) => favorites.every((f) => records.favorites.get(f)?.tags.includes(id)))
  })
  const [selected, setSelected] = useState(start)
  const [only] = useState(() => {
    const record = favorites.length === 1 ? getData().records.favorites.get(favorites[0] as string) : undefined
    return record ? favoriteView(getData(), record) : null
  })
  const add = selected.filter((id) => !start.includes(id))
  const remove = start.filter((id) => !selected.includes(id))
  const close = useCloseDraft(tagDialog, add.length + remove.length > 0)
  const save = () => {
    tagDialog.close()
    if (add.length + remove.length) toast(selected.length ? t('tag.done') : t('common:message.saved'), { label: t('common:action.undo'), run: run(tagFavorites({ ids: favorites, add, remove })) })
    onSaved?.()
  }
  return (
    <Dialog
      testId={ids.favorites.tagDialog}
      open={open}
      size="small"
      title={only ? t('tag.one') : t('tag.for', { count: favorites.length })}
      description={
        only ? (
          <About>
            <BookText lang={only.lang}>{only.text}</BookText>
          </About>
        ) : hidden > 0 ? (
          t('tag.hiddenNote', { count: hidden })
        ) : undefined
      }
      onClose={close}
      onSubmit={save}
      actions={<SaveActions saveLabel={t('tag.apply', { count: favorites.length })} cancelId={ids.favorites.tagCancel} saveId={ids.favorites.tagSave} onCancel={close} />}
    >
      <div>
        <TagChips selected={selected} onChange={(id, on) => setSelected((s) => (on ? [...s, id] : s.filter((x) => x !== id)))} />
      </div>
      <FootNote sx={{ mt: 2 }}>{known ? t('tag.hint') : t('tag.hintEmpty')}</FootNote>
    </Dialog>
  )
}
export function TagDialog() {
  const { open, value, session } = tagDialog.use()
  return value ? <Editor key={session} open={open} favorites={value.ids} {...(value.hidden ? { hidden: value.hidden } : {})} onSaved={value.onSaved} /> : null
}
