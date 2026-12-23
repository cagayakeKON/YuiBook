import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { getData, type ResultView, run, setNote } from '../../data/index.ts'
import type { ExplainError } from '../../engine/explain.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button, Icon, IconButton, Pressable, TextInput, toast } from '../../ui/index.ts'
import { Part } from './Cards.tsx'
import { type Asked, lookup, useLookup } from './store.ts'

/** 出错的代码 → 给人看的话 */
export function useErrorText(): (code: ExplainError) => string {
  const { t } = useTranslation('lookup')
  return (code) => ({ 'explain.notConnected': t('error.notConnected'), 'explain.failed': t('error.failed'), 'explain.busy': t('error.busy') })[code]
}

const Answer = styled('div')(({ theme }) => ({ marginBottom: 20, '& > b': { fontWeight: 500, color: role('primary') }, '& > p': { ...theme.typography.body1, lineHeight: '28px', marginTop: 4 }, '& > button': { height: 36, margin: '4px 0 0 -12px' } }))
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
  fontSize: 16,
  lineHeight: '24px',
  '& > svg': { color: role('on-surface-variant') },
})
const Ask = styled(TextInput)({ width: '100%', marginTop: 16, paddingLeft: 20 })

/** 从书里来的结果没有现成的问题，按种类给几个 */
function useSuggestions(r: ResultView): string[] {
  const { t } = useTranslation('lookup')
  if (r.followUps.length) return r.followUps.map((f) => f.question)
  if (!r.place) return []
  if (r.kind === 'sentence') return [t('followUp.suggest.tone'), t('followUp.suggest.spoken')]
  if (r.kind === 'grammar') return [t('followUp.suggest.compare', { text: r.query })]
  return [t('followUp.suggest.casual', { text: r.query }), t('followUp.suggest.similar')]
}

/** 接着问。答案可以存进笔记 */
export function FollowUps({ r }: { r: ResultView }) {
  const { t } = useTranslation(['lookup', 'common'])
  const asked = useLookup((s) => s.asked)
  const [text, setText] = useState('')
  const errorText = useErrorText()
  const suggestions = useSuggestions(r).filter((q) => !asked.some((a) => a.question === q))
  const ask = (question: string) => void lookup.follow(question, r)
  const save = ({ question, answer }: Asked, n: number) => {
    const old = getData().records.notes.get(r.draft.id)?.text
    const undo = run(setNote({ favorite: r.draft, text: [old, `${question}\n${answer}`].filter(Boolean).join('\n\n') }))
    lookup.markSaved(n, true)
    toast(t('followUp.saved'), {
      label: t('common:action.undo'),
      run: () => {
        undo()
        lookup.markSaved(n, false)
      },
    })
  }
  return (
    <Part title={t('section.followUp')}>
      <div aria-live="polite">
        {asked.map((a, n) => (
          <Answer key={a.id} data-testid={ids.lookup.answer} data-state={a.error ? 'error' : a.answer === null ? 'waiting' : 'done'}>
            <b>{a.question}</b>
            <p>{a.error ? errorText(a.error) : (a.answer ?? t('followUp.thinking'))}</p>
            {a.answer && !a.error && (
              <Button testId={ids.lookup.answerSave} disabled={a.saved ?? false} onClick={() => save(a, n)}>
                {a.saved ? t('followUp.saved') : t('followUp.save')}
              </Button>
            )}
          </Answer>
        ))}
      </div>
      <Suggestions>
        {suggestions.map((q) => (
          <li key={q}>
            <Suggestion data-testid={ids.lookup.suggestion} data-id={q} onClick={() => ask(q)}>
              <span>{q}</span>
              <Icon name="chevronRight" size={18} />
            </Suggestion>
          </li>
        ))}
      </Suggestions>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          ask(text)
          setText('')
        }}
      >
        <Ask testId={ids.lookup.question} label={t('followUp.label')} look="search" value={text} onChange={setText} placeholder={t('followUp.hint')} input={{ enterKeyHint: 'send' }} endAdornment={<IconButton testId={ids.lookup.askMore} icon="send" type="submit" label={t('followUp.submit')} />} />
      </form>
    </Part>
  )
}
