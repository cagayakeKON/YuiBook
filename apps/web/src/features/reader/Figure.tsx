import { styled } from '@mui/material/styles'
import { type CSSProperties, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChapterBlock } from '../../data/index.ts'
import { ids } from '../../testids.ts'
import { radius, role } from '../../theme/index.ts'
import { Icon, PictureDialog, Pressable } from '../../ui/index.ts'
import { ratioOf, useBookImage } from './images.ts'

type ImageOf = Extract<ChapterBlock, { type: 'image' }>
/** 翻页时整页的图自己占一页，往下滚时占满宽度。小图按原来的大小放在中间 */
const Root = styled('figure')({
  margin: 0,
  display: 'grid',
  placeItems: 'center',
  breakInside: 'avoid',
  // 高度是定好的，不看里面。不然图还没读进来时，占位框会被拆到两页，读进来以后又整张挪走，页数就变了
  contain: 'size',
  '--art-height': 'var(--height)',
  '[data-style=heading] + &': { '--art-height': 'max(5em,calc(var(--height) - 1em * var(--line) * 2.5))', breakBefore: 'avoid' },
  '&[data-size=page]': { height: 'var(--art-height)' },
  // 标题下面的整页图，后面还排得下一行字。图矮一点、贴着上边，注音不会碰到图
  '--room': 'var(--art-height)',
  'div:not([data-scroll]) > [data-style=heading] + &[data-size=page]': { '--room': 'calc(var(--art-height) - .8em)', alignItems: 'start' },
  // 占整数行，后面的字才和旁边那一页的行对得齐
  '--fits': 'min(var(--natural-height), calc((var(--width) / var(--columns) - var(--pad) * 2) * var(--ratio)))',
  '&[data-size=small]': { height: 'min(var(--art-height), round(up, calc(var(--fits) + .5em), calc(var(--line) * 1em)))' },
  // 高度里的 em 是正文的字号。按钮自己的字号小，不跟着正文的话，图会比留出的位置高，压住下面的第一行字
  '& > button': { display: 'block', fontSize: 'inherit', maxWidth: '100%', maxHeight: '100%', borderRadius: radius.small, cursor: 'zoom-in' },
  '& img': { display: 'block', width: 'auto', height: 'auto', maxWidth: '100%', maxHeight: 'var(--room)', objectFit: 'contain', borderRadius: 'inherit' },
  '[data-scroll] > [data-style=heading] + &': { '&&[data-size=page]': { marginTop: '.35em' } },
  // 图的大小也定好，图读进来时就不用再排一次。iPad 的内核里，分栏的正文有一处要重排，整章都要重排
  '--wide': 'min(var(--natural), calc(var(--width) / var(--columns) - var(--pad) * 2), calc(var(--room) / var(--ratio)))',
  ':not([data-scroll]) > &[data-known] img': { width: 'var(--wide)', height: 'calc(var(--wide) * var(--ratio))' },
  // 往下滚时也一样，按读进来以后的大小先占好。不然图还没来时高度是 0，翻回只有图的一章会停错地方
  '[data-scroll] > &[data-known] img': { width: 'min(var(--natural), calc(var(--art-height) / var(--ratio)))' },
  '[data-scroll] > &': { '--art-height': '88svh', contain: 'none', '&[data-size=page]': { height: 'auto', margin: '1.2em calc(12px - var(--pad))' }, '&[data-size=small]': { height: 'auto', padding: '.5em 0' } },
})
/** 图还没有存好，或者原书里就缺了这张 */
const Blank = styled('span')({ display: 'grid', placeItems: 'center', width: 'min(100%,var(--natural))', aspectRatio: 'var(--shape)', maxHeight: 'var(--room)', borderRadius: radius.small, background: role('surface-container'), color: role('on-surface-variant') })

export function Figure({ bookId, block, image, measuring = false }: { bookId: string; block: string; image: ImageOf; measuring?: boolean }) {
  const { t } = useTranslation(['reader', 'common'])
  const url = useBookImage(bookId, measuring ? '' : image.file)
  const [large, setLarge] = useState(false)
  const alt = image.alt || t('picture')
  const { width, height } = image
  const vars = { '--natural': `${width || 320}px`, '--natural-height': `${height || 240}px`, '--shape': `${width || 4}/${height || 3}`, '--ratio': (height || 3) / (width || 4) } as CSSProperties
  if (measuring) {
    return <Root data-size={image.size} data-known={width && height ? '' : undefined} aria-hidden="true" style={vars} />
  }
  return (
    <Root data-size={image.size} data-known={width && height ? '' : undefined} data-testid={ids.reader.picture} data-id={image.file} data-block={block} style={vars}>
      {url ? (
        <Pressable data-testid={ids.reader.pictureOpen} data-id={image.file} aria-label={t('openPicture')} onClick={() => setLarge(true)}>
          <img src={url} alt={alt} width={width || undefined} height={height || undefined} />
        </Pressable>
      ) : (
        <Blank role="img" aria-label={alt}>
          <Icon name="image" size={32} />
        </Blank>
      )}
      {url && <PictureDialog testId={ids.reader.pictureDialog} closeId={ids.reader.pictureClose} closeLabel={t('common:action.close')} open={large} src={url} alt={alt} onClose={() => setLarge(false)} />}
    </Root>
  )
}

const InlineButton = styled('button')({ display: 'inline', margin: 0, padding: 0, border: 0, background: 'none', font: 'inherit', cursor: 'zoom-in', verticalAlign: 'baseline' })
const Letter = styled('img')({ display: 'inline-block', height: '1em', width: 'auto', verticalAlign: '-.12em' })
/** 夹在字里的小图，多半是字库里没有的字 */
export function InlineImage({ bookId, file }: { bookId: string; file: string }) {
  const url = useBookImage(bookId, file)
  const ratio = url && ratioOf(url)
  const { t } = useTranslation(['reader', 'common'])
  const [large, setLarge] = useState(false)
  return url ? (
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
        <Letter src={url} alt="" style={ratio ? { width: `${ratio}em` } : undefined} />
      </InlineButton>
      {large && <PictureDialog testId={ids.reader.pictureDialog} closeId={ids.reader.pictureClose} closeLabel={t('common:action.close')} open={large} src={url} alt={t('openPicture')} onClose={() => setLarge(false)} />}
    </>
  ) : (
    '〓'
  )
}
