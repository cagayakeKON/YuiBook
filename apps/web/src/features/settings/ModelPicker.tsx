import { styled } from '@mui/material/styles'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useStore } from 'zustand'
import { type ModelChoice, type ModelUse, useSettings } from '../../data/index.ts'
import { chooseModel, chosenModel, costOf, defaultModel, MODELS, modelName, type Suggested } from '../../engine/models.ts'
import { type Catalog, catalog, type Listable, type Listed, loadCatalog } from '../../engine/openrouter/index.ts'
import { ids } from '../../testids.ts'
import { Button, FootNote, RadioGroup, RadioOption, SearchField, Tag, toast } from '../../ui/index.ts'
import { openVoices, useVoiceLabel } from '../player/index.ts'
import { Card, Group, Lead, Line, onPhone } from './parts.tsx'
import { TryModel, useTried } from './TryModel.tsx'

/** 手机上和下面的模型一样宽 */
const Search = styled(SearchField)({ '&&': { width: '100%', maxWidth: 420, marginBottom: 12, [onPhone]: { maxWidth: 'none' } } })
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
          {modelName(model)}
          {model.id === defaultModel(use).id && <Tag>{t('models.default')}</Tag>}
        </>
      }
      detail={about.join(t('models.between'))}
    />
  )
}

/** OpenRouter 上别的模型：新的在前，用名字找 */
function More({ use, found, fits }: { use: Listable; found: Catalog; fits: Listed[] }) {
  const { t } = useTranslation(['settings', 'common'])
  if (found.state === 'ready' && !fits.length) return null
  return (
    <>
      <Group>{t('models.more')}</Group>
      {found.state === 'ready' && (
        <>
          {fits.slice(0, MOST).map((m) => (
            <Option key={m.id} use={use} model={m} listed={m} />
          ))}
          <FootNote role="status" data-testid={ids.settings.modelCount} sx={{ mt: 2 }}>
            {fits.length > MOST ? t('models.left', { count: fits.length - MOST }) : fits.length ? t('models.untried') : t('models.nothing')}
          </FootNote>
        </>
      )}
      {found.state === 'loading' && <FootNote>{t('models.loading')}</FootNote>}
      {found.state === 'failed' && (
        <FootNote>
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
export function ModelPicker({ use, desktop = false }: { use: ModelUse; desktop?: boolean }) {
  const { t } = useTranslation(['settings', 'common'])
  const [typed, setTyped] = useState('')
  const { models, voice } = useSettings()
  const voiceLabel = useVoiceLabel()
  const now = chosenModel(use, models)
  const listable = use === 'hear' ? null : use
  const found = useStore(catalog[listable ?? 'text'])
  useEffect(() => {
    if (listable) void loadCatalog(listable)
  }, [listable])
  const { suggested } = MODELS[use]
  // 进来时用的那个单独列在最上面。在下面选了别的，它不跟着跑，免得手指底下的东西变了
  const [mine] = useState(() => (suggested.some((m) => m.id === now.id) ? null : now))
  const byId = new Map(found.models.map((m) => [m.id, m]))
  const listed = (id: string) => (listable ? byId.get(id) : undefined)
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  const fits = (m: ModelChoice) => {
    if (seen.has(m.id)) return false
    seen.add(m.id)
    const text = `${modelName(m)} ${m.id} ${listed(m.id)?.name ?? ''}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const showMine = mine && fits(mine)
  const matches = suggested.filter(fits)
  const others = listable ? found.models.filter(fits) : []
  const choose = (id: string) => {
    const it = suggested.find((m) => m.id === id) ?? (mine?.id === id ? mine : listed(id))
    if (!it) return
    chooseModel(use, it)
    if (desktop && id !== now.id) toast(t('desktop.changed', { name: t(`models.${use}.name`) }), { label: t('common:action.undo'), run: () => chooseModel(use, now) })
  }
  return (
    <>
      <Lead>{t(`models.${use}.about`)}</Lead>
      {use === 'speech' && (
        <Card sx={{ marginBottom: '20px' }}>
          <Line title={t('voice')} hint={voiceLabel(voice)}>
            <Button testId={ids.settings.voice} variant="tonal" onClick={() => openVoices()}>
              {t('voicePick')}
            </Button>
          </Line>
        </Card>
      )}
      {use === 'text' && <TryModel model={now.id} name={modelName(now)} />}
      <Search testId={ids.settings.modelSearch} label={t('models.search')} placeholder={t('models.search')} clearLabel={t('common:action.clear')} size="small" value={typed} onChange={setTyped} />
      {!showMine && !matches.length && !others.length && (
        <FootNote role="status" data-testid={ids.settings.modelCount}>
          {t('models.nothing')}
        </FootNote>
      )}
      <RadioGroup label={t(`models.${use}.name`)} value={now.id} onChange={choose}>
        {mine && showMine && (
          <>
            <Group>{t('models.mine')}</Group>
            <Option use={use} model={mine} listed={listed(mine.id)} />
          </>
        )}
        {listable && matches.length > 0 && <Group>{t('models.suggested')}</Group>}
        {matches.map((m) => (
          <Option key={m.id} use={use} model={m} listed={listed(m.id)} />
        ))}
        {listable && <More use={listable} found={found} fits={others} />}
      </RadioGroup>
      {use === 'text' && <FootNote sx={{ mt: 3 }}>{t('models.bookNote')}</FootNote>}
    </>
  )
}
