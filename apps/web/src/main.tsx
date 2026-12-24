import './strict.ts'
import '@fontsource-variable/google-sans-flex'
import '@fontsource-variable/literata'
import '@fontsource-variable/noto-sans-jp'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource/shippori-mincho/500.css'
import '@fontsource/shippori-mincho/600.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App, Providers } from './app/App.tsx'
import { Problem } from './app/Problem.tsx'
import { useSettings } from './data/index.ts'
import { startData } from './data/start.ts'
import { cleanRecordings, openEar, registerAlign } from './engine/align/index.ts'
import { startExplainWork } from './engine/explain/index.ts'
import { queue } from './engine/queue/index.ts'
import { watchServices } from './engine/queue/recover.ts'
import { startSpeechWork } from './engine/speech/index.ts'
import { openDesk, registerImport, resumeImports } from './engine/text/index.ts'
import { startI18n } from './i18n/index.ts'

const root = createRoot(document.getElementById('root') as HTMLElement)
await startI18n(useSettings.getState().uiLanguage)
startData().then(
  () => {
    root.render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
    registerImport(openDesk)
    registerAlign(openEar)
    startSpeechWork()
    startExplainWork()
    watchServices()
    void queue.start().then(resumeImports)
    void cleanRecordings().catch(() => undefined)
  },
  () =>
    root.render(
      <Providers>
        <Problem start />
      </Providers>,
    ),
)
