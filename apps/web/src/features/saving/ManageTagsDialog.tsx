import { styled } from '@mui/material/styles'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, getData, run, saveTags } from '../../data/index.ts'
import { manageTagsDialog, SaveActions } from '../../dialogs.tsx'
import { ids } from '../../testids.ts'
import { joinedRows, radius, role, typeSize } from '../../theme/index.ts'
import { Dialog, Icon, IconButton, TextInput, toast } from '../../ui/index.ts'
import { TAG_LENGTH } from './Tags.tsx'

const List = styled('ul')({
  ...joinedRows(radius.field, radius.joint, '> li'),
  marginTop: 16,
  '& > li': { display: 'flex', alignItems: 'center', gap: 12, minHeight: 56, padding: '0 8px 0 16px', background: role('paper'), '--icon-fg': role('on-surface-variant') },
  '& > li > svg': { color: role('on-surface-variant') },
  '& > li:last-of-type > svg': { opacity: 0.6 },
  '& > li:focus-within': { boxShadow: `inset 0 0 0 2px ${role('primary')}` },
  // 窄屏上条数写得长时折行，名字始终留得下几个字
  '& .MuiInputBase-root': { flex: '1 0 96px', padding: '12px 0' },
  '& small': { flex: '0 1 auto', minWidth: 0, fontSize: typeSize.caption, lineHeight: '18px', textAlign: 'right', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
})
interface Row {
  id: string
  name: string
  /** 现在的名字。没有就是新写的 */
  old?: string
  count: number
}

function Editor({ open }: { open: boolean }) {
  const { t } = useTranslation(['favorites', 'common'])
  const [start] = useState<Row[]>(() => {
    const { records } = getData()
    const favorites = [...records.favorites.values()]
    return allTags(records).map(({ id, name }) => ({ id, name, old: name, count: favorites.filter((f) => f.tags.includes(id)).length }))
  })
  const [rows, setRows] = useState(start)
  const [fresh, setFresh] = useState('')
  const list = useRef<HTMLUListElement>(null)
  const changed = fresh.trim() !== '' || rows.length !== start.length || rows.some((r) => r.name !== r.old)
  const close = () => manageTagsDialog.close()
  const save = () => {
    manageTagsDialog.close()
    if (!changed) return
    const merged: Record<string, string> = {}
    const tags: { id: string; name: string }[] = []
    for (const r of [...rows, { id: crypto.randomUUID(), name: fresh, old: undefined }]) {
      const name = r.name.trim() || r.old
      if (!name) continue
      // 改成了已有的名字：两个并成一个
      const same = tags.find((x) => x.name === name)
      if (same) merged[r.id] = same.id
      else tags.push({ id: r.id, name })
    }
    const undo = run(saveTags({ tags, merged }))
    // 重命名和新增只提示成功，删除或合并既有标签时保留恢复入口。
    const removed = start.some((old) => !tags.some((tag) => tag.id === old.id))
    toast(t('tag.saved'), removed ? { label: t('common:action.undo'), run: undo } : undefined)
  }
  const remove = (n: number) => {
    setRows((r) => r.filter((_, i) => i !== n))
    requestAnimationFrame(() => list.current?.querySelectorAll('input')[Math.min(n, rows.length - 1)]?.focus())
  }
  const field = (value: string, onChange: (v: string) => void, id: string) => <TextInput testId={ids.favorites.tagsName} label={t('tag.name')} value={value} placeholder={t('tag.new')} onChange={onChange} input={{ 'data-id': id, maxLength: TAG_LENGTH }} />
  return (
    <Dialog testId={ids.favorites.tagsDialog} open={open} size="small" title={t('tag.manage')} description={t('tag.manageHint')} onClose={close} onSubmit={save} actions={<SaveActions cancelId={ids.favorites.tagsCancel} saveId={ids.favorites.tagsSave} onCancel={close} />}>
      <List ref={list}>
        {rows.map((r, n) => (
          <li key={r.id}>
            <Icon name="tag" size={20} />
            {field(r.name, (name) => setRows((all) => all.map((x, i) => (i === n ? { ...x, name } : x))), r.old ?? '')}
            <small>{t('tag.count', { count: r.count })}</small>
            <IconButton testId={ids.favorites.tagsDelete} data-id={r.old} icon="delete" label={t('tag.delete', { name: r.old })} hint={t('common:action.delete')} onClick={() => remove(n)} />
          </li>
        ))}
        <li>
          <Icon name="tag" size={20} />
          {field(fresh, setFresh, '')}
        </li>
      </List>
    </Dialog>
  )
}
export function ManageTagsDialog() {
  const { open, value, session } = manageTagsDialog.use()
  return session > 0 && value === null ? <Editor key={session} open={open} /> : null
}
