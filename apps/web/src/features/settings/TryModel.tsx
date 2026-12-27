import { styled } from '@mui/material/styles'
import { defaultLanguage, language, nativeLanguages } from '@yuibook/languages'
import { isFunctionWord } from '@yuibook/shared'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { getData, recentBooks, useNativeLang } from '../../data/index.ts'
import { trials, trySentence } from '../../engine/explain/index.ts'
import { keyStatus, openrouter } from '../../engine/openrouter/index.ts'
import { troubleOf } from '../../i18n/trouble.ts'
import { ids } from '../../testids.ts'
import { radius, role, typeSize } from '../../theme/index.ts'
import { BookText, Button } from '../../ui/index.ts'
import { onPhone } from './parts.tsx'

const Root = styled('section')({
  [onPhone]: { marginBottom: 16, padding: 14, background: `color-mix(in srgb, ${role('primary-container')} 28%, ${role('paper')})` },
  marginBottom: 24,
  padding: '14px 12px 14px 18px',
  borderRadius: radius.field,
  background: role('paper'),
  '& > div:first-of-type': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px', '& > p': { flex: '1 1 180px', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 } },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', fontWeight: 400, color: role('on-surface-variant'), textWrap: 'pretty', fontVariantNumeric: 'tabular-nums' },
})
const Said = styled('div')({ margin: '12px 6px 4px 0', fontSize: typeSize.bodyLarge, lineHeight: '28px', '& > p + p': { marginTop: 4 } })
const Words = styled('ul')({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2px 16px',
  margin: '6px 0',
  '& > li': { fontSize: typeSize.caption, lineHeight: '24px', color: role('on-surface-variant'), '& > b': { marginRight: 6, fontSize: typeSize.bodySmall, fontWeight: 500, color: role('on-surface') } },
})
const tenths = (ms: number) => Math.round(ms / 100) / 10

/** 用现在选的模型真的问一句，看多快、多少钱、写得怎样。换一个再试，可以比着看 */
export function TryModel({ model, name }: { model: string; name: string }) {
  const { t } = useTranslation(['settings', 'explain'])
  const connected = useStore(openrouter.connection, keyStatus) === 'ready'
  const native = useNativeLang()
  const trial = useStore(trials, (all) => (all[model]?.native === native ? all[model] : undefined))
  const [book] = recentBooks(getData())
  const lang = trial?.lang ?? book?.lang.code ?? defaultLanguage.code
  if (!connected) return null
  const { explain, justify } = language(lang)
  const { state, result } = trial ?? {}
  const words = result?.parts.filter((p) => p.meaning && !isFunctionWord(p)) ?? []
  return (
    <Root data-testid={ids.settings.trial} data-id={model} data-state={state ?? 'idle'}>
      <div>
        <p>
          {t('models.try.title')}
          <small style={{ overflowWrap: 'anywhere' }}>{t('models.try.paid', { model: name, language: nativeLanguages.find((l) => l.code === native)?.label ?? native })}</small>
          <small>{state === 'done' ? t('models.try.took', { first: tenths(trial?.first ?? 0), total: tenths(trial?.total ?? 0), cost: trial?.cost ?? 0 }) : t(state === 'running' ? 'models.try.running' : 'models.try.hint')}</small>
        </p>
        <Button testId={ids.settings.trialRun} variant="tonal" busy={state === 'running'} disabled={state === 'running'} onClick={() => void trySentence(model, lang, native)}>
          {t(trial && state !== 'running' ? 'models.try.again' : 'models.try.run')}
        </Button>
      </div>
      {trial && (
        <Said aria-live="polite">
          <BookText as="p" lang={language(lang)} data-loose={justify ? undefined : ''}>
            {explain.trial}
          </BookText>
          {result?.meaning && <p>{result.meaning}</p>}
          {state === 'failed' && <p>{t(`explain:trouble.${troubleOf(trial.code ?? '')}`)}</p>}
        </Said>
      )}
      {words.length > 0 && (
        <Words>
          {words.map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: 一句里的词，顺序不会变，写法可能重复
            <li key={i}>
              <BookText as="b" lang={language(lang)}>
                {w.text}
              </BookText>
              {w.meaning}
            </li>
          ))}
        </Words>
      )}
    </Root>
  )
}
/** 这个模型刚才试的结果，写在它的名字下面 */
export function useTried(model: string): string {
  const { t } = useTranslation('settings')
  const native = useNativeLang()
  const trial = useStore(trials, (all) => (all[model]?.native === native ? all[model] : undefined))
  return trial?.state === 'done' ? t('models.try.tried', { total: tenths(trial.total ?? 0), cost: trial.cost ?? 0 }) : ''
}
