import { styled } from '@mui/material/styles'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { allTags, createTag, getData, run, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, hitArea, role } from '../../theme/index.ts'
import { Icon, TextInput, ToggleChip } from '../../ui/index.ts'

export const TAG_LENGTH = 12
const Row = styled('div')({ display: 'flex', flexWrap: 'wrap', gap: 8 })
/** 看起来和标签一样，里面能打字 */
const NewTag = styled('label')(({ theme }) => ({
  ...theme.typography.button,
  position: 'relative',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 36,
  padding: '0 14px 0 10px',
  borderRadius: corner.panel,
  color: role('on-surface-variant'),
  boxShadow: `inset 0 0 0 1px ${role('outline-variant')}`,
  cursor: 'text',
  ...hitArea(4),
  '&:focus-within': { color: role('primary'), boxShadow: `inset 0 0 0 2px ${role('primary')}` },
  // 点击范围放大的那一层在输入框下面，不挡住它
  '& > *': { position: 'relative', zIndex: 1 },
  '& input': { ...theme.typography.button, fieldSizing: 'content', minWidth: '3.6em', maxWidth: '100%' },
}))

/** 名字已经有了就用那一个，没有就新建 */
export function tagNamed(name: string, favorites: string[] = []): string | null {
  const text = name.trim()
  if (!text) return null
  const old = allTags(getData().records).find((t) => t.name === text)
  if (old) return old.id
  const id = crypto.randomUUID()
  run(createTag({ id, name: text, favorites }))
  return id
}

/** 一排标签，点一下加上，再点一下去掉。最后一个可以写新的 */
export function TagChips({ selected, onChange }: { selected: readonly string[]; onChange(id: string, on: boolean): void }) {
  const { t } = useTranslation('favorites')
  const records = useData((s) => s.records)
  const [name, setName] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const add = () => {
    const id = tagNamed(name)
    setName('')
    if (id && !selected.includes(id)) onChange(id, true)
  }
  return (
    <Row role="group" aria-label={t('tags')}>
      {allTags(records).map((tag) => (
        <ToggleChip key={tag.id} testId={ids.favorites.tag} id={tag.name} label={tag.name} pressed={selected.includes(tag.id)} onClick={() => onChange(tag.id, !selected.includes(tag.id))} />
      ))}
      <NewTag>
        <Icon name="plus" size={18} />
        <TextInput
          testId={ids.favorites.tagNew}
          label={t('tag.new')}
          value={name}
          inputRef={input}
          placeholder={t('tag.new')}
          onChange={setName}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
            // 在弹窗里按回车只是写完了这个标签，不是保存
            e.preventDefault()
            add()
          }}
          input={{ maxLength: TAG_LENGTH, size: 5, enterKeyHint: 'done' }}
        />
      </NewTag>
    </Row>
  )
}
