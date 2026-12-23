import type { Language } from '@yuibook/languages'
import type { BookLook } from '@yuibook/shared'
import type { CSSProperties } from 'react'
import { colorVars, SPOT_ROLES, shapeVar } from '../theme/index.ts'

/** 一本书的样子。封面、书脊、印记、扉页都只看这个 */
export interface BookFace {
  id: string
  title: string
  section: string
  author: string
  lang: Language
  look: BookLook
  /** art 自带的画；image 用户上传的图片；title 只用书名 */
  cover: 'art' | 'image' | 'title'
  image: string
}

/** 这一小块用这本书的颜色和形状，周围不变 */
export const faceStyle = (face: Pick<BookFace, 'look'>): CSSProperties => ({ ...colorVars(face.look.seed, SPOT_ROLES), '--shape': shapeVar(face.look.shape) }) as CSSProperties

/** 这一整块都穿上这本书的颜色，里面的按钮、输入框也跟着变 */
export const wornStyle = (look: BookFace['look']): CSSProperties => ({ ...colorVars(look.seed), '--shape': shapeVar(look.shape) }) as CSSProperties

/** 图片放大到 1/zoom 倍，让 (x, y) 落在正中间。reach 大于 1 就多取一圈，放得很大的时候用 */
export function focusStyle(face: BookFace, aspect = 1.6, reach = 1): CSSProperties {
  const image = `url("${face.image}")`
  if (face.cover === 'image' || !face.look.focus) return { backgroundImage: image }
  const [x, y, size] = face.look.focus
  const zoom = Math.min(1, size * reach)
  const place = (at: number, scale: number) => (scale <= 1.001 ? 50 : Math.max(0, Math.min(100, ((at * scale - 0.5) / (scale - 1)) * 100)))
  return {
    backgroundImage: image,
    backgroundSize: `auto ${(100 / zoom).toFixed(0)}%`,
    backgroundPosition: `${place(x, aspect / zoom).toFixed(1)}% ${place(y, 1 / zoom).toFixed(1)}%`,
  }
}
/** 宽的画竖着裁时，对准画里的主角 */
export const cropAt = (face: BookFace): string => {
  const x = face.look.focus?.[0]
  return x === undefined || face.cover === 'image' ? '50% 30%' : `${Math.max(50, Math.min(100, 74 + (x - 0.666) * 103)).toFixed(0)}% 50%`
}
/** 书名里的第一个字，没有封面时放在印记里 */
export const initial = (title: string): string => title.match(/\p{Script=Han}/u)?.[0] ?? title.match(/\p{L}/u)?.[0] ?? title.slice(0, 1)
