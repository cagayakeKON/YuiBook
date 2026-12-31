import { styled } from '@mui/material/styles'
import { useTranslation } from 'react-i18next'
import type { PdfOptions, Preview } from '../../engine/text/index.ts'
import { ids } from '../../testids.ts'
import { role, typeSize } from '../../theme/index.ts'
import { Bar, ChoiceRow, Fold, Notice, Segmented, Switch } from '../../ui/index.ts'
import { arrangePdf } from './store.ts'

type Report = NonNullable<Preview['pdf']>

const Reading = styled('div')({ marginTop: 10, '& > small': { display: 'block', marginTop: 6, fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), fontVariantNumeric: 'tabular-nums' } })
/** 一页一页读的进度。页数不念出来，要听的人看进度条自己的数字 */
export function PageProgress({ done, total }: { done: number; total: number }) {
  const { t } = useTranslation('import')
  return (
    <Reading role="progressbar" aria-label={t('reading')} aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} data-testid={ids.import.progress}>
      <Bar percent={(done / total) * 100} />
      <small aria-hidden="true">{t('pdf.progress', { done, total })}</small>
    </Reading>
  )
}

const Lines = styled('span')({ '& > span': { display: 'block' }, '& > span + span': { marginTop: 4 } })
const Note = styled('p')({ margin: '4px 0 0', fontSize: typeSize.caption, lineHeight: '20px', color: role('on-surface-variant'), textWrap: 'pretty' })
/** 有几页空白、几页整页的插图很平常，不用提醒，空白的说一句就行。缺得多、像乱码、打不开的，要请用户看一眼 */
export function PdfWarnings({ report }: { report: Report }) {
  const { t } = useTranslation('import')
  const { blank, failed, garbled, mixed, pictured, sparse } = report
  const many = (pages: number[]) => pages.length >= Math.max(3, report.pages * 0.1)
  const lines = [
    ['failed', failed],
    ['garbled', garbled],
    ['blank', many(blank) ? blank : []],
    ['pictured', many(pictured) ? pictured : []],
    ['mixed', mixed],
  ] as const
  return (
    <>
      <Note data-testid={ids.import.pdfNote}>
        <Lines>
          <span>{t('pdf.contents')}</span>
          {!many(blank) && blank.length > 0 && <span>{t('pdf.blank', { pages: blank })}</span>}
        </Lines>
      </Note>
      {(sparse || lines.some(([, pages]) => pages.length)) && (
        <Notice testId={ids.import.pdfNotice} title={t('pdf.check')}>
          <Lines>
            {sparse && <span>{t('pdf.sparse')}</span>}
            {lines.map(([code, pages]) => pages.length > 0 && <span key={code}>{t(`pdf.${code}`, { pages })}</span>)}
          </Lines>
        </Notice>
      )}
    </>
  )
}

const Row = styled(ChoiceRow)({ '& + &': { marginTop: 4 } })
/** 自动认得大多数书。读出来的顺序不对时才要打开 */
export function PdfOptionsFold({ value }: { value: PdfOptions }) {
  const { t } = useTranslation('import')
  const turn = (testId: string, key: 'margins' | 'reflow') => (
    <Row>
      <span>{t(`pdf.${key}`)}</span>
      <Switch testId={testId} label={t(`pdf.${key}`)} checked={value[key]} onChange={(on) => void arrangePdf({ [key]: on })} />
    </Row>
  )
  return (
    <Fold testId={ids.import.pdfOptions} title={t('pdf.options')} open={false}>
      <Row>
        <span>{t('pdf.direction')}</span>
        <Segmented testId={ids.import.pdfDirection} label={t('pdf.direction')} value={value.direction} onChange={(direction) => void arrangePdf({ direction })} options={(['auto', 'horizontal', 'vertical'] as const).map((v) => ({ value: v, label: t(`pdf.${v}`) }))} />
      </Row>
      {turn(ids.import.pdfMargins, 'margins')}
      {turn(ids.import.pdfReflow, 'reflow')}
    </Fold>
  )
}
