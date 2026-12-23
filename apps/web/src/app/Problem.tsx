import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { ids } from '../testids.ts'
import { role } from '../theme/index.ts'
import { Button } from '../ui/index.ts'

const Root = styled('main')(({ theme }) => ({
  height: '100%',
  display: 'grid',
  placeContent: 'center',
  justifyItems: 'start',
  gap: 12,
  padding: 24,
  maxWidth: 560,
  margin: 'auto',
  '& > h1': theme.typography.h1,
  '& > p': { ...theme.typography.body1, color: role('on-surface-variant'), marginBottom: 12 },
}))
/** 画面出错，或者打不开本机数据 */
export function Problem({ start = false }: { start?: boolean }) {
  const { t } = useTranslation()
  return (
    <Root role="alert" data-testid={ids.app.error}>
      <h1>{start ? t('error.start') : t('error.title')}</h1>
      <p>{start ? t('error.startText') : t('error.text')}</p>
      <Button testId={ids.app.reload} variant="tonal" size="large" onClick={() => location.assign('/')}>
        {t('error.reload')}
      </Button>
    </Root>
  )
}
