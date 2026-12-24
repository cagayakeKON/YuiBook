import CssBaseline from '@mui/material/CssBaseline'
import { StyledEngineProvider, ThemeProvider } from '@mui/material/styles'
import { createBrowserRouter, Outlet } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { FavoritesPage } from '../features/favorites/index.ts'
import { ImportDialog } from '../features/import/index.ts'
import { JobsDialog } from '../features/jobs/index.ts'
import { LookupPage } from '../features/lookup/index.ts'
import { SpeechDialog, VoiceDialog } from '../features/player/index.ts'
import { PrepareDialog } from '../features/prepare/index.ts'
import { EditSentenceDialog, ReaderPage } from '../features/reader/index.ts'
import { EditFavoriteDialog, ManageTagsDialog, TagDialog } from '../features/saving/index.ts'
import { SettingsDialog } from '../features/settings/index.ts'
import { BookMenu, CoverDialog, EditBookDialog, RemoveBookDialog, ShelfPage } from '../features/shelf/index.ts'
import { AlignDialog, RecordingDialog } from '../features/sound/index.ts'
import { paths } from '../navigation.ts'
import { ids } from '../testids.ts'
import { theme } from '../theme/index.ts'
import { placeChanged, Toaster } from '../ui/index.ts'
import { Problem } from './Problem.tsx'
import { ShelfBar, Shell } from './Shell.tsx'
import { useAppearance } from './useAppearance.ts'
import { useGlobalInput } from './useGlobalInput.ts'

/** 每个画面都要用到的弹窗和菜单只放一份 */
function Root() {
  useAppearance()
  useGlobalInput()
  return (
    <>
      <Outlet />
      <BookMenu />
      <EditBookDialog />
      <RemoveBookDialog />
      <CoverDialog />
      <EditSentenceDialog />
      <EditFavoriteDialog />
      <TagDialog />
      <ManageTagsDialog />
      <ImportDialog />
      <RecordingDialog />
      <AlignDialog />
      <PrepareDialog />
      <JobsDialog />
      <SettingsDialog />
      <VoiceDialog />
      <SpeechDialog />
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
        ],
      },
      { path: paths.read(':bookId'), element: <ReaderPage /> },
    ],
  },
])
router.subscribe(placeChanged)
placeChanged()

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <StyledEngineProvider enableCssLayer={false}>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </ThemeProvider>
    </StyledEngineProvider>
  )
}
export const App = () => (
  <Providers>
    <RouterProvider router={router} />
  </Providers>
)
