import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { nativeOf, type ResultView, run, setNote, type Talk, talkKey, useData } from '../../data/index.ts'
import { type Answering, answering, askMore, dropTalk, forgetAnswer, keepTalk, talkIn } from '../../engine/explain/index.ts'
import { background } from '../../errors.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Button, Icon, IconButton, Pressable, TextInput, toast, withUndo } from '../../ui/index.ts'
import { Asking, TroubleButtons, troubleOf, useConnected, useSlow } from '../explain/index.ts'
import { Part } from './Cards.tsx'
import { useAnswerRows } from './useWhole.ts'

const Root = styled('div')(({ theme }) => ({
  marginBottom: 20,
  '& > .question': { display: 'flex', alignItems: 'start', gap: 8, '& > b': { flex: 1, fontWeight: 500, lineHeight: '28px', color: role('primary') }, '& > button': { margin: '-8px -10px 0 0' } },
  '& > p': { ...theme.typography.body1, lineHeight: '28px', marginTop: 4, whiteSpace: 'pre-line' },
  '& > button': { height: 36, margin: '4px 0 0 -12px' },
}))
const Suggestions = styled('ul')({
  '& > li': { borderTop: `1px solid ${role('outline-variant')}` },
  '& > li:last-of-type': { borderBottom: `1px solid ${role('outline-variant')}` },
})
const Suggestion = styled(Pressable)({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  width: 'calc(100% + 24px)',
  margin: '0 -12px',
  padding: 12,
  minHeight: 52,
  fontSize: typeSize.body,
  lineHeight: '24px',
  '& > svg': { color: role('on-surface-variant') },
})
const Ask = styled(TextInput)({ width: '100%', marginTop: 16, paddingLeft: 20 })

/** 没有现成的问题时，按种类给几个 */
function useSuggestions(r: ResultView): { question: string; answer: string }[] {
  const { t } = useTranslation('lookup')
  if (r.followUps.length) return r.followUps
  const list = {
    sentence: [t('followUp.suggest.tone'), t('followUp.suggest.spoken')],
    grammar: [t('followUp.suggest.compare', { text: r.query })],
    image: [],
    word: [t('followUp.suggest.casual', { text: r.query }), t('followUp.suggest.similar')],
    phrase: [t('followUp.suggest.casual', { text: r.query }), t('followUp.suggest.similar')],
  }[r.kind]
  return list.map((question) => ({ question, answer: '' }))
}

/** 问过的一条。答案可以存进笔记，也可以删掉 */
function Answered({ r, talk }: { r: ResultView; talk: Talk }) {
  const { t } = useTranslation(['lookup', 'common'])
  const note = useData((s) => s.records.notes.get(r.draft.id)?.text ?? '')
  const [folded, setFolded] = useState(false)
  const mine = `${talk.question}\n${talk.answer}`
  const saved = note.includes(mine)
  const save = () => toast(t('followUp.saved'), { label: t('common:action.undo'), run: run(setNote({ favorite: r.draft, text: [note, mine].filter(Boolean).join('\n\n') })) })
  const remove = () => void withUndo(() => dropTalk(r, talk.question), t('followUp.removed'), t('common:action.undo'), { area: 'lookup', level: 'error', code: 'lookup.failed' })
  return (
    <Root data-testid={ids.lookup.answer} data-state="done">
      <div className="question">
        <b>{talk.question}</b>
        <Button testId={ids.lookup.fold} onClick={() => setFolded(!folded)}>
          {t(folded ? 'followUp.expand' : 'followUp.fold')}
        </Button>
        <IconButton testId={ids.lookup.answerRemove} icon="delete" size="small" label={t('followUp.remove', { question: talk.question })} hint={t('followUp.removeShort')} onClick={remove} />
      </div>
      {!folded && <p>{talk.answer}</p>}
      <Button testId={ids.lookup.answerSave} disabled={saved} onClick={save}>
        {saved ? t('followUp.saved') : t('followUp.save')}
      </Button>
    </Root>
  )
}
/** 正在问的，边写边看；没有做成的说明原因 */
function Asked({ question, now, onRetry }: { question: string; now: Answering; onRetry(): void }) {
  const { t } = useTranslation(['lookup', 'explain'])
  const slow = useSlow(now.code || now.text ? null : now.since)
  const trouble = now.code ? troubleOf(now.code) : null
  return (
    <Root data-testid={ids.lookup.answer} data-state={trouble ? 'error' : now.done ? 'done' : 'waiting'}>
      <div className="question">
        <b>{question}</b>
      </div>
      {trouble ? (
        <>
          <p>{trouble === 'key' ? t('error.askKey') : t(`explain:trouble.${trouble}`)}</p>
          <TroubleButtons trouble={trouble} onRetry={onRetry} />
        </>
      ) : (
        <p>{now.text || <Asking slow={slow} what="thinking" />}</p>
      )}
    </Root>
  )
}

