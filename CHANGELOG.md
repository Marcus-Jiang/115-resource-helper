# Changelog

All notable changes to this project are documented here. The format is inspired by [Keep a Changelog](https://keepachangelog.com/), and the project follows a `0.x` version scheme while the 115 endpoints are still being verified.

## [0.9.3] - 2026-12-09

### Fixed

- **解析分享只列出顶层条目**：现在递归展开分享里的文件夹，把全部文件都列出来（实测样例：1 个文件夹 + 8 个文件，共 9 行）。子文件缩进显示、不可单独勾选，勾选单位仍是顶层文件夹/文件，复制时由服务端保留结构。
- **保存到 115 时文件夹名丢失**：`ensureSubPath` 里 `parts.slice(0, -1)` 把调用方传入的目录路径最后一级截掉了，导致实际没有创建任何子目录，文件全平铺到目标目录。现在按目录路径逐级复用/创建。
- 115 目录解析改为「列目录 + 按名字匹配」，实测在已有目录（346 项）上正确命中，未产生重复目录。

### Tests

- 更新并新增用例：`ensureSubPath` 不再丢最后一级、`listShareTree` 递归相对路径。共 74 项。

## [0.9.2] - 2026-12-09

### Fixed

- **清单把历史文件也算进去了**：8 个文件的分享会转存 21 次，是因为清单扫描的是整个目标目录（含以前几轮留下的文件）。现在按 `/file/copy` 返回的**新文件 id** 只收集本次复制出来的内容；接口没返回 id 时按名称回退匹配。
- 重复建出 `J疾风劲草（2026）(1)`、`(2)`：`ensurePath` 原来依赖 `get_by_path`，它对中文路径偶尔解析到父目录。改成逐级列目录按名字匹配，找不到再建。
- 上一次的哈希清单/秒传结果会一直显示：现在开始新的「解析分享」「保存到阿里云盘」「转存到 115」时会清空旧清单和旧结果（包括本地存储）。
- 长清单在小面板里太挤：分享内容、哈希清单、秒传结果默认只显示 6 行，超出显示「还有 N 项，点击展开」，可再收起。

### Tests

- 新增 2 项：`/file/copy` 新文件 id 记录、清单只包含本次复制内容。共 73 项。

## [0.9.1] - 2026-12-09

### Fixed

- 右键菜单入口不出现：`contextmenu` 监听只挂在顶层 `document`，而 115 的文件列表在 iframe 里，事件不会冒泡到顶层，导致永远拿不到右键行。现在把监听挂到**每个同源文档**（含 iframe），并周期性重绑。
- 放宽菜单/行识别：扫描所有同源 iframe；新版菜单不再限定 `.fixed` 容器；属性兼容 `data-file-id` / `data-cate-id` / `cate_id` / `file_id` 等；增加「光标附近含常见菜单文字」的兜底探测（仅在右键后 2 秒内启用，避免每 400ms 全量遍历拖慢页面）。
- 新增诊断命令 **115 资源助手：诊断 115 右键菜单**：右键一个文件夹后执行，会快照该行属性、菜单 HTML、是否注入成功，便于一次性定位真实 DOM 差异。

## [0.9.0] - 2026-12-09

### Added

- 115 文件列表右键菜单新增 **整理此目录**：右键任意文件夹即可扫描并进入整理预览，不用先打开面板再选目录。兼容新版按钮式菜单（`button[data-menu-action]`）和旧版 `#js_float_content` 菜单。
- 右键行识别：捕获 `contextmenu` 记住光标下的行（即使它没被选中），从 `file_type` / `cate_id` / `file_id` / `title` 等属性还原目录 id、名称和类型；同时扫描顶层文档和同源 `iframe[rel="wangpan"]`。
- 整理动作复用现有 `UI.prepareManual`，仍然先预览、确认后才执行。

### Tests

- 新增 3 项右键行归一化/目标判定测试，共 71 项。
- `test/ui.html` 新增 `?view=menu`（渲染注入效果）和 `?click=1`（验证点击解析出的 cid/名称）；用无头 Edge 截图与 DOM 输出验证通过。

## [0.8.1] - 2026-12-09

### Fixed

- 「阿里」标签页的表头节点被重复加进子节点列表，实际渲染时表头会跑到对应列表下面，视觉顺序错乱。已重写该区块，先建节点再拼树。
- 哈希清单与秒传结果行改成两行式：名称 + 大小一行，SHA1 / 状态单独一行。错误文字不再被硬裁掉半截，可以换行显示。
- 分享链接输入框高度从 92px 降到 64px，顶部表单在一屏内放得下。
- 绑定状态单独一行显示账号名；三个列表表头带条目数，空时整段隐藏。
- `test/ui.html` 新增 `?view=ali`，可在无头浏览器里截图「阿里」标签页（本次 UI 修复即用它验证）。

## [0.8.0] - 2026-12-09

### Added / Changed

- 秒传保留目录结构：哈希清单记录每个文件相对分享根目录的路径，推送时在 115 目标目录下按该路径创建子文件夹，不再把所有文件平铺到目标目录。
- 提速：115 上传改用专用队列（350ms 间隔），不再和 webapi 共用 1.2s 串行节奏；`sign_check` 的源文件读取改为三阶段流程（首次检查 → 并发读字节 → 串行提交），并发上限 6。
- 记下可用的阿里云盘 CDN Referer 并持久化，避免每个文件都先撞一次 403 再重试。
- UI：切到「阿里」标签时刷新 115 目标目录；空清单/空结果不再占位；清单显示相对路径；状态栏显示总用时。

### Measured

- 7 个文件的只读阶段实测从 43.5 秒降到 20.7 秒（首次 init 8.2s + 并发 Range 12.5s），加上二次提交约 29 秒。

### Tests

- 新增 2 项：清单相对路径、115 子目录复用/创建。共 68 项。

## [0.7.8] - 2026-12-08

### Fixed

- `aliRequest` 没有把 `responseType` 传给 `rawRequest`，导致 `sign_check` 的 Range 请求拿不到 ArrayBuffer，二次校验一直失败。现在完整透传。
- **真实账号端到端验证通过**：从阿里云盘自己网盘里的文件取 SHA1 → 115 `initupload` 返回 `status: 7` → 按 `sign_check` 读阿里云盘字节段算出 `sign_val` → 二次提交返回 `status: 2`，三个文件都拿到 pickcode。

### Tests

- 新增回归：`aliRequest` 必须透传 `responseType`。共 66 项。

## [0.7.7] - 2026-12-08

### Fixed

- **真实账号实测定位**：`sig invalid` 的根因是 115 对「库里已存在」的文件要求在上传表单里带 `preid` 和 `quickid`；缺这两个字段直接回 `status: 4 / sig invalid`。现在两者都填完整 SHA1。
- `status: 7` 的 `statusmsg` 同样是 `sig invalid`，但那是 `sign_check` 挑战（statuscode 701），不能再把它当签名错误去切换变体。
- 用真实 115 cookie 验证：假哈希 → `status: 1`；真哈希修复前 → `status: 4 / sig invalid`；修复后 → `status: 7` 并返回 `sign_key` / `sign_check`。

### Tests

- 新增回归：已存在文件带 `preid`/`quickid`，且 `status: 7` 不触发变体重试。共 65 项。

## [0.7.6] - 2026-12-08

### Fixed

- `sig invalid`：115 对秒传签名有时效（AList 的 115 驱动注释明确提到超时也会报这个错）。原来签名在 Scheduler 排队前就算好，发出去时已经过期；现在把 `t`/`sig`/`token`/`k_ec` 的计算移到拿到发送许可之后，紧贴请求。
- 同时自动重试已知签名变体：毫秒时间戳 + p115client 公式、秒时间戳 + p115client 公式、毫秒 + 旧版双 fileid 公式。全部失败才报明确错误。
- 请求出口改为 `P115._request`，便于端到端模拟测试。

### Tests

- 新增用例：首包返回 `sig invalid` 时自动切换变体并最终成功。共 64 项。

## [0.7.5] - 2026-12-08

### Fixed

- `crypto.subtle.digest` 报「provided value is not of type ArrayBuffer or ArrayBufferView」：油猴在 `responseType: 'arraybuffer'` 下可能返回 latin1 字符串而不是 ArrayBuffer。新增统一的 `rawBytes()` 转换，115 响应解密和阿里云盘 Range 哈希都走它。
- 新增回归用例：Range 响应以 latin1 字符串返回时仍能算出正确 SHA1。

## [0.7.4] - 2026-12-08

### Fixed

- CDN 403 的根因是 OSS V4 签名绑定了**取直链时**的 Referer，而之前只在下载时带。现在取直链和 Range 下载使用同一个 Referer；并按 `token.origin` / `alipan.com` / `aliyundrive.com` 顺序重试。
- GET 请求不再带 `Content-Type: application/json`。
- 403 错误现在带 OSS 原始 XML 正文和使用的 Referer，可一次定位是哪一个签名头不匹配。

### Tests

- 新增端到端模拟用例：桩掉取直链与 CDN，模拟“Referer 不一致就 403”，验证一次命中；以及 `status: 7 → 再提交` 的完整秒传两轮流程。共 62 项。

## [0.7.3] - 2026-12-08

### Fixed

- 115 的 `sign_check` 二次校验在取阿里云盘直链时失败：`get_download_url` 返回的字段可能是 `encrypt_url` / `cdn_url` 而不是 `url`，现在三者都接受。
- 该接口需要 `x-canary: client=windows,app=adrive,version=v6.0.0` 才返回未限速直链；补上该头和 `application/json;charset=utf-8`。
- OSS V4 签名绑定了取直链时的 Referer，Range 下载现在带上绑定域名的 Referer，并校验服务端确实返回 206。
- 直链错误现在带原始 code / message，不再只显示「HTTP 200」。

## [0.7.2] - 2026-12-08

### Fixed

- 115 的 initupload 响应是「密文 + 12 字节尾巴」，且**明文刚好块对齐时不补 PKCS7**。WebCrypto 的 AES-CBC 解密强制校验填充，导致每个文件都报 `OperationError`。现在先截到块对齐，再在解密失败时追加一个合成填充块，实现宽松剥填充。
- 按 `xzb177/Aetrix-Emby-Portal` issue #1580 的活体结论修复；UA 已在 0.7.1 中对齐为 app 形态，避免 `status=4 / 403 / 请升级到最新版本`。
- 新增回归用例：16 字节无填充密文 + 12 字节尾巴必须能解出 JSON。

## [0.7.1] - 2026-12-08

### Fixed

- 115 `initupload` 有时直接返回明文 JSON（p115client 的 `content_maybe_decrypt` 就是为这个准备的），旧版本无条件解密会抛 `OperationError`。现在先识别明文再解密。
- 兼容老版油猴把二进制响应当作 latin1 字符串返回的情况。
- 遇到 HTTP 401 时自动重试一次（p115client 记录过这个接口的偶发 401）。
- 解密失败时错误里带上 HTTP 状态码、响应长度和响应开头片段，便于定位协议变更或风控页面。
- 请求体补上 `userkey` / `topupload` 与结尾的 `&`，`Referer` / `User-Agent` 与 p115client 对齐。

## [0.7.0] - 2026-12-08

### Added

- 「阿里」标签页新增 **转存到 115（秒传）**：把清单里的 SHA1 逐个提交到 `uplb.115.com/4.0/initupload.php`，命中即零上行。
- 浏览器内实现 115 网页版上传协议：固定 ECDH 预计算密钥 + AES-CBC 请求体 + LZ4 响应解压；`sig`、`token`、`k_ec` 全部本地计算，无外部依赖。
- `status: 7` 二次校验：自动取阿里云盘签名直链，按 115 给出的 Range 读那一小段字节算 SHA1 回传，不需要整文件下载。
- 秒传结果逐条显示；`status: 1`（115 上还没有该文件）明确提示需要真实上传，不会静默重试。
- 哈希清单与秒传结果持久化到 GM storage，刷新页面后可继续操作。
- `@connect` 增加 `uplb.115.com`、`proapi.115.com`、`appversion.115.com` 与 `*`；最后一项用于访问阿里云盘 CDN 直链做 Range 读取。

### Verified / Caveats

- `k_ec` 与 p115client 的 Python 实现逐字节一致；`sig` / `token` 与其 `make_upload_payload` 交叉验证；单元测试 56 项。
- 未使用真实账号打过线上接口。若 115 改协议，面板会显示「响应解密失败」或原始错误码，方便定位。
- `crypto.subtle` 只在 HTTPS 页面可用；在 http 页面点秒传会给出明确提示。

## [0.6.0] - 2026-11-17

### Added

- 阿里云盘分享转存（面板新增「阿里」标签页）：粘贴 `www.alipan.com/s/…` 或 `www.aliyundrive.com/s/…`，可带 `?pwd=` 或「提取码: xxxx」，一行一个；解析后勾选条目，一键转存到自己的阿里云盘。转存在阿里云盘服务端完成，不经过本机、不消耗上行带宽。
- 转存完成后自动递归读取目标目录，生成「文件名 / 大小 / SHA1」清单，可一键复制。`content_hash` 就是 115 秒传使用的同一套 SHA1。
- 选中或复制阿里云盘分享链接时弹出「打开阿里转存」，直接跳到「阿里」标签页并填好链接。
- 阿里云盘登录态复用：在已登录的 alipan.com / aliyundrive.com 页面自动读取 `localStorage.token`；也可用油猴菜单「读取阿里云盘登录态」或面板里的「绑定阿里云盘」手动触发；`refresh_token` 到期前自动续期并写回轮换后的新值。
- 新增 `AliQueue` 串行队列（260ms 间隔），与 115 的 `Scheduler` 完全隔离：115 风控不会阻塞阿里云盘请求。
- `docs/aliyun-api.md`：阿里云盘分享转存与哈希清单的接口笔记。

### Changed

- `@grant` 增加 `unsafeWindow`；`@connect` 增加 `api/auth(.|www.)aliyundrive.com`、`api/auth(.|www.)alipan.com`。
- 单元测试从 42 项增加到 51 项（阿里分享链接解析、文件夹名清洗）。
- 发送页「保存到」下方的常用目录从 3 个增加到 5 个。

### Notes

- 本期只做到「分享 → 自己的阿里云盘 → 哈希清单」。真正把文件搬进 115 需要 115 秒传（ECDH + `sig`/`token` + `sign_check`），留到下一期。
- 阿里云盘免费账号的分享转存有次数上限，批量搬运前请留意。

## [0.5.0] - 2026-11-14

### Removed

- Hourly push limit and hourly request budget. Requests still go through the serial scheduler (1.2s gap) and the per-push spacing still applies, but the hourly counters, their settings fields and the “reset counter” button are gone.
- Related storage keys (`budget`, `pushLog`), the `Budget` module, and the budget-specific error handling.

## [0.4.2] - 2026-11-14

### Fixed

- Send failures now show the real reason (115 error code, or a snippet of the raw response) instead of the generic “发送失败，请查看上方提示”, and the message is also raised as a toast so it is visible from any tab.
- Exhausting the hourly request budget is no longer silent: “立即检查” reports it instead of saying “检查完成”, and a toast fires when the limit is reached. The counter resets at the top of each hour.
- Tasks where 115 keeps reporting status `0` after the download has finished are now resolved after 5 minutes by comparing the target folder against the pre-push snapshot.

### Changed

- Task cards show the raw 115 status together with a Chinese label, e.g. `115 状态 0（等待下载）`.
- Fast post-push checks only fetch the first task-list page, and returning to a tab no longer triggers a duplicate check unless the previous one was still running. Heavy pushing/testing no longer burns through the hourly budget as quickly.

## [0.4.1] - 2026-11-14

### Added

- Flat results (common with ED2K: the file lands directly in the target folder with no folder of its own) are now archived into a new folder named after the resource. The step shows up in the preview, can be unchecked or renamed, and is skipped when the folder name already exists.

### Changed

- Post-push fast check now runs 8 times within the first 9 seconds (0.7/1.5/2.5/3.6/4.8/6/7.5/9s), with follow-up checks at 15/25/40/60s before falling back to the slow interval.
- Fast checks keep running in background tabs, so switching away no longer stops task detection; returning to the tab polls immediately instead of waiting for the leader lock to expire.

## [0.4.0] - 2026-11-13

### Added

- In-panel update check: click the version in the panel header or use **设置 → 检查更新**. It queries GitHub API, ghproxy, and jsDelivr, compares `@version`, and offers an install mirror.
- Multi-mirror release workflow: pushing a `v*` tag creates a GitHub Release with the userscript asset and the matching changelog section. jsDelivr `@latest` resolves the latest release tag.

## [0.3.7] - 2026-11-12

### Changed

- Install/update URLs now use `ghproxy.net` (5-minute cache) instead of `raw.githubusercontent.com`, which is reset or blocked on some networks. `jsDelivr` is documented as a fallback.
- One-time reinstall/paste is required because older installed copies either have no `@updateURL` (manual paste) or still point to the blocked raw URL.

## [0.3.6] - 2026-11-12

### Fixed

- Tasks stuck in "检查中" after a tab reload/close, a hung request, or a risk cooldown are now recovered automatically: stale checks are reset to `pending` after 90 seconds, and a manual re-check can reset them after 10 seconds.
- Added a "重新检查" action for checking tasks.
- Added a polling watchdog that resets a stuck poll after 120 seconds so the queue can continue.

## [0.3.5] - 2026-11-12

### Fixed

- Post-push fast checks now use absolute deadlines from the push (1.5/3/5/8/12/18 seconds) instead of accumulating delays, so instant tasks are detected within the intended 15-second window.

## [0.3.4] - 2026-11-12

### Changed

- Post-push fast path: check at 1.5/3/5/8/12/18 seconds and run auto-organize immediately, aiming to finish simple instant tasks in about 10-15 seconds.
- If the task is not done during the 18-second burst, polling drops to every 10 minutes (configurable) instead of every 2 minutes.
- Faster organizer settling: 2 checks with a 1-second gap instead of 3 × 1.5 seconds; auto-apply delay reduced to 50 ms.
- Auto-organize toast now says "正在自动整理" instead of offering a preview action.

## [0.3.3] - 2026-11-12

### Added

- Automatic frequently-used directories: the top 3 are chosen by usage count, then by most recent use. Old manual favorites and recent paths are migrated automatically.
- Task filters: **未完成 / 已完成 / 全部**. The task page defaults to unfinished tasks; completed and ignored tasks are separated and can be cleared in one action.

### Changed

- Removed the manual "收藏当前" button from the directory picker.

## [0.3.2] - 2026-11-11

### Added

- Manual favorite directories (up to 3) below the "保存到" field.

## [0.3.1] - 2026-11-11

### Added

- Series mode deletes sample/trailer files by name, even when they are large (`sample`, `trailer`, `预告`, etc.).
- Series mode protects extras (`花絮`, `幕后`, `特典`, `featurette`, `extras`, etc.) by default.
- Settings for both behaviors.

## [0.3.0] - 2026-11-11

### Added

- Resource modes: 影视 / 剧集 / 音乐 / 软件·电子书 / 通用.
- Per-mode classification so music, software, ebooks, and mixed resources are not deleted by video-oriented rules.
- The preview shows the active mode.

## [0.2.3] - 2026-11-10

### Added

- Forced subtitle protection by default: large subtitles (`.sup`, `.pgs`), ad-named subtitles, subtitle archives, and subtitle-named `.txt` files are kept.
- "强制保留字幕" setting.

## [0.2.2] - 2026-11-10

### Added

- "按目录检查" button on unfinished tasks: force completion detection from the target-directory diff when 115's task status lags.
- Raw 115 status and percent on task cards.
- Cross-tab task synchronization through `GM_addValueChangeListener`.

### Changed

- Default polling interval: 2 minutes, with early checks at 30/90/180 seconds after a push.
- Long tasks back off to 5/15 minutes.
- Stronger leader-lock check for multi-tab polling.

## [0.2.1] - 2026-11-10

### Added

- Automatic switch to the task tab after a successful push.
- Early status checks after push.
- Task-title fallback shows `哈希 01bb…` instead of a raw 40-character info hash.

### Changed

- Faster organizer execution: shorter stability checks, batch gaps, and rename gaps.

## [0.2.0] - 2026-11-10

### Added

- Task queue with persistent state.
- Low-frequency task polling and result-folder detection (before/after diff).
- Organizer: name cleanup, junk classification, preview, batch delete, per-file rename, manual organize of any directory.
- Safety guards: largest-file protection, conservative mode, recycle bin, large-delete confirmation.

## [0.1.0] - 2026-11-10

### Added

- Tampermonkey userscript skeleton and settings.
- Magnet/ed2k detection from selection and clipboard.
- 115 sign/add-task client, directory picker, default directory.
- Serial request scheduler, hourly budget, push limits, `911`/`590075` handling.
