# YuiBook PWA 安装与离线阅读

2026-12-25 实现并完成本机自动化验收（真机清单待后续在物理设备上执行）。让读者在桌面、安卓、iPhone 和 iPad 上找到正确的安装方式，联网准备一次后能离线打开已经保存在本机的书。Safari 用户在切换入口前就能知道书架在哪里、哪些内容已同步、接下来该怎么做。

## 已确定的范围

- **Safari 安装引导与账号同步（2026-12-25）。** 沿用现有账号同步与合并/分开选择。首次导入前提供一次可关闭引导，已有资料的用户可继续使用 Safari，也可自愿同步后从主屏幕打开。保留访客阅读和导入能力，本次不做[免登录整库迁移](导出和恢复.md)。
- **离线阅读和更新。** 沿用[技术选型](技术选型.md)的规则。离线能冷启动应用、阅读本机已下载内容、查看已保存解释、记笔记和收藏，恢复网络后按现有流程同步，访客修改留在本机。日语词典、WASM 和 Worker 按需下载并匹配版本。网页新版本静默准备，旧窗口全部关闭后的下次打开再换，阅读中不强制刷新。
- **范围边界。** 仅覆盖 Web PWA 和必要部署路由配置，不改动现有同步协议和安卓原生 APK 行为。

## 实现结构（2026-12-25）

| 模块 | 位置 | 职责 |
| --- | --- | --- |
| Vite 8 PWA 构建插件 | `apps/web/pwa.ts`、`apps/web/vite.config.ts` | 兼容 Vite 8 / Rolldown。产出 `manifest.webmanifest`（稳定 `id: "/"`、`start_url: "/"`、`scope: "/"`、`display: "standalone"`，分离的 192/512 `any` 与 `maskable` 图标）和单文件 `/sw.js`。普通开发模式默认关闭持久 Service Worker（`YUIBOOK_DEV_SW=1` 可显式开启）。遵守现有 CSP 与多页构建，排除 `account.html` 及其独有产物 |
| 品牌图标与入口 | `apps/web/public/icons/*`、`apps/web/index.html` | 基于现有 `public/icon.svg` 生成 192/512 标准图标、192/512 可遮罩图标和 180px `apple-touch-icon.png`，只挂载到 `index.html`，不挂载到 `account.html` |
| Service Worker 核心 | `apps/web/src/platform/web/swCore.ts` | 应用自有静态白名单（`yuibook-static-core-*`、`yuibook-static-runtime-*`、`yuibook-static-dict-*`）。核心 HTML/JS/CSS/词表/图标不受 2 MiB 限制全部预缓存；字体、Worker、WASM、示例音频与版本匹配的日语词典按需缓存；仅对 `/`、`/favorites`、`/lookup`、`/settings`、`/read/:bookId` 做离线导航回退；绕过 `/account.html`、`/api`、`/mcp`、`/.well-known`、`/link`、私有/凭证请求、缺失资源和未知路径；不调用 `skipWaiting()`；空间不足时撤回不完整新缓存并保留旧版本；激活时只清理 YuiBook 已淘汰的静态缓存 |
| 浏览器能力与事件封装 | `apps/web/src/platform/web/pwa.ts` | 复用 `platform/web/device.ts` 的 iPad 桌面 UA 识别。尽早捕获 `beforeinstallprompt` 和 `appinstalled`，每个安装事件仅消费一次；处理取消、再次可用、浏览器菜单安装和独立窗口模式；覆盖 Chrome、Edge、Android Chrome、iPhone/iPad Safari、Mac Safari、仅快捷方式浏览器和内置浏览器回退；Safari 普通标签页绝不推断另一入口是否已安装；离线状态通过 `MessageChannel` 核对控制器和核心缓存完整度后才标为可离线打开 |
| 安装与 Safari 引导界面 | `apps/web/src/features/pwa/*`、`apps/web/src/app/Rail.tsx`、`apps/web/src/features/settings/*`、`apps/web/src/features/import/*`、`apps/web/src/features/shelf/ShelfPage.tsx` | 桌面与宽屏平板侧栏底部低强调入口（收窄态为带无障碍名称和提示的图标）、设置「界面」帮助、窄屏设置首页外观和语言下方单行入口；保留手机四项底栏、设置比例、诊断日志和播放器布局。导入弹窗内提供一次性可关闭 Safari 引导（覆盖选文件、拖入、粘贴和确认态），保留文件、草稿和焦点。独立应用全新示例书架显示可收起的同账号登录提示 |
| 离线导入缺失资源保护 | `apps/web/src/features/import/store.ts`、`apps/web/src/engine/text/importing.ts` | 断网缺少 Worker 或日语词典时保留已选文件与粘贴草稿并提供重试，不误报为 EPUB 损坏 |
| 部署路由 | `deploy/Caddyfile` | 为 `@page` 补上 `/settings`，保留 `/link` 在线处理，明确 `/manifest.webmanifest` 的 MIME 类型，非 `/assets/*` 维持 `Cache-Control: no-cache` |

## Safari 用户保住书架的规则

