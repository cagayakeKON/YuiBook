import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { AccountDialog, LinkPage, ServerDialog } from '../features/account/index.ts'
import { FavoritesPage, QueryStudyContent, useArrivals } from '../features/favorites/index.ts'
import { closeImport, ImportDialog } from '../features/import/index.ts'
import { JobsDialog, openJobs } from '../features/jobs/index.ts'
import { LookupPage, PastePreview, PhoneTextSlot } from '../features/lookup/index.ts'
import { SpeechDialog, VoiceDialog } from '../features/player/index.ts'
import { PrepareDialog } from '../features/prepare/index.ts'
import { EditSentenceDialog, ReaderPage } from '../features/reader/index.ts'
import { EditFavoriteDialog, LastSourceDialog, ManageTagsDialog, TagDialog } from '../features/saving/index.ts'
import { openCloudSpace, openSettings, SettingsDialog, SettingsPage } from '../features/settings/index.ts'
import { BookMenu, CoverDialog, EditBookDialog, RemoveBookDialog, ShelfPage } from '../features/shelf/index.ts'
import { AlignDialog, RecordingDialog } from '../features/sound/index.ts'
import { paths } from '../navigation.ts'
import { ids } from '../testids.ts'
import { placeChanged, Toaster } from '../ui/index.ts'
import { Alerts } from './Alerts.tsx'
import { OpenFileDialog } from './OpenFileDialog.tsx'
import { Problem, reportRenderError } from './Problem.tsx'
import { Providers } from './Providers.tsx'
import { Screens } from './Screens.tsx'
import { PhoneKeyShortcut, ShelfBar, Shell } from './Shell.tsx'
import { UpdateGate } from './UpdateGate.tsx'
import { useAppearance } from './useAppearance.ts'
import { useDesktop } from './useDesktop.ts'
import { useGlobalInput } from './useGlobalInput.ts'

/** 每个画面都要用到的弹窗和菜单只放一份 */
function Root() {
  useAppearance()
  useGlobalInput()
  useArrivals()
  useDesktop()
  return (
    <>
      <PhoneTextSlot value={QueryStudyContent}>
        <Screens />
      </PhoneTextSlot>
      <BookMenu />
      <EditBookDialog />
      <RemoveBookDialog />
      <CoverDialog />
      <EditSentenceDialog />
      <PastePreview />
      <LastSourceDialog />
      <EditFavoriteDialog />
      <TagDialog />
      <ManageTagsDialog />
      <ImportDialog
        onOpenAccount={() => {
          closeImport()
          openSettings('account')
        }}
        onOpenCloud={() => {
          closeImport()
          openCloudSpace()
        }}
        onOpenJobs={() => {
          closeImport()
          openJobs()
        }}
      />
      <RecordingDialog />
      <OpenFileDialog />
      <AlignDialog />
      <PrepareDialog />
      <JobsDialog />
      <SettingsDialog onOpenJobs={openJobs} />
      <PhoneKeyShortcut />
      <AccountDialog />
      <ServerDialog />
      <VoiceDialog />
      <SpeechDialog />
      <Alerts />
      <UpdateGate />
      <Toaster testId={ids.app.toast} />
    </>
  )
}
const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <Problem />,
    children: [
      {
        element: <Shell />,
        children: [
          { path: paths.shelf, element: <ShelfPage bar={<ShelfBar />} /> },
          { path: paths.favorites, element: <FavoritesPage /> },
          { path: paths.lookup, element: <LookupPage /> },
          { path: paths.settings, element: <SettingsPage onOpenJobs={openJobs} /> },
          { path: paths.link, element: <LinkPage /> },
        ],
      },
      { path: paths.read(':bookId'), element: <ReaderPage /> },
    ],
  },
])
router.subscribe(placeChanged)
/** 画面还没有出来时换到别的地址，安装更新以后用 */
export const startAt = (path: string): Promise<void> => router.navigate(path, { replace: true })
placeChanged()

export const App = () => (
  <Providers>
    <RouterProvider router={router} onError={reportRenderError} />
  </Providers>
)
