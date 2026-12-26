import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { type FavoriteDraft, run, tagFavorites, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { Field, toast } from '../../ui/index.ts'
import { TagChips } from './Tags.tsx'
import { TwoNotes } from './TwoNotes.tsx'
import { useNote } from './useNote.ts'

const Root = styled('div')({ display: 'grid', gap: 14 })
/** 收藏过的内容下面：写笔记、加标签，改了马上存 */
export function NoteAndTags({ draft }: { draft: FavoriteDraft }) {
  const { t } = useTranslation(['favorites', 'common'])
  const [text, setText] = useNote(draft)
  const both = useData((s) => s.records.notes.get(draft.id))
  const tags = useData((s) => s.records.favorites.get(draft.id)?.tags) ?? []
  return (
    <Root>
      {both?.others?.length ? <TwoNotes id={draft.id} text={both.text} others={both.others} /> : <Field testId={ids.lookup.note} label={t('note.label')} hideLabel look="note" multiline minRows={3} value={text} onChange={setText} placeholder={t('note.hint')} />}
      <TagChips
        selected={tags}
        onChange={(id, on) => {
          run(tagFavorites({ ids: [draft.id], add: on ? [id] : [], remove: on ? [] : [id] }))
          toast(t(on ? 'tag.added' : 'tag.removed'))
        }}
      />
    </Root>
  )
}
