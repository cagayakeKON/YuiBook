import { reader } from './store.ts'

export { EditSentenceDialog } from './EditSentenceDialog.tsx'
export { ReaderPage } from './ReaderPage.tsx'
export { useSentenceActions } from './useSentenceActions.ts'
/** 在书的旁边打开查询 */
export const openLookupSheet = () => reader.lookUp(true)
