/** 封面和页面一起载入，离线首次打开某本书也能看见。 */
export function sampleCover(bookId: string): string {
  const covers = import.meta.glob<string>('./samples/*/cover.webp', { eager: true, query: '?inline', import: 'default' })
  return covers[`./samples/${bookId}/cover.webp`] ?? ''
}