1. **导入前提醒一次。** 引导放在 `ImportDialog.tsx` 内部，展开和收起步骤（含 Esc 退出）保留已选文件、粘贴草稿与焦点；说明切换入口后需重新选择文件。关闭状态只留在当前浏览环境，设置里仍可随时查看。
2. **已有资料的归属由用户决定。** 复用 `AccountDialog` 的合并/分开选择：明确说明选择「合并到账号」会将访客资料转入账号且不再保留单独的访客副本；选择「分开保留」则保留原访客空间，但这些访客资料不会同步。不强制登录，不自动合并、上传或删除。
3. **分别核对记录与文件同步。** 通过 `assessSyncReadiness` 结合 `AccountSettings`、`CloudSettings` 和上传任务队列，将进度/收藏/笔记记录与书籍/录音文件上传分开展示。绝不凭登录状态宣称已完成，覆盖未完成、上传中、已暂停、容量已满、失败、离线和未知状态，并提供现有的「现在同步」「查看同步状态」「查看云端空间」「查看上传任务」和重试入口。
4. **独立应用首次启动。** 联网准备离线资源；仅当当前是独立应用、未登录且书架仅有未改动的示例书时，显示可收起的说明（「以前在 Safari 读过？登录同一账号可取回已同步的内容」），绝不宣称检测到 Safari 的本地资料。提醒离线前先下载目标章节或整本，并在新入口重新配置本地 AI 密钥。

## 本机自动化验收记录（2026-12-25）

在独立工作区、独立端口（`5281`/`5283`/`5393`）和独立临时目录下完成以下验证（以下均属于自动化与本地浏览器验证，**不能替代真实 iPhone/iPad Safari 或主屏幕独立存储验证**）：

- **静态检查与构建**：`pnpm check`（8 项全通过）、`node --test scripts/check.test.mjs`（9/9 通过）。`pnpm build` 核对 `apps/web/dist/sw.js` 清单：核心预缓存 19 项（6.41 MiB，含 `/index.html`、`/manifest.webmanifest`、图标、主包/动态模块/CSS、`/words/ja.bin`、`/words/en.bin`），按需缓存 710 项（字体、Worker、WASM、示例音频），日语词典 `/dict/ipadic-7.4.2.zip` 单独版本管理，`/account.html` 及其独有脚本零泄漏。
- **单元测试**：PWA 及直接相关单测 10 份文件（`swCore`、`pwaBuild`、`pwa`、`syncReadiness`、`import/store`、`i18n/contracts`、`importing`、`device`、`packages/locales`、`data/space`）82/82 通过。全量 `pnpm test --coverage` 跑完 133 份文件（1,769 通过），其中暴露并修复了 `data/space.test.ts` 对 PWA 浏览器本地标识的白名单说明；其余 2 项失败属于基线分支上未改动文件的既有问题（`theme/boundaries.test.ts` 指向未改动的 `lookup/Standalone*` 与 `settings/phone/*`，`features/pwa/*` 零违规；`engine/explain/sentences.test.ts` 的并发队列时序用例）。
- **浏览器组件测试**：`pnpm test:browser` 在 Chromium 与 WebKit 上 44/44 通过（含 `pwa.browser.test.tsx` 10/10 与 `platform.browser.test.tsx` 34/34）。
- **端到端流程**：`pwa.spec.ts` 9/9 活跃用例通过（Chromium 6/6：清单/图标/路由隔离、联网准备后断网冷启动与缓存排除及联网同步、访客断网修改与缺词典保留草稿、空间不足失败重试、真实本地 HTTP v1→v2 多窗口静默更新及全关后下次打开生效、桌面/手机安装事件取消与回退；WebKit iPad 3/3：清单与隔离、Safari 首次导入草稿保留与合并后主屏幕同账号恢复、访客分开保留不同步）。受影响的既有流程 `import.spec.ts`、`settings.spec.ts`、`shelf.spec.ts`、`diagnostics.spec.ts` 均回归通过。
- **受影响画面检查**：`shelf`、`import`、`importPaste`、`importFile`、`settings`、`settingsLook`、`diagnostics`、`pwaInstall` 共 8 组画面在 5 种视口（`screen-phone`、`screen-ipad`、`screen-ipad-portrait`、`screen-desktop`、`screen-wide`）、明暗主题、中英文、`?pseudo` 假语言、axe 无障碍、布局与书架基准截图中全部通过（80/80；其中 3 项 `screen-ipad` 首轮并行冷启动超时，按单进程复跑 5/5 零重试通过）。
- **验收中发现并修复的问题**：1）`apps/web/pwa.ts` 补上 `enforce: 'post'` 与 `generateBundle.order = 'post'`，避免在 `vite:build-html` 产出 `index.html`/`account.html` 前分类导致核心包遗漏和 `account-*.js` 误入按需列表；2）`ImportDialog.tsx` 打开时收起残留的书架底部提示条（保留键盘撤销栈），避免 iPad 上 Safari 引导使弹窗变高后取消按钮被提示条遮挡；3）`tests/playwright.config.ts` 在 WebKit 测试项目关闭 Service Worker（`serviceWorkers: 'block'`），避免 Playwright WebKit 绕过 `context.route` 破坏假 AI 服务与外网拦截（SW 离线/更新测试保留在 Chromium）。

