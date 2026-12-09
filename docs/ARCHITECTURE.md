# Architecture

This document describes the internal structure of `115-resource-helper.user.js` (v0.9.2). It is a single-file Tampermonkey userscript with no build step and no runtime dependencies.

## Data flow

```
selection / clipboard / panel input
        │
        ▼
Link.extract  ──►  UI.send
        │
        ├─ Queue.snapshot(target cid)        (1 APS list request)
        ├─ Pan115.getSign()                  (1 request)
        ├─ Pan115.addTask()                  (1 request)
        └─ Queue.add(task)                   (GM storage + early checks)
                    │
                    ▼
        Queue.poll (leader tab, 1.5/3/5/8/12/18s then 10 min)
                    │
                    ├─ Pan115.listTasks(page 1..3)
                    ├─ match by info hash / name
                    └─ completion:
                         task status done, or percentDone >= 100 + diff,
                         or "按目录检查"
                    │
                    ▼
        detect result (target folder before/after diff)
                    │
                    ▼
        Organizer.planFolder / planEntries
                    │
                    ▼
        UI preview (checkboxes, warnings)
                    │
                    ▼
        Organizer.apply
          ├─ delete junk in batches (recycle bin)
          ├─ rename files/subfolders one by one
          └─ rename result folder last
```

## Modules

| Module | Responsibility |
|---|---|
| `Store` | GM storage wrapper, defaults, settings migration |
| `Risk` | `911` / `590075` / login-expired state, cross-tab sync, probe after verification |
| `Scheduler` | Serial request queue, minimum gap, jitter, pause/block |
| `rawRequest` / `api` | `GM_xmlhttpRequest` wrapper, JSON parsing, risk detection |
| `Pan115` | Sign, offline add, task list, APS/webapi listing, path→cid, mkdir, rename, delete, move |
| `PanMenu` | 115 file-list context menu hook: row capture, folder id/name normalization, menu item injection (modern `button[data-menu-action]` and legacy `#js_float_content`), delegates to `UI.prepareManual` |
| `AliLink` | Aliyun share-link parsing (`share_id` + `?pwd=` / 「提取码: xxxx」), dedupe |
| `AliQueue` / `aliRequest` | Serial Aliyun request queue (260 ms gap), isolated from the 115 `Scheduler` |
| `Aliyun` | Aliyun token refresh, share token, share listing, server-side `/file/copy`, path→id, folder create, own-drive listing, per-file hash lookup, signed download URL + Range read |
| `P115` | 115 web rapid upload: `k_ec` / `sig` / `token` computation, AES-CBC body encryption, LZ4 response decompression, `status: 7` sign_check round trip |
| `Link` | Magnet/ed2k extraction, dedupe, trim, base32→hex |
| `Name` | Ad-token cleanup, bracket handling, subtitle/sample/extra name detection |
| `Organizer` | Scan, classify, build plan, apply plan, safety guards |
| `Queue` | Persistent task queue, polling, completion detection, leader lock |
| `UI` | Shadow-DOM panel, picker, task list, preview, toasts, risk modal |

## Storage keys (Tampermonkey GM storage, prefix `rh115.`)

| Key | Content |
|---|---|
| `defaultPath`, `defaultCid` | Current target directory |
| `dirUsage` | Usage stats for automatic common directories |
| `tasks` | Up to 30 task records, including plans for `ready` tasks |
| `risk` | Current risk state and last 911 time |
| `pollLock` | Leader-tab lease for polling |
| `resourceMode`, `minVideoMB`, `keepRatio`, `minAudioMB`, `keepImages`, `keepNfo`, `keepSubtitles`, `deleteSamples`, `keepExtras` | Organizer rules |
| `aliyunToken` | Aliyun `refresh_token` / `access_token` / `drive_id` / `expire_at` |
| `aliyunTargetPath`, `aliyunSplitFolder` | Aliyun save path and per-share subfolder toggle |
| `aliyunManifest`, `aliyunUploadResults` | Persisted hash manifest and rapid-upload results |
| `autoOrganize`, `pollMinutes`, `mode`, `pushGapMs` | Behavior settings |
| `favoritePaths`, `recentPaths` | Legacy; migrated into `dirUsage` |

## Request scheduling and risk control

- All 115 calls go through `Scheduler`, which enforces one in-flight request and a minimum gap (1.2s ± jitter in standard mode, 2.5s in low mode, 3s in manual mode).
- Push spacing is 10 seconds by default.
- After a push, the tab that pushed takes the polling lock and checks 8 times in the first 9 seconds (0.7/1.5/2.5/3.6/4.8/6/7.5/9s), then at 15/25/40/60 seconds; if the task is still not done, polling drops to every 10 minutes.
- Fast checks keep running while the tab is hidden; slow polling still requires a visible leader tab. Returning to the tab forces a check immediately.
- `911` blocks the scheduler and opens a modal; the user verifies on 115, then `Risk.probe()` checks the sign endpoint. A 10-minute cooldown follows.
- `590075` pauses for 60 seconds.
- A leader tab owns `pollLock`; other tabs sync tasks through `GM_addValueChangeListener`.

