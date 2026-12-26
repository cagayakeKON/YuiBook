import type { CapacitorConfig } from '@capacitor/cli'

const debug = process.env.YUIBOOK_APK_DEBUG === '1'

const config: CapacitorConfig = {
  appId: 'app.yuibook.reader',
  appName: 'YuiBook',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https',
    hostname: 'localhost',
  },
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: debug,
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
    },
  },
}

export default config
