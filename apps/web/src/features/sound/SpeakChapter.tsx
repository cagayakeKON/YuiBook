import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, type Chapter, setSettings, useData, usesRecording } from '../../data/index.ts'
import { modelFor } from '../../engine/models.ts'
import { percentDone, queue } from '../../engine/queue/index.ts'
import { type Aim, planChapter, readSpeechJob, type SpeechPlan, spokenIn, startSpeech, voiceOf } from '../../engine/speech/index.ts'
import { clock } from '../../engine/time.ts'
import { ids } from '../../testids.ts'
import { BookText, Button, closeToast, createDialogStore, Dialog, Fact, Facts, FootNote, IconButton, Notice, toast } from '../../ui/index.ts'
import { openJobs } from '../jobs/index.ts'
import { useMannerOf, useSpeechOn, useSpoken } from '../player/index.ts'
import { openSettings } from '../settings/index.ts'

const dialog = createDialogStore<{ bookId: string; chapterId: string; title: string }>()
export const openSpeakChapter = (value: { bookId: string; chapterId: string; title: string }): void => {
  closeToast()
  dialog.open(value)
}

/** 这一章正在做、排着队、停着的那件事 */
function useJob(bookId: string, chapterId: string) {
  return useStore(queue.jobs, (jobs) =>
    Object.values(jobs).find((j) => {
      const aim = j.kind === 'speech' && j.state !== 'done' ? readSpeechJob(j.id) : null
      return aim?.bookId === bookId && aim.chapterId === chapterId
    }),
  )
}

/** 目录里每章右边的按钮：还没有、做了一部分、都有了。这一章有录音时不用 */
export function ChapterSpeech({ book, chapter, title }: { book: Book; chapter: Chapter; title: string }) {
  const { t } = useTranslation('sound')
  const on = useSpeechOn() !== 'system'
  const have = spokenIn(book, chapter, useSpoken(book.id, voiceOf(book)))
  const job = useJob(book.id, chapter.id)
  const { count } = chapter
  if (!count || !chapter.done || !on || (usesRecording(book) && book.recording?.heard[chapter.index])) return null
  const state = job ? 'busy' : have >= count ? 'all' : have ? 'some' : 'none'
  const label = t(`chapter.${state}`, { title, count: have, total: count })
  return (
    <IconButton
      testId={ids.reader.contentsSpeech}
      data-id={chapter.id}
      data-state={state}
      size="medium"
      {...(state === 'none' || state === 'all' ? { icon: state === 'all' ? ('check' as const) : ('speak' as const) } : { ring: { percent: job ? percentDone(job) : Math.max(4, Math.round((have / count) * 100)), icon: 'speak' as const, bad: !!job?.error } })}
      label={label}
      onClick={() => openSpeakChapter({ bookId: book.id, chapterId: chapter.id, title })}
    />
  )
}

/** 生成一章以前说清楚：还差多少、多长、多少钱。念过的不算钱 */
export function SpeakChapterDialog() {
  const { value, session } = dialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  const chapter = book?.chapters.find((c) => c.id === value?.chapterId)
  return book && chapter && value ? <Form key={session} book={book} chapter={chapter} title={value.title} /> : null
}
function Form({ book, chapter, title }: { book: Book; chapter: Chapter; title: string }) {
  const { t } = useTranslation(['sound', 'common'])
  const { open } = dialog.use()
  const on = useSpeechOn() === 'on'
  const mannerOf = useMannerOf()
  const voice = voiceOf(book)
  const job = useJob(book.id, chapter.id)
  /** 整章重新念：从什么时候起的才算新的 */
  const [since, setSince] = useState(0)
  const [plan, setPlan] = useState<SpeechPlan | null>(null)
  const [failed, setFailed] = useState(false)
  const running = !!job
  // biome-ignore lint/correctness/useExhaustiveDependencies: 做完了再算一次
  useEffect(() => {
    let here = true
    setPlan(null)
    planChapter({ bookId: book.id, chapterId: chapter.id, voice, since }).then(
      (p) => here && setPlan(p),
      () => here && setFailed(true),
    )
    return () => {
      here = false
    }
  }, [book.id, chapter.id, voice, since, running])
  const aim: Aim = { bookId: book.id, chapterId: chapter.id, voice, since }
  const start = () => {
    if (!plan) return
    dialog.close()
    setSettings({ speechAgreed: true })
    void startSpeech(aim, plan)
    toast(t('chapter.started'), { label: t('align.see'), passing: true, run: openJobs })
  }
  const see = () => {
    dialog.close()
    openJobs()
  }
  const all = plan?.left === 0
  return (
    <Dialog
      testId={ids.sound.speechDialog}
      open={open}
      title={t(since ? 'chapter.againTitle' : 'chapter.title')}
      description={<BookText lang={book.lang}>{title}</BookText>}
      onClose={dialog.close}
      extra={
        all &&
        on &&
        !job && (
          <Button testId={ids.sound.speechAgain} icon="loop" onClick={() => setSince(Date.now())}>
            {t('chapter.again')}
          </Button>
        )
      }
      actions={
        <>
          <Button testId={ids.sound.speechCancel} {...(all ? { variant: 'filled' as const } : {})} onClick={dialog.close}>
            {t(all || job ? 'common:action.close' : 'common:action.cancel')}
          </Button>
          {job ? (
            <Button testId={ids.sound.speechSee} variant="filled" onClick={see}>
              {t('align.see')}
            </Button>
          ) : !on ? (
            <Button testId={ids.sound.speechSetup} variant="filled" onClick={() => openSettings('keys')}>
              {t('align.goKey')}
            </Button>
          ) : (
            !all && (
              <Button testId={ids.sound.speechStart} variant="filled" disabled={!plan} onClick={start}>
                {t('chapter.start')}
              </Button>
            )
          )}
        </>
      }
    >
      {job ? (
        <Notice testId={ids.sound.speechNotice} bad={!!job.error} title={t(job.state === 'running' ? 'chapter.running' : job.state === 'waiting' ? 'chapter.waiting' : 'chapter.stopped')}>
          {t('chapter.progress', { percent: percentDone(job) })}
        </Notice>
      ) : failed ? (
        <Notice testId={ids.sound.speechNotice} bad title={t('chapter.unread')}>
          {t('common:error.chapter')}
        </Notice>
      ) : (
        <>
          {!on && (
            <Notice testId={ids.sound.speechNotice} title={t('chapter.noKey')}>
              {t('chapter.noKeyDetail')}
            </Notice>
          )}
          {plan && (
            <Facts data-testid={ids.sound.speechState} data-id={plan.left}>
              <Fact icon={all ? 'check' : 'speak'} title={all ? t('chapter.ready') : t('chapter.left', { count: plan.left, total: plan.total })}>
                {all ? t('chapter.readyDetail') : t(since ? 'chapter.againDetail' : 'chapter.leftDetail', { duration: clock(plan.seconds) })}
              </Fact>
              {!all && (
                <>
                  <Fact icon="tag" title={plan.dollars === null ? t('chapter.costUnknown') : t('chapter.cost', { cost: Math.max(0.001, plan.dollars) })}>
                    {t('chapter.costDetail')}
                  </Fact>
                  <Fact icon="audio" title={[voice, mannerOf(voice)].filter(Boolean).join(' · ')}>
                    {t('chapter.voiceDetail', { model: modelFor('speech').name })}
                  </Fact>
                </>
              )}
            </Facts>
          )}
          {!all && <FootNote sx={{ mt: 4 }}>{t('chapter.resume')}</FootNote>}
        </>
      )}
    </Dialog>
  )
}