/**
 * 接着问。问过的留着，下次打开同样的内容还在。
 * quiet 是在翻看收藏：问过的照样看得见，提问的地方点了才打开，没接上 AI、又没有现成的回答时不提。
 */
export function FollowUps({ r, quiet = false }: { r: ResultView; quiet?: boolean }) {
  const { t } = useTranslation('lookup')
  const [text, setText] = useState('')
  const [opened, setOpened] = useState(!quiet)
  const connected = useConnected()
  const rows = useAnswerRows(talkKey(nativeOf(r), r))
  const talks = rows?.find((x) => x.key === talkKey(nativeOf(r), r))?.talks ?? []
  const start = talkIn(r, '')
  const known = new Set(talks.map((x) => x.question))
  const asked = Object.entries(
    useStore(
      answering,
      useShallow((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith(start)))),
    ),
  ).flatMap(([key, now]) => (known.has(key.slice(start.length)) ? [] : [{ key, now, question: key.slice(start.length) }]))
  const suggestions = useSuggestions(r).filter((x) => !known.has(x.question) && !asked.some((a) => a.question === x.question))
  const ask = (question: string) => {
    const q = question.trim()
    if (!q || known.has(q)) return
    const key = talkIn(r, q)
    const current = answering.getState()[key]
    if (current && !current.code) return
    if (current) forgetAnswer(key)
    void background(
      async () => {
        await askMore(r, q)
        setText((value) => (value.trim() === q ? '' : value))
      },
      { area: 'lookup', level: 'error', code: 'lookup.failed', visible: true },
    )
  }
  const can = connected === true || suggestions.some((x) => x.answer)
  const opener = quiet && !opened && can && (
    <Button testId={ids.lookup.askOpen} edge="start" icon="ask" onClick={() => setOpened(true)}>
      {t('section.followUp')}
    </Button>
  )
  // 还没有问过，就只是一个按钮，不占一整段
  if (quiet && !opened && !talks.length && !asked.length) return opener || null
  const composing = opened && (!quiet || connected === true)
  return (
    <Part title={t('section.followUp')}>
      <div aria-live="polite">
        {talks.map((x) => (
          <Answered key={x.question} r={r} talk={x} />
        ))}
        {asked.map((a) => (
          <Asked
            key={a.key}
            question={a.question}
            now={a.now}
            onRetry={() => {
              forgetAnswer(a.key)
              ask(a.question)
            }}
          />
        ))}
      </div>
      {opener}
      {opened && (
        <Suggestions>
          {suggestions.map(
            (x) =>
              (composing || x.answer) && (
                <li key={x.question}>
                  <Suggestion data-testid={ids.lookup.suggestion} data-id={x.question} onClick={() => (x.answer ? void background(() => keepTalk(r, x.question, x.answer), { area: 'lookup', level: 'error', code: 'lookup.failed' }) : ask(x.question))}>
                    <span>{x.question}</span>
                    {x.answer && <small>{t('followUp.ready')}</small>}
                    <Icon name="chevronRight" size={18} />
                  </Suggestion>
                </li>
              ),
          )}
        </Suggestions>
      )}
      {composing && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            ask(text)
          }}
        >
          <Ask
            testId={ids.lookup.question}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
            }}
            label={t('followUp.about', { query: r.query })}
            look="search"
            value={text}
            onChange={setText}
            placeholder={t('followUp.hint')}
            input={{ enterKeyHint: 'send' }}
            endAdornment={<IconButton testId={ids.lookup.askMore} disabled={!text.trim() || known.has(text.trim()) || asked.some((a) => a.question === text.trim() && !a.now.code)} icon="send" type="submit" label={t('followUp.submit')} />}
          />
        </form>
      )}
    </Part>
  )
}
