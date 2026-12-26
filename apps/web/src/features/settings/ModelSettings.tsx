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
import { Button, FootNote, Icon, type IconName, Notice, Pressable, toast } from '../../ui/index.ts'
import { Block, Card, Group, Lead } from './parts.tsx'
import { QuoteSwitch } from './QuoteSwitch.tsx'
import { NAMES, pickModel, showSection } from './store.ts'

export const LISTED = USES.filter((u) => u !== 'hear')
const ICONS: Record<ModelUse, IconName> = { text: 'spark', speech: 'speak', hear: 'mic', decide: 'select' }

const Row = styled(Pressable)({
  '&&': { display: 'grid', gridTemplateColumns: '44px minmax(0,1fr) 20px', gap: '0 14px', alignItems: 'center', width: '100%', padding: '14px 14px 14px 16px', borderRadius: 'inherit' },
  '& .icon': { display: 'grid', placeItems: 'center', width: 44, height: 44, borderRadius: corner.pill, background: role('secondary-container'), color: role('on-secondary-container') },
  '& .what > *': { display: 'block' },
  '& b': { fontSize: typeSize.body, lineHeight: '24px', fontWeight: 500 },
  // 模型的名字很长时在词之间换行，“默认”跟着最后一个词走，不会自己掉到下一行
  '& .now': { fontSize: typeSize.bodySmall, lineHeight: '22px', overflowWrap: 'anywhere', '& > i': { color: role('on-surface-variant'), whiteSpace: 'nowrap' } },
  '& small': { marginTop: 2, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty' },
  '& .wrong': { color: role('error') },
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
          <b>{t(`models.${use}.name`)}</b>
          <span className="now">
            {modelName(model, t('models.system'))}
            {id === defaultModel(use).id && <i>{`\u00a0·\u00a0${t('models.default')}`}</i>}
          </span>
          {trouble && <small className="wrong">{trouble}</small>}
          <small>{t(`models.${use}.does`)}</small>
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
      <Card>
        <QuoteSwitch />
        <UseRow use="text" />
        <UseRow use="speech" />
      </Card>
      <Block>
        <Group>{t('models.forAudio')}</Group>
        <Card>
          <UseRow use="hear" />
          <UseRow use="decide" />
        </Card>
      </Block>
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
          {missing.map((s) => (
            <span key={s} style={{ display: 'block' }}>
              {NAMES[s]} · {t(`keys.state.${connected[s]}`)}
            </span>
          ))}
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
