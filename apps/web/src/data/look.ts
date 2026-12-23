import { type BookLook, hash, type ShapeName } from '@yuibook/shared'

type Seed = BookLook['seed']
/** 没有画的书，从这几组颜色和形状里挑。形状不和自带的书重复 */
const SEEDS: Seed[] = [
  ['#5a55a8', 36, 73],
  ['#0a6473', 74, 80],
  ['#1f5cb0', 94, 86],
  ['#8a5700', 78, 80],
  ['#00704a', 98, 87],
  ['#7d4a9c', 18, 76],
]
const SHAPES: ShapeName[] = ['flower', 'penta', 'squircle', 'pebble']
export const STOCK_LOOKS = {
  /** 同一个编号每次挑到的都一样 */
  pick(key: string): { seed: Seed; shape: ShapeName } {
    const n = hash(key)
    return { seed: SEEDS[n % SEEDS.length] as Seed, shape: SHAPES[n % SHAPES.length] as ShapeName }
  },
}