## 真机验证清单（待物理设备执行）

> 以下各项均为真机核对步骤，自动化测试与 Playwright 模拟 WebKit **不能**替代系统级安装、iOS/iPadOS Safari 与主屏幕独立存储验证。以下项目尚未在物理设备上执行。

### 1. 桌面 Chrome 与 Edge（Windows / macOS）

1. 通过 HTTPS（或本机 `http://localhost:5181` 预览构建）打开 `/`：确认 `manifest.webmanifest` 返回 `200` 且 MIME 为 `application/manifest+json`，地址栏出现安装图标，侧栏底部显示低强调的「安装 YuiBook」。
2. 分别在展开侧栏和收起侧栏核对按钮无障碍名称、悬停提示（tooltip）、键盘 Tab 聚焦、焦点可见性与 44×44 点击范围。
3. 点侧栏「安装 YuiBook」弹出浏览器确认框后点**取消**：确认继续停留在当前页面且不弹窗打扰；等待浏览器再次可用时重新启用直接安装；若改为从浏览器菜单安装，确认收到 `appinstalled` 后自动隐藏侧栏安装入口。
4. 从桌面图标以独立窗口打开，确认不显示安装邀请；进入设置的「界面」，确认离线状态显示「可离线打开」，再关闭网络并完全退出应用重新冷启动 `/read/yume`、`/favorites`、`/lookup`、`/settings`，核对离线阅读、已保存解释、笔记与收藏持久化，联网后同步恢复。
5. 调整窗口宽度（600px 临界、窄窗口、1440×900、2560×1440）并在明暗主题与中英文界面下检查无横向滚动和截断。

### 2. 安卓 Chrome（Web PWA，同时核对不破坏原生 APK 路径）

1. 在 HTTPS 站点用 Chrome 打开，在手机底栏进入「设置」，核对外观与语言下方仅新增一行「安装与离线」，底栏仍保持四项（书架、收藏、查询、设置），360px 竖屏与小播放条同时出现时无遮挡或横向滚动。
2. 从安装入口或 Chrome 菜单「添加到主屏幕」→「安装应用」安装，验证接受与取消流程；安装后从主屏幕独立打开，核对联网一次后开飞行模式冷启动阅读、做笔记和收藏，关闭飞行模式后同步恢复。
3. 核对在系统内置浏览器（如微信/QQ 内打开链接）时显示引导用系统浏览器打开的说明；在 Firefox 上显示仅快捷方式区别说明。

### 3. iPhone 与 iPad Safari 及主屏幕应用（真机必测）

1. **识别与布局**：核对 iPad 默认桌面 UA 下正确识别为 Safari（`ios-safari`），检查 iPad 竖屏、横屏、分屏（包括缩窄到手机布局）及 iPhone 竖屏（≥ 360px）的明暗主题与中英文排版，键盘 Esc / 返回可退出帮助并恢复焦点，安全区避让正常。
2. **首次导入引导**：在 Safari 空白书架点导入，分别测试选文件、拖入（iPad 分屏）、粘贴正文和已选文件确认状态；展开和收起步骤确认文件、草稿和焦点均保留；点「继续在 Safari 导入」确认不再反复提醒，且「设置」中仍可随时查看步骤。
3. **已有访客资料的保护**：在 Safari 导入一本小说、夹一个书签、写一条笔记：
   - 先验证「继续使用 Safari」可不登录继续离线/在线阅读；
   - 再验证登录时的合并与分开说明：分别测试选「分开保留」（原访客资料留在本机且不同步）和选「合并到账号」（访客资料归入账号且不再留单独访客副本）；
   - 在断网、暂停上传、云端空间满等受阻状态下核对「记录同步」与「文件上传」分别显示真实状态，绝不凭登录宣称已完成，且可跳到账号/云端/任务检查与重试。
4. **添加到主屏幕与独立存储恢复**：在 Safari 书架点「分享」→「添加到主屏幕」，有「作为网页 App 打开」时保持开启（旧版 iOS/iPadOS 跳过此项），点「添加」，从新图标联网打开一次。
   - 核对新图标启动后处于独立窗口，不显示安装邀请；
   - 核对书架仅有示例书时出现可收起提示（「以前在 Safari 读过？登录同一账号可取回已同步的内容」），绝不宣称检测到 Safari 数据；
   - 测试「先看示例」可收起且重启不再弹出；测试登录同一账号后取回已同步的书、书签与笔记，并核对离线前下载章节/整本及重新填写本地 AI 密钥的提示。
5. **主屏幕离线冷启动与更新**：在主屏幕应用下载目标书籍后开启飞行模式，从多任务完全划掉主屏幕应用再重新冷启动，验证阅读、保存的解释、笔记、收藏、日语词典（未下载时保留输入并说明缺少资源而非报 EPUB 损坏），以及重新联网后同步恢复。部署新版本时确认阅读中不刷新，关闭所有旧窗口下次启动再生效。
