import { styled } from '@mui/material/styles'
import { nativeLanguages } from '@yuibook/languages'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { faceOf, type Job, type JobKind, useData } from '../../data/index.ts'
import { hurry, readExplainJob } from '../../engine/explain/index.ts'
import { isShared, percentDone, queue } from '../../engine/queue/index.ts'
import { readSpeechJob } from '../../engine/speech/index.ts'
import { chaptersOf } from '../../engine/text/index.ts'
import { useChapterTitle } from '../../i18n/chapter.ts'
import { paths, useGo } from '../../navigation.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { ActionMenu, Bar, BookText, Button, IconButton, Seal, toast, useMenu } from '../../ui/index.ts'
import { serviceNames } from '../settings/index.ts'

const Root = styled('li')({
  display: 'grid',
  gridTemplateColumns: '40px minmax(0,1fr) auto',
  gap: '0 14px',
  alignItems: 'center',
  padding: '12px 6px 14px 14px',
  background: role('surface-container'),
  borderRadius: radius.joint,
  '&:first-of-type': { borderTopLeftRadius: radius.field, borderTopRightRadius: radius.field },
  '&:last-of-type': { borderBottomLeftRadius: radius.field, borderBottomRightRadius: radius.field },
  '& + &': { marginTop: 2 },
  '& > .name': { gridColumn: 2, display: 'grid', gap: 2 },
  '& > .name:first-child': { gridColumn: '1/3' },
  '& > .name b': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500, overflowWrap: 'anywhere', textWrap: 'balance' },
  '& small': { fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' },
  '& .title': { overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' },
  '& > .buttons': { display: 'flex', '& button::after': { inset: 0 } },
  // 小屏仍让操作与书名同排，最窄时把两个按钮上下摆，书名保留两行。
  '@media (max-width: 480px)': {
    '--job-seal': '32px',
    gridTemplateColumns: '32px minmax(0,1fr) auto',
    columnGap: 8,
    padding: '10px 6px 12px 12px',
  },
  '@media (max-width: 375px)': { '& > .buttons': { flexDirection: 'column' } },
  // 进度和说明占满一行，手机上也不挤
  '& > .detail': { gridColumn: '1/-1', display: 'grid', gap: 8, padding: '10px 8px 0 0' },
  '& > .detail > small': { display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '0 16px' },
  '&[data-state=failed] .state': { color: role('error') },
})

/** 为什么没有做成。说不清的就说没有做完 */
function whyFailed(code: string, t: TFunction<'jobs'>): string {
  const [who = '', what = ''] = code.split('.')
  if (code === 'space') return t('failed.space')
  if (code === 'ai.response') return t('failed.response')
  if (code === 'storage.cache') return t('failed.cache')
  if (code === 'speech.bad') return t('failed.voice')
  if (code === 'content') return t('failed.content')
  if (code === 'align.cloud') return t('failed.cloudSound')
  if (code === 'cloud.gone') return t('failed.gone')
  if (code === 'cloud.broken') return t('failed.server')
  if (who === 'explain' && (what === 'full' || what === 'bad')) return t(`failed.${what}`)
  if (who === 'align' && (what === 'nothing' || what === 'format' || what === 'sound')) return t(`failed.${what}`)
  if ((who === 'openrouter' || who === 'deepgram') && (what === 'refused' || what === 'busy')) return t(`failed.${what}`, { service: serviceNames[who] })
  return t('failed.other')
}
/** 做到哪里了，或者为什么停着 */
function detailOf(job: Job, t: TFunction<'jobs'>): string {
  const percent = percentDone(job)
  if (job.state === 'waiting') return t('next')
  if (job.state === 'paused') return t(isShared(job.error) ? 'waitingForService' : 'stoppedAt', { percent })
  if (job.state === 'failed') return whyFailed(job.error ?? '', t)
  if (job.state === 'done') return t('finished')
  if (job.kind === 'upload' || job.kind === 'download') return t('moving', { done: job.done, total: job.total })
  if (job.kind !== 'import') return t('at', { percent })
  const chapters = chaptersOf(job)
  return chapters.done < chapters.total ? t('importAt', { percent, ...chapters }) : t('importPictures', { percent })
}

/** 一件事：哪本书、在做什么、做到哪里、花了多少 */
export function JobRow({ job, onLeave }: { job: Job; onLeave(): void }) {
  const { t } = useTranslation(['jobs', 'common'])
  const go = useGo()
  const menu = useMenu()
  const book = useData((s) => s.library.book(job.bookId))
  // 一章一个任务，不写是哪一章就分不清
  const aim = job.kind === 'explain' ? readExplainJob(job.id) : job.kind === 'speech' ? readSpeechJob(job.id) : null
  const native = aim && 'native' in aim ? aim.native : null
  const label = nativeLanguages.find((n) => n.code === native)?.label
  const mismatch = !!native && !!book && book.record.explainLang !== native
  const chapter = aim && book && book.chapters.length > 1 ? book.chapters.find((c) => c.id === aim.chapterId) : undefined
  const chapterTitle = useChapterTitle()
  const { id, kind, state, cost } = job
  const cancel = (what: Exclude<JobKind, 'upload'>) => {
    const undo = queue.cancel(id)
    toast(t(`cancelled.${what}`), { label: t('common:action.undo'), run: undo })
  }
  return (
    <Root data-testid={ids.jobs.row} data-id={id} data-state={state}>
      {book && <Seal face={faceOf(book)} size="var(--job-seal,40px)" />}
      <div className="name">
        <b>
          {t(`kind.${kind}`)}
          {label && ` · ${label}`}
        </b>
        {book && (
          <BookText as="small" className="title" lang={book.lang}>
            {book.title}
            {chapter && ` · ${chapterTitle(chapter)}`}
          </BookText>
        )}
      </div>
      <div className="buttons">
        {state === 'running' && <IconButton testId={ids.jobs.pause} size="medium" icon="pause" label={t('pause')} onClick={() => queue.pause(id)} />}
        {state === 'paused' && !mismatch && queue.canResume(job) && <IconButton testId={ids.jobs.resume} size="medium" icon="play" label={t('resume')} onClick={() => queue.resume(id)} />}
        {state === 'failed' && !mismatch && <IconButton testId={ids.jobs.retry} size="medium" icon="retry" label={t('retry')} onClick={() => queue.resume(id)} />}
        {state === 'done' ? <IconButton testId={ids.jobs.clear} size="medium" icon="close" label={t('clear')} onClick={() => queue.drop(id)} /> : <IconButton testId={ids.jobs.more} size="medium" icon="more" label={t('common:action.moreOf', { title: t(`kind.${kind}`) })} onClick={menu.open} />}
      </div>
      <div className="detail">
        {state !== 'waiting' && state !== 'done' && <Bar percent={percentDone(job)} idle={state !== 'running'} />}
        <small>
          <span className="state">{detailOf(job, t as unknown as TFunction<'jobs'>)}</span>
          {cost > 0 && <span style={{ whiteSpace: 'nowrap' }}>{t('spent', { cost })}</span>}
        </small>
        {mismatch && state !== 'done' && <small>{t('switchBack', { language: label ?? native })}</small>}
        {!mismatch && job.error === 'explain.full' && (
          <Button testId={ids.jobs.hurry} variant="tonal" onClick={() => hurry(id)} sx={{ justifySelf: 'start' }}>
            {t('hurry')}
          </Button>
        )}
      </div>
      <ActionMenu
        control={menu}
        label={t(`kind.${kind}`)}
        groups={[
          [
            book && {
              testId: ids.jobs.menuOpen,
              icon: 'book',
              label: t('openBook'),
              onSelect: () => {
                onLeave()
                go(paths.read(book.id))
              },
            },
            state === 'waiting' && { testId: ids.jobs.menuFirst, icon: 'next', label: t('first'), onSelect: () => queue.first(id) },
          ],
          // 上传不能取消：所有的数据都要同步，不想现在传就暂停
          [kind !== 'upload' && { testId: ids.jobs.menuCancel, icon: 'close', label: t(`cancel.${kind}`), danger: true, onSelect: () => cancel(kind) }],
        ]}
      />
    </Root>
  )
}
