import { reader } from './store.ts'

export { EditSentenceDialog } from './EditSentenceDialog.tsx'
export { ReaderPage, restoreReaderAfterUpdate } from './ReaderPage.tsx'
export { flushReaderForUpdate } from './useReading.ts'
export { useSentenceActions } from './useSentenceActions.ts'
/** 在书的旁边打开查询 */
export const openLookupSheet = () => reader.lookUp(true)
