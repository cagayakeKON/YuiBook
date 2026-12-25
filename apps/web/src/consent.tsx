import './strict.ts'
import '@fontsource-variable/google-sans-flex'
import '@fontsource-variable/noto-sans-sc'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Providers } from './app/Providers.tsx'
import { useSettings } from './data/settings.ts'
import { thisIs } from './data/sync/server.ts'
import { ConsentPage } from './features/account/ConsentPage.tsx'
import { startI18n } from './i18n/index.ts'
import { deviceKind } from './platform/index.ts'
import { seedForThemeColor, wearColors } from './theme/index.ts'

/** 授权的那一页，见 account.html */
const { uiLanguage, theme, themeColor } = useSettings.getState()
if (theme !== 'system') document.documentElement.dataset.theme = theme
const manualSeed = seedForThemeColor(themeColor)
if (manualSeed) wearColors(document.documentElement, manualSeed)
thisIs(deviceKind())
await startI18n(uiLanguage)
createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Providers>
      <ConsentPage search={location.search} />
    </Providers>
  </StrictMode>,
)
