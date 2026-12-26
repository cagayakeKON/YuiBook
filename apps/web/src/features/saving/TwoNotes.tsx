import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { chooseNote, run, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { Button, toast } from '../../ui/index.ts'

const Title = styled('h3')({ fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 500, color: role('on-surface-variant'), marginBottom: 8 })
/** 宽的时候两份并排，窄的时候上下 */
const Pair = styled('div')({ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,230px),1fr))', borderRadius: radius.inner, overflow: 'hidden' })
const Note = styled('article')({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: 12,
  borderRadius: radius.joint,
  padding: '16px 18px',
  background: role('paper'),
  '& > small': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant') },
  '& > p': { flex: 1, fontSize: typeSize.body, lineHeight: '26px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
})

/** 两台设备没有连上时各写了一份：并排放着，选一份，或者接在一起 */
export function TwoNotes({ id, text, others }: { id: string; text: string; others: readonly string[] }) {
  const { t } = useTranslation(['favorites', 'common'])
  const current = useData((s) => s.records.notes.get(id))
  const author = (note: string) => {
    const a = note === current?.text ? current : current?.otherAuthors?.find((o) => o.text === note)
    return a?.by ? ' · ' + t('note.author', { by: a.by }) + (a.appId ? ' · ' + a.appId.slice(-8) : '') : ''
  }
  const versions = [...others, text]
  const choose = (chosen: string) => toast(t('common:message.saved'), { label: t('common:action.undo'), run: run(chooseNote({ id, text: chosen })) })
  return (
    <section data-testid={ids.lookup.twoNotes}>
      <Title>{t('note.two')}</Title>
      <Pair>
        {versions.map((note, i) => (
          <Note key={note} data-testid={ids.lookup.oneNote} data-id={i === others.length ? 'late' : i === 0 ? 'early' : String(i)}>
            <small style={{ overflowWrap: 'anywhere' }}>
              {t('note.version', { n: i + 1 })}
              {author(note)}
            </small>
            <p>{note}</p>
            <Button testId={ids.lookup.useNote} data-id={i === others.length ? 'late' : i === 0 ? 'early' : String(i)} variant="tonal" onClick={() => choose(note)}>
              {t('note.use')}
            </Button>
          </Note>
        ))}
      </Pair>
      <Button testId={ids.lookup.joinNotes} edge="start" sx={{ mt: 1 }} onClick={() => choose(versions.join('\n\n'))}>
        {others.length > 1 ? t('note.joinAll') : t('note.join')}
      </Button>
    </section>
  )
}
