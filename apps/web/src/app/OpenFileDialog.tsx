import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { faceOf, findBooks, getData, recentBooks, useData, useDataShallow, useSettings } from '../data/index.ts'
import { clock } from '../engine/time.ts'
import { handleFailure } from '../errors.ts'
import { openImport, useImport } from '../features/import/index.ts'
import { openRecordingFile, useRecordingForm } from '../features/sound/index.ts'
import { bindFileOpen, type IncomingFile, isDesktop } from '../platform/index.ts'
import { ids } from '../testids.ts'
import { BookText, Dialog, IndexList, IndexRow, Seal, SearchField } from '../ui/index.ts'

const finish = ({ file }: { file: IncomingFile }) => 'close' in file && file.close?.()
/**
 * 从系统打开文件和应用内选文件共用预览、校验及最终确认。
 * 安卓一次只给一个，后来的换掉前面的；桌面版可以一次选好几个，前一个确认或取消以后才问下一个。
 */
export function OpenFileDialog() {
  const [requests, setRequests] = useState<{ id: number; file: IncomingFile }[]>([])
  const asking = useImport((s) => s.open)
  const recording = useRecordingForm((s) => s.open)
  const close = useCallback(
    () =>
      setRequests(([done, ...rest]) => {
        if (done) finish(done)
        return rest
      }),
    [],
  )
  useEffect(() => {
    let id = 0
    const off = bindFileOpen((file) => setRequests((all) => (isDesktop() ? [...all, { id: ++id, file }] : [{ id: ++id, file }])))
    return () => {
      off()
      setRequests((all) => {
        for (const one of all) finish(one)
        return []
      })
    }
  }, [])
  const [request] = requests
  return request && !(isDesktop() && (asking || recording)) ? <OpenRequest key={request.id} file={request.file} close={close} /> : null
}

function OpenRequest({ file, close }: { file: IncomingFile; close(): void }) {
  const { t } = useTranslation('import')
  const [bookId, select] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [slow, setSlow] = useState(false)
  const starting = useImport((s) => s.step === 'starting')
  const saving = useRecordingForm((s) => s.step === 'saving')
  const choosing = 'kind' in file && file.kind !== 'book' && !bookId
  const waiting = starting || saving

  useEffect(() => {
    if ('error' in file || choosing || waiting) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(() => setSlow(true), 200)
    void file
      .read(signal)
      .then((selected) => {
        if (signal.aborted) return
        if (bookId) {
          if (!getData().library.book(bookId)) return select(null)
          openRecordingFile(bookId, selected)
        } else openImport(selected)
        close()
      })
      .catch((error) => {
        if (signal.aborted) return
        handleFailure(error, { area: 'import', code: 'storage.read', level: 'error', visible: true })
        setFailed(true)
      })
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [file, choosing, waiting, bookId, close])

  const error = 'error' in file ? file.error : failed ? 'unreadable' : null
  if (!error && !choosing && !slow && !bookId) return null
  const title = choosing ? t(file.kind === 'audio' ? 'chooseAudioBook' : 'chooseLyricsBook') : t('openFile')
  return (
    <Dialog open testId={ids.app.openFile} closeId={ids.app.openFileClose} title={title} onClose={close} description={'name' in file && <bdi style={{ overflowWrap: 'anywhere' }}>{file.name}</bdi>}>
      {choosing ? (
        <BookList select={select} />
      ) : (
        <p data-testid={ids.app.openFileStatus} role={error ? 'alert' : 'status'} style={{ marginTop: 16 }}>
          {error ? t(error === 'tooBig' ? 'problem.tooBig' : 'unreadable') : t('reading')}
        </p>
      )}
    </Dialog>
  )
}

function BookList({ select }: { select(id: string): void }) {
  const { t } = useTranslation(['import', 'shelf', 'common'])
  const [query, setQuery] = useState('')
  const hideSamples = useSettings((s) => s.hideSampleBooks)
  const all = useData((s) => s.library.books)
  const recent = useDataShallow(recentBooks)
  const books = [...new Set([...recent, ...all.toReversed()])].filter((book) => !hideSamples || !book.record.sample)
  const shown = findBooks(books, query)
  return (
    <div style={{ marginTop: 16 }}>
      {books.length > 0 && <SearchField testId={ids.app.bookSearch} size="small" label={t('shelf:search')} placeholder={t('bookSearch')} clearLabel={t('common:action.clear')} value={query} onChange={setQuery} />}
      <IndexList data-testid={ids.app.bookList}>
        {shown.map((book) => (
          <li key={book.id}>
            <IndexRow look="found" data-testid={ids.app.bookItem} data-id={book.id} onClick={() => select(book.id)}>
              <Seal face={faceOf(book)} size={32} />
              <BookText as="b" lang={book.lang}>
                {book.title}
              </BookText>
              <span>{[book.author, book.recording && t('hasAudio', { duration: clock(book.recording.duration) })].filter(Boolean).join(' · ')}</span>
            </IndexRow>
          </li>
        ))}
      </IndexList>
      {!shown.length && (
        <p data-testid={ids.app.openFileStatus} role="status" style={{ marginTop: 16 }}>
          {books.length ? t('shelf:notFound', { query }) : t('noBook')}
        </p>
      )}
    </div>
  )
}
