/** 打包时写进去的，见 vite.config.ts */
declare const __CHANNEL__: 'release' | 'test' | 'dev'
declare const __VERSION__: string
/** Windows 更新清单的地址。没有配置就不检查更新 */
declare const __FEED__: string
/** 正式版只认这个发布者的签名，测试版只认这次演练用的证书指纹 */
declare const __PUBLISHER__: string
declare const __THUMBPRINT__: string
