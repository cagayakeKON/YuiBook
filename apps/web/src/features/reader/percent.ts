import { type Book, percentOf } from '../../data/index.ts'

/** 书眉上的百分比，和书架上写的是同一个数：按读到第几句算，不看滚了多远 */
export const percentShown = (book: Book, at: number, { onPlate, ended }: { onPlate: boolean; ended: boolean }): number => (onPlate ? 0 : ended ? 100 : percentOf(book, at))
