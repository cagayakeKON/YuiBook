import { styled } from '@mui/material/styles'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { removedSamples, restoreSamples, run, setSettings, useData } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { corner, radius, role, typeSize } from '../../theme/index.ts'
import { Button, Icon, Pressable, toast } from '../../ui/index.ts'
import { openImport, pasteText } from '../import/index.ts'
import { SpineRow } from './Spines.tsx'
import { Actions, RightPage, Spread, Top, usePaperAction } from './spread.ts'

/** 和平时一样摊开着一本，只是还没有内容。下面没有别的书，所以高一点，但是一屏要放得下（100px 是画面上下的空） */
const Shelf = styled(Top)({ '--book-height': 'clamp(400px,65dvh/var(--zoom,1) - var(--bar-space,0px),550px)', '@media (max-height:560px) and (min-width:600px)': { '--book-height': 'calc(100vh - 48px)' } })
/** 封面的位置：点一下选文件，电脑上也能把文件拖进来 */
const Drop = styled(Pressable)(({ theme }) => ({
  position: 'relative',
  display: 'grid',
  placeContent: 'center',
  justifyItems: 'center',
  gap: 16,
  height: 'clamp(132px,26dvh,260px)',
  padding: 32,
  borderRadius: `${radius.outer}px ${radius.outer}px 0 0`,
  textAlign: 'center',
  backgroundColor: role('hero'),
  color: role('on-hero'),
  '&::before': { content: '""', position: 'absolute', inset: 16, borderRadius: radius.inner, border: '2px dashed currentColor', opacity: 0.32, transition: 'opacity .2s' },
  '@media (hover: hover)': { '&:hover::before': { opacity: 0.7 } },
  '& > svg': { width: 72, height: 72, padding: 20, borderRadius: corner.round, background: role('hero-2') },
  '& > span': { ...theme.typography.h4, textWrap: 'balance' },
  '@media (max-height:700px)': { padding: 16, gap: 6, '& > svg': { width: 48, height: 48, padding: 12 }, '& > span': { fontSize: typeSize.bodyLarge } },
  // 触屏上不能拖文件进来，写“导入小说”
  '& > .tap': { display: 'none' },
  '@media (hover: none)': { '& > .drop': { display: 'none' }, '& > .tap': { display: 'inline' } },
  [theme.containerQueries('page').up(620)]: {
    height: '100%',
    borderRadius: `${radius.outer}px 0 0 ${radius.outer}px`,
    '&::before': { inset: 24 },
    '&::after': { content: '""', position: 'absolute', inset: '0 0 0 auto', width: 28, background: 'linear-gradient(90deg,transparent,#0000003d)' },
  },
}))
const Words = styled('div')(({ theme }) => ({
  '& > h1': theme.typography.h1,
  '@media (max-height:700px)': { '& > h1': { fontSize: typeSize.title, lineHeight: '28px' }, '&& > p': { fontSize: typeSize.caption, lineHeight: '21px', margin: '6px 0 12px' } },
  '& > p': { fontSize: typeSize.bodyLarge, lineHeight: '30px', color: role('on-surface-variant'), margin: '10px 0 24px', maxWidth: '26em', textWrap: 'pretty' },
  [theme.containerQueries('page').up(620)]: { marginBlock: 'auto 0' },
  [theme.containerQueries('page').up(940)]: { paddingTop: 12, '& > h1': { fontSize: typeSize.headingLarge, lineHeight: '44px' } },
}))
/** 书脊的位置，淡淡的几条 */
const Place = styled('i')(({ theme }) => ({
  flex: '1 1 0',
  height: 'calc(100% - var(--short)*7px)',
  borderRadius: radius.small,
  background: role('surface-container'),
  [theme.containerQueries('page').up(940)]: { flex: 'none', width: 'clamp(56px,5.6cqi,104px)', height: 'calc(100% - var(--short)*12px)', borderRadius: corner.chip },
}))
const SHORT = [1, 3, 0, 2, 1]

/** 一本书也没有时。这里没有书可以借颜色，用默认的 */
export function EmptyShelf() {
  const { t } = useTranslation(['shelf', 'common'])
  const action = usePaperAction()
  const removed = useData(removedSamples)
  const restore = () => {
    setSettings({ hideSampleBooks: false })
    const undo = run(restoreSamples({}))
    toast(t('restored', { count: removed }), { label: t('common:action.undo'), run: undo })
  }
  return (
    <Shelf data-testid={ids.shelf.empty}>
      <Spread>
        <Drop data-testid={ids.shelf.drop} onClick={() => openImport()}>
          <Icon name="plus" />
          <span className="drop">{t('dropHere')}</span>
          <span className="tap">{t('importOne')}</span>
        </Drop>
        <RightPage>
          <Words>
            <h1>{t('emptyTitle')}</h1>
            <p>{t('emptyText')}</p>
          </Words>
          <Actions>
            <Button
              testId={ids.shelf.emptyImport}
              variant={action}
              size="large"
              onClick={() => {
                openImport()
                pasteText()
              }}
            >
              {t('pasteHere')}
            </Button>
            {removed > 0 && (
              <Button testId={ids.shelf.restore} variant="tonal" size="large" onClick={restore}>
                {t('emptyRestore', { count: removed })}
              </Button>
            )}
          </Actions>
        </RightPage>
      </Spread>
      <SpineRow aria-hidden="true">
        {SHORT.map((short, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 固定的几条
          <Place key={n} style={{ '--short': short } as CSSProperties} />
        ))}
      </SpineRow>
    </Shelf>
  )
}
