/** 打包时写进去的，见 vite.config.ts */
declare const __CHANNEL__: 'release' | 'test' | 'dev'
declare const __VERSION__: string
/** Windows 更新清单的地址。没有配置就不检查更新 */
declare const __FEED__: string
/** 更新只认这张自签证书：正式版是 release.crt，测试版是这次演练用的 */
declare const __THUMBPRINT__: string
/** 换成系统信任的证书以后，改认这个发布者。现在是空的 */
declare const __PUBLISHER__: string
