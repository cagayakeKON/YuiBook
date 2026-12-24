import { styled } from '@mui/material/styles'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type ModelUse, setSettings, useSettings } from '../../data/index.ts'
import { deepgram } from '../../engine/deepgram/index.ts'
import { chosenModel, defaultModel, modelName, SYSTEM_VOICE, USES } from '../../engine/models.ts'
import { catalog, keyStatus, loadCatalog, openrouter } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Button, FootNote, Icon, type IconName, Notice, Pressable, Tag, toast } from '../../ui/index.ts'
import { Card, Group, Lead } from './parts.tsx'
import { NAMES, pickModel, showSection } from './store.ts'

export const LISTED = USES.filter((u) => u !== 'hear')
const ICONS: Record<ModelUse, IconName> = { text: 'spark', speech: 'speak', hear: 'mic', decide: 'select' }

const Row = styled(Pressable)({
  '&&': { display: 'grid', gridTemplateColumns: '44px minmax(0,1fr) 20px', gap: '0 14px', alignItems: 'center', width: '100%', padding: '14px 14px 14px 16px', borderRadius: 'inherit' },
  '& .icon': { display: 'grid', placeItems: 'center', width: 44, height: 44, borderRadius: corner.pill, background: role('secondary-container'), color: role('on-secondary-container') },
  '& .what': { display: 'grid', gap: '6px 16px', alignItems: 'center' },
  '& b': { display: 'block', fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  '& small': { display: 'block', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& .now': { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px', fontSize: typeSize.bodySmall, lineHeight: '22px', overflowWrap: 'anywhere' },
  '& .wrong': { color: role('error') },
  '@container pane (min-width:560px)': { '& .what': { gridTemplateColumns: 'minmax(0,1fr) minmax(0,.8fr)' }, '& .now': { justifyContent: 'flex-end', textAlign: 'right' }, '& .wrong': { gridColumn: '1/-1' } },
})
const Cell = styled('div')({ background: role('paper'), borderRadius: radius.joint })

/** 选了的模型还在不在，是不是快停用了。只有取到列表才知道 */
function useTrouble(use: ModelUse, id: string): string | null {
  const { t } = useTranslation('settings')
  const { state, all, models } = useStore(catalog[use === 'hear' ? 'text' : use])
  if (use === 'hear' || state !== 'ready' || id === SYSTEM_VOICE) return null
  if (!all.has(id)) return t('models.gone')
  const ends = models.find((m) => m.id === id)?.ends
  return ends ? t('models.ends', { date: new Date(`${ends}T00:00`) }) : null
}
function UseRow({ use }: { use: ModelUse }) {
  const { t } = useTranslation('settings')
  const { models } = useSettings()
  const model = chosenModel(use, models)
  const { id } = model
  const trouble = useTrouble(use, id)
  return (
    <Cell>
      <Row data-testid={ids.settings.model} data-id={use} data-model={id} onClick={() => pickModel(use)}>
        <span className="icon">
          <Icon name={ICONS[use]} size={22} />
        </span>
        <span className="what">
          <span>
            <b>{t(`models.${use}.name`)}</b>
            <small>{t(`models.${use}.does`)}</small>
          </span>
          <span className="now">
            {modelName(model, t('models.system'))}
            {id === defaultModel(use).id && <Tag>{t('models.default')}</Tag>}
          </span>
          {trouble && <small className="wrong">{trouble}</small>}
        </span>
        <Icon name="chevronRight" size={20} />
      </Row>
    </Cell>
  )
}

/** 四件事各用哪个模型。没换过的显示默认的，不会是空的 */
export function ModelSettings() {
  const { t } = useTranslation(['settings', 'common'])
  const { models } = useSettings()
  const connected = { openrouter: useStore(openrouter.connection, keyStatus), deepgram: useStore(deepgram.connection, keyStatus) } as const
  const on = connected.openrouter === 'ready'
  // 连上了才顺便看一眼选了的还在不在；没连上的，点进去选时才取
  useEffect(() => {
    if (on) for (const use of LISTED) void loadCatalog(use)
  }, [on])
  const missing = (['openrouter', 'deepgram'] as const).filter((s) => connected[s] !== 'ready')
  const [first] = missing
  const changed = USES.some((u) => models[u])
  const reset = () => {
    setSettings({ models: {} })
    toast(t('models.wasReset'), { label: t('common:action.undo'), run: () => setSettings({ models }) })
  }
  return (
    <>
      <Lead>{t('models.lead')}</Lead>
      <Group>{t('models.forReading')}</Group>
      <Card>
        <UseRow use="text" />
      </Card>
      <Group>{t('models.forSpeech')}</Group>
      <Card>
        <UseRow use="speech" />
      </Card>
      <Group>{t('models.forAudio')}</Group>
      <Card>
        <UseRow use="hear" />
        <UseRow use="decide" />
      </Card>
      {first && (
        <Notice
          testId={ids.settings.modelNotice}
          title={missing.length > 1 ? t('models.noKeys') : t('models.noKey', { service: NAMES[first] })}
          action={
            <Button testId={ids.settings.modelKeys} variant="filled" onClick={() => showSection('keys')}>
              {t('keys.enter')}
            </Button>
          }
        >
          {missing.map((s) => `${NAMES[s]} · ${t(`keys.state.${connected[s]}`)} · ${t(`keys.${s}.use`)}`).join(' · ')}
        </Notice>
      )}
      <FootNote sx={{ mt: 4 }}>
        {t('models.fresh')}
        {changed && (
          <Button testId={ids.settings.modelReset} size="small" onClick={reset}>
            {t('models.reset')}
          </Button>
        )}
      </FootNote>
    </>
  )
}
