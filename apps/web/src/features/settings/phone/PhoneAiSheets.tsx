import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { useSettings } from '../../../data/index.ts'
import { chooseModel, chosenModel, costOf, defaultModel, MODELS, modelName } from '../../../engine/models.ts'
import { ids } from '../../../testids.ts'
import { role, typeSize } from '../../../theme/index.ts'
import { Pressable } from '../../../ui/index.ts'
import { PhoneIcon } from './icons.tsx'
import { PhoneSheet } from './PhoneSheet.tsx'
import { GroupBody, PhoneNote } from './styles.ts'

/* ---------- Compact choice sheet for short Deepgram hear list ---------- */
const ChoiceRow = styled(Pressable)({
  '&&': {
    display: 'flex',
    alignItems: 'center',
    position: 'relative',
    width: '100%',
    gap: 12,
    minHeight: 56,
    padding: '12px 16px',
    borderRadius: 0,
    textAlign: 'left',
  },
  '& + &::before': {
    content: '""',
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: 1,
    background: `color-mix(in srgb, ${role('outline-variant')} 60%, transparent)`,
  },
  '&.Mui-focusVisible': {
    outline: `2px solid ${role('primary')}`,
    outlineOffset: -2,
  },
  '& > .choice-text': {
    flex: 1,
    minWidth: 0,
    '& > b': {
      display: 'block',
      fontSize: typeSize.bodySmall,
      lineHeight: '22px',
      fontWeight: 550,
      color: role('on-surface'),
      overflowWrap: 'anywhere',
    },
    '& > small': {
      display: 'block',
      fontSize: typeSize.captionSmall,
      lineHeight: '19px',
      color: role('on-surface-variant'),
      marginTop: 2,
      textWrap: 'pretty',
    },
  },
  '& > .choice-mark': {
    color: role('primary'),
    flex: 'none',
    display: 'grid',
    placeItems: 'center',
  },
})

export function PhoneHearSheet({ onClose }: { onClose(): void }) {
  const { t } = useTranslation('settings')
  const { models } = useSettings()
  const current = chosenModel('hear', models)
  const def = defaultModel('hear').id

  return (
    <PhoneSheet title={t('phone.ai.hearModel')} onClose={onClose}>
      <GroupBody role="radiogroup" aria-label={t('phone.ai.hearModel')}>
        {MODELS.hear.suggested.map((m) => {
          const selected = current.id === m.id
          const cost = costOf('hear', m.id, null)
          const details = [m.id === def && t('models.default'), m.note && t(`models.note.${m.note}`), cost && (cost.dollars === 0 ? t('models.free') : t(`models.cost.${cost.per}`, { dollars: cost.dollars }))].filter(Boolean)
          return (
            <ChoiceRow
              key={m.id}
              role="radio"
              aria-checked={selected}
              data-testid={ids.settings.modelOption}
              data-id={m.id}
              onClick={() => {
                chooseModel('hear', m)
                onClose()
              }}
            >
              <span className="choice-text">
                <b>{modelName(m, t('models.system'))}</b>
                {details.length > 0 && <small>{details.join(' · ')}</small>}
              </span>
              {selected && (
                <span className="choice-mark">
                  <PhoneIcon name="ok" size={18} />
                </span>
              )}
            </ChoiceRow>
          )
        })}
      </GroupBody>
      <PhoneNote>{t('models.hear.about')}</PhoneNote>
    </PhoneSheet>
  )
}
