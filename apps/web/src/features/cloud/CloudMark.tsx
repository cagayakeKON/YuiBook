import { styled } from '@mui/material/styles'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Book } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { elevation, hitArea, role, typeSize } from '../../theme/index.ts'
import { Icon, type IconName, Pressable, Ring, toast } from '../../ui/index.ts'
import { type CloudBook, useCloudBook } from './useCloudBook.ts'

const ICONS: Record<CloudBook['state'], IconName> = { away: 'download', going: 'cloudPause', paused: 'cloudResume', bad: 'cloudRetry' }

const Badge = styled(Pressable)({
  display: 'grid',
  placeItems: 'center',
  width: 36,
  height: 36,
  borderRadius: '50%',
  background: role('paper'),
  color: role('on-surface'),
  boxShadow: elevation.book,
  // 看着是 36，按得到的有 48
  ...hitArea(6),
  '&[data-state=bad]': { color: role('error') },
})
/** 封面角上：还在云端、正在下载、没下载完。点了就下载、暂停、继续。都在这台设备上时没有 */
export function CloudBadge({ book }: { book: Book }) {
  const it = useCloudBook(book)
  const { t } = useTranslation('shelf')
  const previously = useRef<string | null>(null)
  const state = it?.state
  useEffect(() => {
    if (previously.current === book.id && !state) toast(t('cloud.finished', { title: book.title }))
    if (state === 'going') previously.current = book.id
    else if (state !== 'away') previously.current = null
  }, [state, book.id, book.title, t])
  if (!it) return null
  return (
    <Badge data-testid={ids.shelf.cloudBadge} data-id={book.id} data-state={it.state} aria-label={it.label} title={it.label} onClick={it.act}>
      {it.state === 'going' ? <Ring size={36} percent={(it.done / Math.max(1, it.total)) * 100} icon="cloudPause" /> : <Icon name={ICONS[it.state]} size={20} />}
    </Badge>
  )
}

const Text = styled(Pressable)({
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
  alignSelf: 'flex-start',
  gap: 6,
  width: 'fit-content',
  margin: '-4px 0 10px',
  color: role('primary'),
  fontSize: typeSize.caption,
  lineHeight: '22px',
  fontWeight: 500,
  maxWidth: '100%',
  textWrap: 'pretty',
  // 从空格的地方换行，不把“录音”拆开
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
  fontVariantNumeric: 'tabular-nums',
  ...hitArea(11, 8),
  // 封面下面的一句：平时和作者名一样淡，不带图标，封面角上已经有了
  '&[data-under]': {
    margin: 0,
    fontSize: typeSize.captionSmall,
    lineHeight: '20px',
    fontWeight: 400, // 上面挨着“更多操作”，只往下放大
    '&::after': { inset: '-2px -4px -24px' },
  },
  '&[data-under][data-state=away], &[data-under][data-state=paused]': { color: role('on-surface-variant') },
  '&[data-state=bad]': { color: role('error') },
})
/** 放得下就排一行，中间一个点；放不下时一段一行，换到行首的点号落在左边裁掉的那一格里，看不见 */
const Parts = styled('span')({
  display: 'flex',
  flexWrap: 'wrap',
  minWidth: 0,
  marginLeft: '-1em',
  clipPath: 'inset(-4px 0 -4px 1em)',
  '& > span': { paddingLeft: '1em', minWidth: 0 },
  '& .dot': { display: 'inline-block', width: '1em', marginLeft: '-1em', textAlign: 'center' },
})
/** 多大、下载到哪里了，点了和封面角上的按钮一样。under 是写在封面下面的 */
export function CloudText({ book, under }: { book: Book; under?: boolean }) {
  const it = useCloudBook(book)
  if (!it) return null
  return (
    <Text data-testid={ids.shelf.cloudText} data-id={book.id} data-state={it.state} data-under={under ? '' : undefined} aria-label={`${it.text} · ${it.label}`} title={it.label} onClick={it.act}>
      {!under && <Icon name={ICONS[it.state]} size={18} />}
      <Parts>
        {it.text.split(' · ').map((part, i) => (
          <span key={part}>
            {i > 0 && <span className="dot"> · </span>}
            {part}
          </span>
        ))}
      </Parts>
    </Text>
  )
}
