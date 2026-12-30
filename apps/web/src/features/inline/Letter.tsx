import { styled } from '@mui/material/styles'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ids } from '../../testids.ts'
import { PictureDialog } from '../../ui/index.ts'

const InlineButton = styled('button')({ display: 'inline', margin: 0, padding: 0, border: 0, background: 'none', font: 'inherit', cursor: 'zoom-in', verticalAlign: 'baseline' })
const Letter = styled('img')({ display: 'inline-block', height: '1em', width: 'auto', verticalAlign: '-.12em' })
/** 夹在字里的小图，多半是字库里没有的字 */
export function InlineLetter({ url, file, ratio, passive }: { url: string | null; file: string; ratio?: number | undefined; passive?: boolean }) {
  const { t } = useTranslation(['reader', 'common'])
  const [large, setLarge] = useState(false)
  if (!url) return '▧'
  const image = <Letter data-testid={ids.reader.inlineGlyph} src={url} alt="" style={ratio ? { width: `${ratio}em` } : undefined} />
  if (passive) return image
  return (
    <>
      <InlineButton
        type="button"
        data-testid={ids.reader.inlinePicture}
        data-id={file}
        aria-label={t('openPicture')}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          setLarge(true)
        }}
      >
        {image}
      </InlineButton>
      {large && <PictureDialog testId={ids.reader.pictureDialog} closeId={ids.reader.pictureClose} closeLabel={t('common:action.close')} open={large} src={url} alt={t('openPicture')} onClose={() => setLarge(false)} />}
    </>
  )
}
