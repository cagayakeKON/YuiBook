import { styled } from '@mui/material/styles'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ids, partOf } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { type ActionGroups, Icon, IconButton, type MenuControl, Popup, Pressable, useMenu } from '../../ui/index.ts'

const Heading = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '18px 0 10px 4px',
  fontSize: typeSize.subtitle,
  lineHeight: 1.35,
  fontWeight: 600,
  '& > span:last-of-type': { minWidth: 0, overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' },
  '& small': { fontSize: typeSize.captionSmall, fontWeight: 400, color: role('on-surface-variant') },
  '& button': { marginLeft: 'auto' },
})
const Options = styled('div')({
  overflowY: 'auto',
  overscrollBehavior: 'contain',
  '& > div': { paddingBlock: 6 },
  '& > div + div': { borderTop: `1px solid color-mix(in srgb, ${role('outline-variant')} 55%,transparent)` },
  '& button': { display: 'flex', width: '100%', gap: 16, alignItems: 'center', minHeight: 50, padding: '8px 12px', fontSize: typeSize.body, lineHeight: 1.4 },
  '& [aria-pressed=true]': { color: role('on-primary-container'), backgroundColor: role('primary-container'), '& svg': { marginLeft: 'auto' } },
  '& [data-danger]': { color: role('error') },
})

/** 所有书本操作和筛选都从底边打开，列表很长时标题和关闭按钮留在原位。 */
export function PhoneMenu({ control, groups, heading, label, testId = ids.shelf.bookSheet }: { control: MenuControl; groups: ActionGroups; heading: ReactNode; label: string; testId?: string }) {
  const { t } = useTranslation('common')
  return (
    <Popup control={control} testId={testId} label={label} phoneSheet="content">
      <Heading>
        {heading}
        <IconButton testId={ids.shelf.sheetClose} label={t('action.close')} icon="close" onClick={control.close} />
      </Heading>
      <Options>
        {groups.map((group) => {
          const first = group.find((a) => !!a)
          return (
            first && (
              <div key={first.testId}>
                {group.map(
                  (a) =>
                    a && (
                      <Pressable
                        key={a.id ?? a.testId}
                        data-testid={a.testId}
                        data-id={a.id}
                        data-danger={a.danger ? '' : undefined}
                        aria-pressed={a.checked}
                        onClick={() => {
                          control.close()
                          a.onSelect()
                        }}
                      >
                        {a.icon && <Icon name={a.icon} size={21} />}
                        {a.label}
                        {a.checked && <Icon name="check" size={20} />}
                      </Pressable>
                    ),
                )}
              </div>
            )
          )
        })}
      </Options>
    </Popup>
  )
}

export function PhonePick<V extends string>({ testId, label, value, options, onChange, sort = false }: { testId: string; label: string; value: V; options: { value: V; label: string }[]; onChange(value: V): void; sort?: boolean }) {
  const control = useMenu()
  const current = options.find((o) => o.value === value)
  const active = !sort && value !== 'all'
  return (
    <>
      <Pressable className={sort ? 'sort' : 'pick'} data-active={active ? '' : undefined} data-testid={testId} aria-haspopup="dialog" aria-expanded={!!control.place} onClick={control.open}>
        {active || sort ? current?.label : label}
        <Icon name="chevronDown" size={15} />
      </Pressable>
      <PhoneMenu testId={partOf.content(testId)} control={control} label={label} heading={<span>{label}</span>} groups={[options.map((o) => ({ testId: partOf.option(testId), id: o.value, label: o.label, checked: o === current, onSelect: () => onChange(o.value) }))]} />
    </>
  )
}
