import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type ModelChoice, type ModelUse, useSettings } from '../../data/index.ts'
import { chooseModel, chosenModel, costOf, defaultModel, MODELS, modelName, type Suggested, SYSTEM_VOICE } from '../../engine/models.ts'
import { type Catalog, catalog, type Listable, type Listed, loadCatalog } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { Button, FootNote, RadioGroup, RadioOption, SearchField, Tag } from '../../ui/index.ts'
import { openVoices, useMannerOf } from '../player/index.ts'
import { Card, Group, Lead, Line } from './parts.tsx'
import { TryModel, useTried } from './TryModel.tsx'

/** 一次最多列这么多，再多就让人搜 */
const MOST = 20

/** 一个模型：名字，和别的差在哪里，大约多少钱 */
function Option({ use, model, listed }: { use: ModelUse; model: ModelChoice & Partial<Suggested>; listed: Listed | undefined }) {
  const { t } = useTranslation('settings')
  const cost = costOf(use, model.id, listed?.price ?? null)
  const tried = useTried(model.id)
  const about = [
    model.note && t(`models.note.${model.note}`),
    cost && (cost.dollars === 0 ? t('models.free') : t(`models.cost.${cost.per}`, { dollars: cost.dollars })),
    use === 'text' && listed && !listed.sees && t('models.blind'),
    listed?.ends && t('models.ends', { date: new Date(`${listed.ends}T00:00`) }),
    use === 'text' && tried,
  ].filter((x) => !!x)
  return (
    <RadioOption
      testId={ids.settings.modelOption}
      value={model.id}
      title={
        <>
          {modelName(model, t('models.system'))}
          {model.id === defaultModel(use).id && <Tag>{t('models.default')}</Tag>}
        </>
      }
      detail={about.join(t('models.between'))}
    />
  )
}

/** OpenRouter 上别的模型：新的在前，用名字找 */
function More({ use, found, hidden }: { use: Listable; found: Catalog; hidden: ReadonlySet<string> }) {
  const { t } = useTranslation(['settings', 'common'])
  const [typed, setTyped] = useState('')
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  const rest = found.models.filter((m) => !hidden.has(m.id))
  if (found.state === 'ready' && !rest.length) return null
  const fits = rest.filter((m) => words.every((w) => `${m.name} ${m.id}`.toLowerCase().includes(w)))
  return (
    <>
      <Group>{t('models.more')}</Group>
      {found.state === 'ready' && (
        <>
          <SearchField testId={ids.settings.modelSearch} label={t('models.search')} placeholder={t('models.search')} clearLabel={t('common:action.clear')} size="small" value={typed} onChange={setTyped} />
          <div style={{ height: 8 }} />
          {fits.slice(0, MOST).map((m) => (
            <Option key={m.id} use={use} model={m} listed={m} />
          ))}
          <FootNote role="status" data-testid={ids.settings.modelCount} sx={{ mt: 2, px: 1 }}>
            {fits.length > MOST ? t('models.left', { count: fits.length - MOST }) : fits.length ? t('models.untried') : t('models.nothing')}
          </FootNote>
        </>
      )}
      {found.state === 'loading' && <FootNote sx={{ px: 1 }}>{t('models.loading')}</FootNote>}
      {found.state === 'failed' && (
        <FootNote sx={{ px: 1 }}>
          {t(found.problem === 'offline' ? 'models.offline' : 'models.busy')}
          <Button testId={ids.settings.modelRetry} size="small" onClick={() => void loadCatalog(use)}>
            {t('common:action.retry')}
          </Button>
        </FootNote>
      )}
    </>
  )
}

/** 给一件事选模型。选了马上生效 */
export function ModelPicker({ use }: { use: ModelUse }) {
  const { t } = useTranslation('settings')
  const { models, voice } = useSettings()
  const mannerOf = useMannerOf()
  const now = chosenModel(use, models)
  const listable = use === 'hear' ? null : use
  const found = useStore(catalog[listable ?? 'text'])
  useEffect(() => {
    if (listable) void loadCatalog(listable)
  }, [listable])
  const { suggested } = MODELS[use]
  // 进来时用的那个单独列在最上面。在下面选了别的，它不跟着跑，免得手指底下的东西变了
  const [mine] = useState(() => (suggested.some((m) => m.id === now.id) ? null : now))
  const listed = (id: string) => (listable ? found.models.find((m) => m.id === id) : undefined)
  const choose = (id: string) => {
    const it = suggested.find((m) => m.id === id) ?? (mine?.id === id ? mine : listed(id))
    if (it) chooseModel(use, it)
  }
  return (
    <>
      <Lead>{t(`models.${use}.about`)}</Lead>
      {use === 'speech' && now.id !== SYSTEM_VOICE && (
        <Card sx={{ marginBottom: '20px' }}>
          <Line title={t('voice')} hint={[voice, mannerOf(voice)].filter(Boolean).join(' · ')}>
            <Button testId={ids.settings.voice} variant="tonal" onClick={() => openVoices()}>
              {t('voicePick')}
            </Button>
          </Line>
        </Card>
      )}
      {use === 'text' && <TryModel model={now.id} />}
      <RadioGroup label={t(`models.${use}.name`)} value={now.id} onChange={choose}>
        {mine && (
          <>
            <Group>{t('models.mine')}</Group>
            <Option use={use} model={mine} listed={listed(mine.id)} />
          </>
        )}
        {listable && <Group>{t('models.suggested')}</Group>}
        {suggested.map((m) => (
          <Option key={m.id} use={use} model={m} listed={listed(m.id)} />
        ))}
        {listable && <More use={listable} found={found} hidden={new Set([...suggested.map((m) => m.id), ...(mine ? [mine.id] : [])])} />}
      </RadioGroup>
      {use === 'text' && <FootNote sx={{ mt: 3, px: 1 }}>{t('models.bookNote')}</FootNote>}
    </>
  )
}