## 115 context menu

```
contextmenu (capture)  → remember the row under the cursor
interval 500ms         → if a 115 menu is open and no item yet:
                           normalize row → folder id + name
                           insert "整理此目录" after an anchor item
click                  → close menu → UI.prepareManual(cid, name)
```

Rows live in `document` or in same-origin `iframe[rel="wangpan"]` / `iframe[src*="115.com"]`; both
are scanned. Modern menus use `button[data-menu-action="move|open|rename"]`; the legacy menu uses
`#js_float_content` with `li[val="open_dir"]`. Only folder rows get the item, and the organize flow
still goes through the preview, so nothing is deleted without confirmation.

## Aliyun share transfer (phase 1)

```
share link text
      │
      ▼
AliLink.extract           share_id + pwd per line
      │
      ▼
Aliyun.getShareToken      POST /v2/share_link/get_share_token
Aliyun.listShare          POST /adrive/v3/file/list  (x-share-token)
      │
      ▼  user ticks items
Aliyun.ensurePath         get_by_path → createWithFolders
Aliyun.copyFiles          POST /v2/batch  → /file/copy   (server side, 0 traffic)
      │
      ▼
Aliyun.collectManifest    recursive own-drive listing, content_hash = SHA1
      │
      ▼
"name<TAB>size<TAB>sha1" manifest (used by 115 rapid-upload later)
```

Phase 2 continues from the manifest:

```
manifest (relPath / size / sha1 / Aliyun file_id)
      │
      ▼  三阶段推送（aliPush115）
阶段1  Pan115.ensureSubPath(relPath)   在 115 目标目录下复用/创建子文件夹
       P115.initUpload(file, cid)      串行（P115Queue，350ms）
       ├─ status 2 → 秒传成功（0 上行）
       ├─ status 7 → 记下 sign_key / sign_check
       └─ status 1 → 未命中，需要真实上传
阶段2  Aliyun.rangeSha1               按 sign_check Range 读源文件字节，最多 6 并发
阶段3  P115.initUpload(..., sign_val) 串行提交，status 2 即成功
```

115 侧要求：库里已存在的文件必须在表单里带 `preid` / `quickid`，否则 `status: 4 / sig invalid`；
`status: 7` 的 `statusmsg` 也是 `sig invalid`（那是 sign_check 挑战），不能当签名错误重试。
`t` / `sig` / `token` / `k_ec` 在拿到发送许可之后才计算，避免签名过期。

The crypto constants are the precomputed fixed key pair from `p115client/p115cipher`, so no P-224
arithmetic is needed in the browser. `crypto.subtle` supplies SHA-1 and AES-CBC; MD5, CRC32, PKCS7
and LZ4 block decompression are implemented in plain JS inside `P115`.

Aliyun calls never touch the 115 `Scheduler`: a 115 `911` must not block the Aliyun side, and Aliyun
has no risk state of its own. `AliQueue` handles them with up to 6 concurrent requests and an 80 ms start gap instead.

The Aliyun token is captured from the logged-in page (`localStorage.token`) when the script runs on
`*.aliyundrive.com` / `*.alipan.com`, or via the Tampermonkey menu command. It is refreshed through
`auth.aliyundrive.com/v2/account/token` 60 s before expiry and the rotated `refresh_token` is written back.

## Organizer plan

A plan is a plain object:

```js
{
  kind: 'folder' | 'flat',
  mode: 'movie' | 'series' | 'music' | 'software' | 'generic',
  rootId, rootName, targetCid,
  folderRename: { fileId, oldName, newName, changed } | null,
  renames: [{ fileId, oldName, newName, changed, isFolder? }],
  junk: [{ id, name, size, isFolder, reason }],
  keeps: [...],
  stats: { files, keep, junk, totalBytes, junkBytes, keepBytes, rename },
  warnings: [{ code, text }],
  safe: boolean,
  wrap: { parentCid, name, ids[] } | null,  // flat results only
}
```

`Organizer.apply` deletes junk in batches of 20 files / 10 folders, falls back to per-item deletion on batch failure, then (for flat results) creates the `wrap` folder and moves the surviving files into it, renames files/subfolders one by one, and renames the result folder last. Deletions go to the 115 recycle bin.

## Safety model

- Preview is the default; auto-organize is opt-in.
- Subtitles are kept by default (including large PGS `.sup` and ad-named subtitles).
- The largest video/file is always kept; non-video resources use conservative mode.
- A plan with more than 50% of bytes or more than 100 items to delete requires a second confirmation; auto mode skips it.
- Rename/delete failures are recorded per item; the task summary shows counts.

## Testing

- `test/core.test.js` exercises pure functions: link parsing, name cleanup, classification, plans, modes, subtitle protection.
- `test/ui.html` stubs GM APIs and renders the panel, picker, task filters, the preview, and the Aliyun tab (`?view=ali`) for visual checks.
- CI runs syntax checking and pure-function tests on Node 22.
