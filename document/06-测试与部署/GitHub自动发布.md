# GitHub 自动发布与全量测试

## 客户端版本确认（2026-12-28）

正式签名步骤核对包名、版本名、内部编号和证书。发布步骤从同一已签名文件取长度和 SHA-256，生成 `update.json`，包含双语简短说明及实发网页版本。APK、校验文件、版本清单三份附件均须在草稿中校验成功。修改特定版本的说明时编辑 `scripts/ci/deliver.py` 中的 `notes()`，不匹配的版本使用通用说明。

网页构建按内容生成标识，复用同一内容时沿用原网页版本。服务器先保留原标记，网页探测通过且 GitHub Release 公开后才运行受限命令 `confirm`，再次核对公网文件才登记成功。公开后确认失败时检查当前镜像、代理缓存及站点标记，按同一提交和版本重试，禁止另发低版本 APK 或删除正式附件。

2026-12-28。适用于当前试用站点和 GitHub 仓库 `cagayakeKON/YuiBook`。普通推送只要快速检查通过就能发布，夜间再验证最近的线上版本。首次接入前，自动发布默认关闭。

## 首次设置

1. 在 [Settings → Actions → General](https://github.com/cagayakeKON/YuiBook/settings/actions) 允许本仓库的工作流，以及 GitHub 官方、`pnpm/action-setup` 和 `reactivecircus/android-emulator-runner`。保留 Issues。工作流按任务申请权限，默认令牌可以保持只读，无需个人令牌。保护 `main`，特别注意谁能推送工作流、构建指令和发布脚本。
2. 在 [Settings → Environments](https://github.com/cagayakeKON/YuiBook/settings/environments) 创建下表三个环境。每个的 **Deployment branches and tags** 都选 **Selected branches and tags**，仅加一条 **Branch** 类型的 `main`，不要添加标签。只有迁移环境需要审批。
3. 在本机用安装了 GitHub CLI 和 OpenSSH 的 PowerShell 7.4 或以上版本执行下文的配置脚本。先用 `gh auth status` 确认已登录仓库管理员账号。使用原先保存正式签名的 Windows 用户执行，勿将口令、密钥、`.env` 或粘贴板截图提交到仓库、Issue 或聊天。
4. 在 [Actions Variables](https://github.com/cagayakeKON/YuiBook/settings/variables/actions) 核对地址，最后添加 **Repository variable** `YUIBOOK_ENABLED`，值为小写 `true`。切换变量不会触发构建。先到 [快速检查与发布](https://github.com/cagayakeKON/YuiBook/actions/workflows/quick.yml) 选 **Run workflow → main**，版本留空。首次运行会构建两端、进行服务演练并等待一次审批。查看输出后在 **Review deployments** 批准 `yuibook-migration`。
5. 在 [Releases](https://github.com/cagayakeKON/YuiBook/releases) 核对 `v1.0.9`、正式 APK 和 SHA-256。用装有 1.0.8 的测试设备覆盖安装，确认书架、登录、播放和同步。按需手动运行[全量测试](https://github.com/cagayakeKON/YuiBook/actions/workflows/full.yml)。关注仓库 Issues 以接收失败通知。

| 环境 | Environment secrets | 发布限制 |
| --- | --- | --- |
| `yuibook-sign` | `ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD` | 沿用 1.0.8 的 PKCS#12 和口令。只有独立签名任务读取，无需审批 |
| `yuibook-deploy` | `DEPLOY_SSH_KEY`、`DEPLOY_KNOWN_HOSTS` | 普通密钥只能准备、执行普通部署和请求回退 |
| `yuibook-migration` | `DEPLOY_SSH_KEY`、`DEPLOY_KNOWN_HOSTS` | 使用另一把密钥。勾选 **Required reviewers** 并添加审批人。若只有自己审批，保持 **Prevent self-review** 关闭。建议禁止管理员绕过审批 |

同名的两个 `DEPLOY_SSH_KEY` 值必须不同。主机指纹来自已核对的本机 `known_hosts`。不要使用仓库级同名 Secret 代替环境隔离。发布记录 `yuibook-live` 和测试记录 `yuibook-tested` 由工作流写入，无需手动配置密钥。

2026-12-28，`quick.yml` 按名称显式传递上表四个 Secret，`publish.yml` 将它们声明为必传。签名、预检和上线任务分别从所选环境取值。新增或改名时要同步修改两处，保留任务内的非空校验。只在环境里配置却漏传名称时，调用的工作流会收到空值，详见 [GitHub 可复用工作流说明](https://docs.github.com/en/actions/how-tos/reuse-automations/reuse-workflows)。

## 在本机配置

脚本只适配当前项目的试用部署，SSH 端口 22。先确认服务器仍使用 Compose 项目 `yuibook-trial`，服务 `yuibook-trial-web`、`server` 和数据卷 `yuibook-trial_server-data`。通过可信渠道核对服务器主机指纹。把下方占位符换成实际值。旧网页目录可从现有容器的 Compose 标签核对。

```powershell
$ServerAddress = '服务器地址'
$SiteUrl = 'https://你的站点域名'
$Options = @{ Server = $ServerAddress; Site = $SiteUrl }
./deploy/host/configure.ps1 -Step Check @Options
ssh "root@$ServerAddress" 'docker inspect -f "{{ index .Config.Labels \"com.docker.compose.project.working_dir\" }}" yuibook-trial-yuibook-trial-web-1'
```

`Check` 只读配置和文件是否存在。首次安装时，将 `release-xxxxxxx` 换成上述命令输出目录的最后一段，确认其中有当前有效的 `.env`、两个 Compose 文件和试用站点的 Caddy 构建配置。先保留服务器独立备份。

```powershell
./deploy/host/configure.ps1 -Step Server -Previous release-xxxxxxx @Options
./deploy/host/configure.ps1 -Step Secrets @Options
```

- `Server` 首次在本机 `~/.ssh/` 创建两对专用 Ed25519 密钥。只上传公钥、受限命令和已审核的 Dockerfile，管理员口令在 SSH 终端输入。安装位置为 `/opt/yuibook-trial/ci`，两条公钥都固定执行服务器脚本且禁止转发。安装不会重启服务。不要把管理员日常登录密钥用于此处。
- `Secrets` 检查环境的分支限制、审批规则、发布开关和正式证书指纹，再从 `~/.android/yuibook` 读取 `yuibook-release.p12` 与 `release.credential.xml`，通过标准输入写入对应环境。会更新六个环境 Secret 和两个仓库变量 `DEPLOY_TARGET`（`root@服务器地址`）、`YUIBOOK_URL`（HTTPS 站点根地址，不带末尾斜杠）。脚本不会启用发布。保留原始签名和口令的独立安全备份。
- 服务器端的 Compose 配置、`.env`、试用 Caddy 文件和 Dockerfile 是固定副本。变更时管理员需审核并同步到 `ci/config/`。不要让普通发布密钥替换服务器上的命令。Dockerfile 不一致会中止。其他新部署请对照[部署说明](部署.md)先适配服务名、路径和数据卷。

## 推送和版本规则

2026-12-28。快速发布和夜间验证统一采用[测试规范中的重试判定](测试规范.md#什么时候跑)，日志保留首次失败和重试结果。

| 变更 | 自动行为 |
| --- | --- |
| 仅 `document/`、说明文件、原型 | 只判断文件，跳过安装、测试、构建、发布和版本递增。不会中断已有发布 |
| 仅测试、工作流、CI 脚本 | 运行检查，匹配相关测试或基准图，不发布 |
| 网页、导入器、界面翻译、Android | 同一提交准备网页与签名 APK。仅原生改动时优先复用已核验网页，产物过期则重建 |
| 仅 `apps/desktop`、桌面版脚本和测试 | 在 Windows 上打开 Electron、安装和升级测试包。不构建网页和 APK，不发布，不动服务器（2026-12-28）。手动运行并填写 `version` 时跟着客户端一起发（2027-01-01） |
| 仅同步服务 | 验证新旧客户端、隔离演练、备份、更新服务。保留客户端版本 |
| 共享依赖、未知范围或首次发布 | 扩大验证范围，同时准备客户端和服务 |

- 2026-12-28。文档移到新目录时，若同名文件的旧路径删除、新路径新增，且 TypeScript 文件开头的 JSDoc 或 `.env.example` 开头的注释只替换了对应路径，这些引用随文档处理。正文、配置值或其他代码一并变化时仍按实际范围检查和发布。
- 快速入口是 `.github/workflows/quick.yml`，受保护发布是 `publish.yml`。按最近成功的发布记录重新比较，补上之前失败或被更新推送替代的改动。共享依赖或首次发布会跑完整单元测试。日常客户端在手机 Chromium 和 iPad WebKit 验证开书、阅读、返回和相关操作，桌面专有改动另测桌面。缓存命中和选择结果见 Actions 摘要，任务耗时和总耗时见运行详情。
- 快速检查、网页和 Android 构建并行。对正式包检查签名、包名、版本和 Room 无参构造函数。网页产物保留 14 天，已公开 APK 保留在 GitHub Release。
- 从 `1.0.8`、`versionCode 9` 起步，客户端每次自动增加补丁号和内部编号。要指定版本，在合并进 main 的最后一条提交信息末尾另起一段写 `Release-Version: 2.0.0`，或在有待发布改动时手动填写 `version`。已发过的代码不会因重跑再次发布，不能指定低版本。只改服务不会占用 APK 版本。
- 先把 APK 与校验文件写入草稿，网页更新后检查首页、入口脚本、`sw.js`、健康检查及 APK 来源信任，再公开 Release。公开请求超时先核对结果。标签或同名草稿对应不同提交时会停止，核对后处理旧草稿或指定更高版本，不覆盖已发布文件。
- 生产发布串行。只改文档不会占用发布队列。等待审批时保持旧服务运行。核对本次提交与预检摘要再审批。审批期间如果生产记录或服务镜像已变，需重新运行。自动发布故障时可先把 `YUIBOOK_ENABLED` 改成 `false` 阻止新发布，已启动的发布需单独检查状态。

2026-12-28，首次发布 1.0.9 时，创建草稿后立刻查询列表曾查不到新条目。现在创建草稿或上传附件后立即核对，若结果尚未可见，依次等待 1、2、4、8 秒再读取。不重复创建或上传。提交、标签或 Release 编号冲突时停止，所有附件的 SHA-256 均核对成功后才切换服务器。

## Windows 安装包

快速检查把 Electron 操作和安装升级分配到两台独立的 Windows 运行器。每台内部串行，任一组失败仍会跑完另一组，两组都要通过。这一步只检查，不挡住网页和 APK 的发布。`full.yml` 每晚另跑一次（2026-12-28）。

2027-01-01，正式安装包接进自动发布。客户端 Release 公开后，`quick.yml` 的 `windows-release` 调用 `windows.yml`，测试、签名、核对，再把三个文件放进同一个 Release。证书、用户看到的提示和以后怎么换见 [Windows 桌面版](Windows桌面版.md#正式签名和发布)。首次设置：

1. 确认 `apps/desktop/release.crt` 已在 `main` 上，`~/.yuibook/windows` 已另外备份。
2. 在仓库根目录用保存证书的 Windows 用户运行下面的命令。它建好只允许 `main` 的环境 `yuibook-windows-sign`，写入 `WINDOWS_CERTIFICATE_BASE64` 和 `WINDOWS_CERTIFICATE_PASSWORD`。

   ```powershell
   pwsh -File deploy/host/windows-signing.ps1 -Step Secrets
   ```

3. 打开开关。关掉时设成 `false`，网页和 APK 照常发布。

   ```powershell
   gh variable set YUIBOOK_WINDOWS_ENABLED --repo cagayakeKON/YuiBook --body true
   ```

4. 下一次客户端发布就会带上 Windows 安装包。想先看一遍，在 Actions 手动运行“Windows 正式安装包”，填任意版本，不勾选 `attach`，下载产物试装。

- 两个 Secret 在 `quick.yml` 和 `windows.yml` 里按名称传递，改名时两处一起改。
- 没做成时在那次运行里选 **Re-run failed jobs**。已经放上去的文件不会被换掉，内容不同就停下。
- GitHub 的“最新 Release”始终是客户端 Release，安卓靠它找 APK、校验文件和 `update.json`。禁止单独发布只有 Windows 的 Release。最新的 Release 还没有 `windows-update.json` 时，桌面版显示“已是最新版本”。

## 后端和故障处理

候选服务先在禁网容器使用 SQLite 隔离副本运行初始化，核对完整性、版本号和表结构。涉及数据库、认证、同步协议、关键依赖或检测出结构变化时需人工批准。预检失败停止发布。切换前短暂停止写入，复制完整卷到 `/opt/yuibook-trial/ci/backups/`，校验后才更新服务。备份失败时重启旧服务。

网页探测失败时请求切回旧网页。普通服务未迁移时可切回旧镜像。若数据库已迁移，禁止自动覆盖生产数据，保留新库和备份，按[恢复流程](部署.md)人工核对。跨 GitHub 和服务器的操作可能出现结果不确定，例如网络断在发布完成和登记之间。此时先核对线上资源、容器、Release、标签和部署记录，再重跑。服务器备份与回退镜像需定期检查磁盘占用、转存和清理，目前不自动删除备份。

## 夜间与手动测试

`full.yml` 按日本时间每天 03:17 检查最新发布记录。已完成的同一组合不再重复，取消的任务不计完成。可手动复测。尚未发布过时手动运行会测试 main。全量测试覆盖检查脚本、单元和覆盖率、浏览器组件、手机、iPad、桌面操作、Windows 六种截图尺寸、跨服务器同步、Android 单元测试、Lint 和隔离模拟器。使用模拟 AI 和测试数据，不使用真实签名或生产 SSH 密钥。模拟器不能代替真机的锁屏、耗电和弱网验收。

失败时创建或更新 GitHub Issue，附上版本、失败环节、脱敏原因、源码位置和运行链接。可用的失败截图保留 7 天。不会将原始日志复制到公开 Issue，不回退线上版本，也不阻止后续修复。

安卓任务失败时另存设备日志 `failure-android-*`，保留 7 天。2026-12-29 起模拟器用四核和 4 GB 内存，默认的两核跑软件画图时系统界面会反复无响应。软件画图还会让模拟器自己退出，处理办法见[测试规范](测试规范.md#模拟器自己退出)。

维护规则后从仓库根目录执行 `python -X utf8 -m unittest discover -s scripts/ci -p "test_*.py"`、`pnpm check` 和 `actionlint`。更多本机测试入口见[测试规范](测试规范.md)。
