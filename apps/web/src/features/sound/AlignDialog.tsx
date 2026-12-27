import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type Book, useData } from '../../data/index.ts'
import { type Plan, planAlign, startAlign } from '../../engine/align/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { modelFor } from '../../engine/models.ts'
import { openrouter } from '../../engine/openrouter/index.ts'
import { clock } from '../../engine/time.ts'
import { hasNativeAiQueue } from '../../platform/index.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { BookText, Button, CheckRow, closeToast, createDialogStore, Dialog, Fact, Facts, FootNote, Notice, toast } from '../../ui/index.ts'
import { useCloudBook } from '../cloud/index.ts'
import { openJobs } from '../jobs/index.ts'
import { openSettings } from '../settings/index.ts'
import { isPrepared } from './store.ts'

/** 可选的一项，和上面几件事用同样的底色和边距，图标和方框在同一条竖线上 */
const Assist = styled('div')({ marginTop: 8, borderRadius: radius.field, background: role('surface-container'), overflow: 'hidden', '& > label': { padding: '14px 18px', gap: 16, borderRadius: 0 } })
const dialog = createDialogStore<{ bookId: string }>()
export function openAlign(bookId: string): void {
  // 刚配上录音就来对齐时，手机上“已配上录音”的提示会盖住下面的按钮
  closeToast()
  dialog.open({ bookId })
}

/** 开始对齐以前说清楚：花多少、要多久、什么会发出去。缺密钥、不能对齐也在这里说 */
export function AlignDialog() {
  const { value, session } = dialog.use()
  const book = useData((s) => s.library.book(value?.bookId))
  return book?.recording ? <Form key={session} book={book} /> : null
}
function Form({ book }: { book: Book }) {
  const { t } = useTranslation(['sound', 'common'])
  const { open } = dialog.use()
  const key = useStore(deepgram.connection, (c) => c.state)
  const askKey = useStore(openrouter.connection, (c) => c.state)
  const [assist, setAssist] = useState(false)
  const asks = askKey === 'on' && assist
  const [plan, setPlan] = useState<Plan | null>(null)
  const prepared = isPrepared(book)
  const away = useCloudBook(book)
  // biome-ignore lint/correctness/useExhaustiveDependencies: 书准备好了再算一次
  useEffect(() => {
    let here = true
    void planAlign(book).then((p) => here && setPlan(p))
    return () => {
      here = false
    }
  }, [book.id, prepared, away === null])
  useEffect(() => {
    for (const it of [deepgram, openrouter]) if (!it.connection.getState().usage) void it.refresh()
  }, [])
  const problem = plan?.problem
  const missing = key === 'none' && !problem
  const start = () => {
    dialog.close()
    void startAlign(book.id, asks)
    toast(t('align.started'), { label: t('align.see'), passing: true, run: openJobs })
  }
  const goKey = (variant: 'filled' | 'tonal') => (
    <Button testId={ids.sound.alignKey} variant={variant} onClick={() => openSettings('keys', dialog.close)}>
      {t('align.goKey')}
    </Button>
  )
  return (
    <Dialog
      testId={ids.sound.alignDialog}
      open={open}
      title={t('align.title')}
      description={<BookText lang={book.lang}>{book.title}</BookText>}
      onClose={dialog.close}
      actions={
        <>
          <Button testId={ids.sound.alignCancel} onClick={dialog.close}>
            {t('common:action.cancel')}
          </Button>
          {missing ? (
            goKey('filled')
          ) : (
            <Button testId={ids.sound.alignStart} variant="filled" disabled={!plan || !!problem || key !== 'on'} onClick={start}>
              {t(asks ? 'align.startAssisted' : 'align.start')}
            </Button>
          )}
        </>
      }
    >
      {problem ? (
        <Notice
          testId={ids.sound.alignNotice}
          bad={problem === 'format'}
          title={t(`align.${problem}`)}
          action={
            problem === 'cloud' &&
            away?.state === 'away' && (
              <Button testId={ids.sound.alignDownload} variant="tonal" onClick={away.act}>
                {t('align.download')}
              </Button>
            )
          }
        >
          {t(`align.${problem}Detail`, { size: away?.total ?? 0 })}
        </Notice>
      ) : missing ? (
        <Notice testId={ids.sound.alignNotice} title={t('align.missing')}>
          {t('align.missingDetail')}
        </Notice>
      ) : askKey === 'none' ? (
        <Notice testId={ids.sound.alignNotice} title={t('align.noAsk')} action={goKey('tonal')}>
          {t('align.noAskDetail')}
        </Notice>
      ) : null}
      {plan && problem !== 'format' && problem !== 'cloud' && (
        <>
          <What plan={plan} duration={book.record.audio?.duration ?? 0} asks={asks} />
          <Assist>
            <CheckRow testId={ids.sound.alignAssist} id="assist" title={t('align.assist')} detail={t('align.assistDetail', { model: modelFor('decide').name })} disabled={askKey !== 'on'} checked={asks} onChange={setAssist} />
          </Assist>
          <FootNote sx={{ mt: 4 }}>{t(hasNativeAiQueue() ? 'align.resumeAndroid' : 'align.resume')}</FootNote>
        </>
      )}
    </Dialog>
  )
}
function What({ plan: { seconds, dollars, minutes }, duration, asks }: { plan: Plan; duration: number; asks: boolean }) {
  const { t } = useTranslation('sound')
  const left = clock(seconds)
  return (
    <Facts>
      {seconds === 0 ? (
        <Fact icon="tag" title={t('align.costNone')}>
          {t('align.costNoneDetail')}
        </Fact>
      ) : dollars === null ? (
        <Fact icon="tag" title={t('align.costUnknown')}>
          {t('align.costUnknownDetail', { model: modelFor('hear').name, duration: left })}
        </Fact>
      ) : (
        <Fact icon="tag" title={t('align.cost', { cost: dollars })}>
          {t(asks ? 'align.costAskDetail' : 'align.costDetail')}
        </Fact>
      )}
      <Fact icon="clock" title={t('align.time', { count: minutes })}>
        {seconds > 0 && seconds < duration ? t('align.timeLeftDetail', { duration: left }) : t('align.timeDetail', { duration: clock(duration) })}
      </Fact>
      {/* 识别过的录音不会再发 */}
      <Fact icon="send" title={t(seconds > 0 ? 'align.sent' : asks ? 'align.sentText' : 'align.sentNone')}>
        {asks ? t(seconds > 0 ? 'align.sentAskDetail' : 'align.sentTextDetail', { model: modelFor('decide').name }) : t(seconds > 0 ? 'align.sentDetail' : 'align.sentNoneDetail')}
      </Fact>
    </Facts>
  )
}
