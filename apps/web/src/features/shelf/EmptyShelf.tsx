import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import { removedSamples, restoreSamples, run, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { role } from '../../theme/index.ts'
import { Button, EmptyLayout, EmptyWords, emptyCard, Icon, Pressable, toast } from '../../ui/index.ts'
import { openImport } from '../import/index.ts'

const Drop = styled(Pressable)(({ theme }) => ({
  ...emptyCard(theme),
  alignItems: 'center',
  justifyContent: 'center',
  '& > span': { ...theme.typography.h4, display: 'inline-flex', alignItems: 'center', gap: 10, height: 56, padding: '0 24px 0 18px', borderRadius: 28, background: role('hero-2') },
  // 触屏上不能拖文件进来，写“导入小说”
  '& > .tap': { display: 'none' },
  '@media (hover: none)': { '& > .drop': { display: 'none' }, '& > .tap': { display: 'inline-flex' } },
}))

/** 一本书也没有时。这里没有书可以借颜色，用默认的 */
export function EmptyShelf() {
  const { t } = useTranslation(['shelf', 'common'])
  const removed = useData(removedSamples)
  const restore = () => {
    const undo = run(restoreSamples({}))
    toast(t('restored', { count: removed }), { label: t('common:action.undo'), run: undo })
  }
  return (
    <EmptyLayout data-testid={ids.shelf.empty}>
      <EmptyWords>
        <h1>{t('emptyTitle')}</h1>
        <p>{t('emptyText')}</p>
        <div>
          <Button testId={ids.shelf.emptyImport} variant="accent" size="large" onClick={() => openImport()}>
            {t('common:nav.import')}
          </Button>
          {removed > 0 && (
            <Button testId={ids.shelf.restore} variant="tonal" size="large" onClick={restore}>
              {t('emptyRestore', { count: removed })}
            </Button>
          )}
        </div>
      </EmptyWords>
      <Drop data-testid={ids.shelf.drop} onClick={() => openImport()}>
        <span className="drop">
          <Icon name="plus" />
          {t('dropHere')}
        </span>
        <span className="tap">
          <Icon name="plus" />
          {t('importOne')}
        </span>
      </Drop>
    </EmptyLayout>
  )
}
