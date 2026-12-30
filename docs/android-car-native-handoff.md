# Folia 车机版优化交接文档

> 文档更新时间：2026-12-30
> 适用仓库：`D:/MyProjects/folia-android-car`（车机独立仓库；投影仪/TV 仓库是 `D:/MyProjects/folia-android`，两者不要混用）
> 当前任务分支：`codex/car-recovery`
> 当前任务工作树：`C:/Users/63054/.codex/worktrees/car-recovery/folia-android-car`
> 当前分支状态：已推送至 `origin/codex/car-recovery`；**未合并到 `main`、未创建 PR、未打正式 Release、未发布任何安装包**。

---

## 1. 一页速览：接手的人先看这里

本轮用户的要求是「继续完成剩余优化」，并延续此前的约束：**按方案逐项推进，逐项测试通过后再做下一项**；中途用户明确要求「给我个交接文档」，随后又补充「可以先把当前任务完成，交接文档要非常详细」。因此本轮收尾时：

1. 完成了原方案第三阶段的两个车机专属功能：**极简驾驶模式**、**自动日夜/夜间/纯黑模式**。
2. 日夜模式完整走完两轮独立子代理审查（第二轮最初因子代理模型额度耗尽失败，换用 `group/free` 模型后补审通过，结论为「未发现新的中、高严重度问题」）。
3. 把任务分支与最新远端主线 `origin/main`（`d9fbbac19`，版本 `0.7.27-android.464`）完成了合并，解决了 `src/car/CarPlayer.tsx` 与 `src/tv/TvApp.tsx` 两处内容冲突，并处理了主线新增的 **dock-meta 底栏歌名布局**、**每小时自动检查更新弹窗** 与本分支驾驶模式/日夜模式/原生播放之间的兼容问题。
4. 合并后的最终代码已重新跑过全部自动化测试、原生仪器测试（含损坏音频回退）以及 Android 15 模拟器真机端到端验证，全部通过。
5. 按用户最新指令，**交接文档完成后即停止继续开发下一项（车机系统深度适配）**，除非用户再次明确授权。

### 1.1 提交历史（`codex/car-recovery` 自原生播放以来的关键提交）

| 提交哈希 | 类型 | 内容 |
| --- | --- | --- |
| `9d7330817` | fix(car) | 按曲目和队列位置恢复播放断点并保持暂停 |
| `c80df51e7` | fix(car) | 断流后按播放意愿恢复，限制重试并取消过期请求 |
| `6b4b74c03` | feat(car) | 区分播放失败原因并支持可取消的限次跳过 |
| `8474f2402` | perf(car) | 减少车机冷启动的阻塞脚本请求 |
| `fa442a418` | feat(car) | 原生播放本地曲目并保留 WebView 回退（上一轮已交付） |
| `25329b018` | merge | 合并主线 `96d21bed1`（WebView/Service Worker 旧缓存修复）并复测 |
| `322f66603` | feat(car) | 增加保留播放状态的极简驾驶模式（两轮独立审查通过） |
| `39cd80565` | feat(car) | 增加日夜模式及定时和跟随系统切换（两轮独立审查通过） |
| `555e5a7bf` | merge | 合入主线 `0.7.27-android.464` 并适配驾驶与日夜模式（合并后全量验收通过） |

### 1.2 必须知道的边界

- **不要把 `codex/car-recovery` 直接当成已发布版本**。车机正式版门禁要求签名与方程豹 5 实车/OEM 媒体集成验证；目前**方程豹 5 实车一次都没测过**，所有验收都在浏览器（Playwright）和 Android 15 模拟器上完成。
- **当前 ADB 连接着两台设备**：
  - `192.168.1.47:5555`：S621 投影仪（Android TV），**不要**往上面安装车机 APK 或跑损坏音频仪器测试。
  - `emulator-5582`：本机 Android 15 隔离模拟器（AVD 名 `CarResumeQA`），本轮原生、损坏音频、驾驶模式、日夜模式实测都在它上面完成。
- **不要动其他对话的工作树/分支**：主工作区 `D:/MyProjects/folia-android-car`（`main`）、`car-theme-polish`、`car-ui-update-fix` 都不属于本任务。
- **Git 操作边界**：用户只说了「提交推送」，从未说「合并到 main」。按 AGENTS.md 第 16 节，不要自行合入 `main`、开 PR 或发版。

---

## 2. 整体方案进度对照表

最初方案分为七个阶段。当前完成情况如下：

| 阶段 | 原计划内容 | 当前状态 | 说明 |
| --- | --- | --- | --- |
| 第一阶段 | 精确断点续播、弱网重试、播放异常恢复 | **代码与自动化/模拟器验收完成** | 提交 `9d7330817`、`c80df51e7`、`6b4b74c03` |
| 第一阶段附加 | 冷启动脚本阻塞优化 | **完成** | 提交 `8474f2402` |
| 第二阶段 | 原生播放引擎（Media3）、音频焦点、后台播放 | **本地音源完成；实车未验** | 提交 `fa442a418`；在线音源和 Blob 仍走 WebView（有意保留的架构边界） |
| 第三阶段 A | 极简驾驶模式 | **完成** | 提交 `322f66603`，已合入最新主线并复测 |
| 第三阶段 B | 自动日间/夜间模式 | **完成** | 提交 `39cd80565`，已合入最新主线并复测 |
| 第三阶段 C | 车机系统深度适配 | **未开始**（下一项） | 需要先做哪些可离线做、哪些必须方程豹 5 实车，见第 10 节 |
| 第四阶段 | 音质设置、均衡器、播放队列管理、歌词设置 | **未开始** | 见第 10 节建议拆解与验收点 |
| 第五～七阶段 | U 盘与曲库分类、搜索增强、首页自定义、性能自适应、遥控/社交等 | **未开始** | 按需排期 |

---

## 3. 第一阶段：播放稳定性细节（已完成）

### 3.1 精确断点续播

- **代码入口**：`src/car/carPlaybackPosition.ts`、`src/tv/hooks/useTvAudioTransport.ts`、`src/car/carNativeAudio.ts`。
- **行为**：
  - 持久化键 `folia_car_playback_position`，记录当前曲目稳定 key、队列索引 `index` 和秒数 `seconds`。
  - 启动后恢复上次曲目、队列顺序和播放进度，但**保持暂停状态**，等待用户主动按播放；用户主动暂停后重启不会自动响。
  - 切歌、进度变化、退出/隐藏页面时会节流写入进度；拖动进度条后立即落盘。
- **测试覆盖**：`test/ui/carCockpit.spec.ts` 中 `car restores paused audio at the saved queue position only`（播放 → 切到《日落公路》→ 暂停在 16.5s → 重载验证曲目、暂停和 16.5s 进度 → 拖进度到 10s → 重载验证 10s 续播 → 切歌验证进度清零）。

### 3.2 弱网、断流与失败原因区分

- **代码入口**：`src/car/carNetworkRecovery.ts`、`src/car/carFailureSkip.ts`、`src/car/carPlaybackNotice.ts`。
- **行为**：
  - 网络断开导致的播放中断只在用户仍有播放意愿时重连恢复；**用户在断网期间按过暂停，联网后保持暂停**（有专门浏览器测试）。
  - 重连有次数上限并带退避，切歌/暂停会取消旧的 pending 请求，防止过期请求抢占新曲目。
  - 区分失败原因：网络不可达（`unreachable`）、需要登录/会员限制（带 `signedOut` facts）、本地文件不可用（`local-file-unavailable`）、音源解码/数据损坏（如非法音频数据）。
  - 可取消的限次自动跳过：连续跳过达到上限即停住并保留当前歌曲和提示；未登录类错误不盲目跳过整页队列；用户按暂停立即取消倒计时跳过。

### 3.3 冷启动优化

- 提交 `8474f2402` 减少 `car.html` 冷启动时的阻塞脚本请求；与主线后续「扁平化 cascade layers 兼容 Chromium 83」「清除 Service Worker 旧缓存」等改动已在合并中兼容。

---

## 4. 第二阶段：原生播放架构与回退机制（已完成本地部分）

### 4.1 架构与职责划分

```text
车机前端（useTvAudioTransport / carNativeAudio）
  ├─ 本地曲目且 URL 为应用回环 HTTP 服务（127.0.0.1 / localhost 本地曲库服务）：
  │    └─ 通过 Capacitor FoliaNative 插件交给原生层
  │         └─ FoliaPlaybackService（前台服务 + MediaSession + 通知 + 小组件状态）
  │              └─ CarAudioEngine（ExoPlayer / Media3 1.8.0，持有音频焦点与 noisy 处理）
  │    └─ 原生失败 / 解码错误 / 服务不可用 → 释放原生请求 → WebView HTMLAudioElement 接管
  └─ 在线曲目、Blob 地址：直接由 WebView HTMLAudioElement 播放（原生桥提供媒体会话转发）
```

### 4.2 关键代码入口

| 文件 | 职责与重要实现点 |
| --- | --- |
| `android/app/src/main/java/top/izuna/foliamajor/CarAudioEngine.java` | Media3 `ExoPlayer` 封装：设置 `USAGE_MEDIA` / `AUDIO_CONTENT_TYPE_MUSIC`、`handleAudioBecomingNoisy=true`、自动管理音频焦点；`load(uri, trackId, positionMs, play)` 先 `pause()` 再换源 `prepare()`，避免旧歌继续出声；`seekTo` 按 duration 夹取；`reset()` 清空 media item |
| `android/app/src/main/java/top/izuna/foliamajor/FoliaPlaybackService.java` | 前台媒体服务、`MediaBrowserService`、媒体会话回调（play/pause/skip/seek/queue 选择）、通知、封面、歌词/播放状态同步、小组件状态；处理媒体会话和外部按键 |
| `android/app/src/main/java/top/izuna/foliamajor/FoliaNativePlugin.java` | Capacitor `FoliaNative` 桥：本地音源 URL 交接给原生播放、按 `requestId` 隔离控制命令（避免切歌后旧请求控制新播放器）、状态快照回传；**已修复 WebView 渲染进程退出后，排队的 HTTP 请求到达已关闭执行器导致进程崩溃的问题**（桥接层现在拒绝这类迟到请求） |
| `android/app/src/main/java/top/izuna/foliamajor/MainActivity.java` | WebView 生命周期、渲染进程退出时释放原生播放器、桥接请求转发 |
| `src/car/carNativeAudio.ts` | 判断音源是否可原生接管、发起接管、维护原生状态快照、切歌/暂停时撤销异步接管请求、原生报错时携带最新进度与播放意图回退 WebView、把原生播放计入最近播放记录 |
| `src/tv/hooks/useTvAudioTransport.ts` | 统一协调原生播放与 WebView `<audio>`，对外暴露统一的 `TvPlayerModel`（`currentTime` MotionValue、`status`、`nativePlayPending`、`recovering` 等） |
| `android/app/src/androidTest/java/top/izuna/foliamajor/CarAudioEngineTest.java` | 4 项仪器测试：加载/定位/切歌替换、短暂音频焦点中断恢复（用户暂停不恢复）、前台服务后台播放与系统媒体会话控制、损坏音频报错与替换 |

### 4.3 原生播放的已知边界（不是 bug，是设计取舍）

- 用户在多任务里**划掉任务卡片**会结束当前前台播放服务；进程被系统杀掉后，重新打开按断点恢复并等待用户继续播放。
- 原生接管只覆盖应用回环 HTTP 提供的本地文件。在线歌曲仍由 WebView 解码，因此**在线歌曲在极端后台限制下的存活率仍依赖 WebView 不被冻结**。后续若要做「在线歌曲全面 Media3 化」需额外评估签名 URL、Cookie/Header 透传与授权合规，本轮未纳入。
- 若原生和 WebView 都无法解码（例如完全损坏的文件），走第 3 节的错误提示与限次跳过策略。

---

## 5. 第三阶段 A：极简驾驶模式（`322f66603`）

### 5.1 交互规格

- **入口**：播放页顶部左上角返回按钮右侧的「驾驶模式」开关按钮（带小汽车图标，`data-tv-focus-key="car-driving-toggle"`，`aria-pressed` 表示当前状态）。
- **默认状态**：默认关闭。驾驶模式是 `CarPlayer` 组件内的本地 `useState(false)`，离开播放页（组件卸载）后重新进入会回到原主题，不写入 localStorage，不污染用户主题设置。
- **模式内布局**（`src/car/CarDrivingStage.tsx` + `src/car/carDriving.css`）：
  - 左侧：大封面（`32vh` 见方）。有歌词时封面是按钮 `car-driving-lyrics`，点击可显示/隐藏当前单行歌词；无歌词时渲染普通 `div`，避免出现不可用的假按钮。
  - 右侧：大号单行歌名（`clamp(24px, min(4.3vw, 6.9vh), 66px)`）、歌手名、单行当前歌词（`clamp(22px, min(3.8vw, 6.2vh), 58px)`）以及播放状态/错误提示（`role="status"`）。
  - 底部：复用原 `TvControlDock`（进度条可拖动、上一首/播放暂停/下一首、收藏、队列）。驾驶模式隐藏主题/特效按钮（`onOpenEffects={driving ? undefined : onOpenEffects}`）、关闭 `photonWave` 和 `capsuleTransport`、放大播放键（`--car-player-transport-height: clamp(64px, 14vh, 148px)`），所有可点控件短边 ≥ 48px（测试断言 ≥ 48px）。
  - 背景：深色纯色/低干扰背景 `#10151e`，不走流光/影院背景图，降低 GPU 开销。
- **状态连续性**：`CarDrivingStage` 与 `CarThemedStage` 共用父组件传入的同一个 `player`（`TvPlayerModel`）、同一个 `TvControlDock` 和同一个 `useTvSongLike`。切换布局不会重建播放器、不会重置 `currentIndex`、不会改变播放或暂停意图。播放页入场动画 `useCarPlayerEntrance` 放在常驻的 `CarPlayer` 上（用外层的 `artRef`/`copyRef` 引用，切回原主题时子元素重新挂载，但入场动画不会在切换布局时重播）。
- **触控手势**：左右滑动舞台区域切歌（复用 `resolveTvTouchGesture`，横向位移 ≥ 72px 且主导方向明显时判定），左右滑与点击通过 `moved` ref 区分，避免滑完触发封面点击切换歌词。

### 5.2 方向键（D-pad）与焦点系统改动（重点，后续改动要小心）

驾驶模式开发中发现：原有车机播放页在无 overlay 时，焦点活动层是 `controls`，而 `controls` 根节点只是底部 `section#tv-layer-controls`，导致**顶部返回按钮和新增的模式开关根本无法通过方向键聚焦**。

为此做了以下结构性调整（涉及共享文件，合并和后续开发都要理解）：

1. `src/car/CarPlayer.tsx` 外层根节点：
   - `id="tv-layer-player"` 保持不变（大量 CSS/测试用它定位）。
   - `data-tv-layer="controls"` 并带 `data-tv-car-controls` 属性（不再标成 `player`，这样车机播放页所有方向键目标都属于 `controls` 焦点层）。
   - 顶部容器 `.car-player-topbar` 带 `data-tv-fixed-focus`、`data-tv-focus-group="car-player-header"`、`data-tv-focus-axis="horizontal"`，保证返回键与驾驶模式开关之间左右导航是水平组内移动，不会跳到封面再卡住。
2. `src/tv/input/focusDom.ts`：
   - 新增 `getTvFocusLayerRoot(layer)`：当 `layer === 'controls'` 时，从 `document.getElementById('tv-layer-controls')`（底栏 `section`）向上找 `closest('[data-tv-car-controls]')`，找到则把外层 `CarPlayer` 根节点作为 `controls` 焦点层根节点；找不到（例如 TV 端非车机）则退回 `section` 本身，**不影响 TV 版**。
   - `getTvFocusableElements(layer)` 改用 `getTvFocusLayerRoot(layer)`，所以车机 `controls` 层的候选包括顶部按钮、封面（若可点）和底栏按钮，且过滤掉 `!element.closest('[inert]')`。
   - `getActiveTvFocusElement()` 增加 `!active.closest('[inert]')` 检查。**原因**：旧车机 WebView（Chromium 83）不实现 `inert` 的原生行为，队列面板关闭后有 260ms 退场动画仍留在 DOM 中，只靠 `inert` 和 `aria-hidden` 标记；不过滤 `inert` 时，确认键可能对正在退场的队列项执行 `.click()` 误切歌。
3. `src/tv/hooks/useTvFocus.ts`：
   - `isElementInLayer` 改用 `getTvFocusLayerRoot(layer)?.contains(element)` 判断归属（不再只看 `closest('#tv-layer-xxx')`，因为车机播放页的顶部按钮在 `#tv-layer-controls` 外面但在 `data-tv-car-controls` 里面）。
   - 焦点层的 `MutationObserver` 监听属性列表，在带 `data-tv-car-controls` 的根节点上去掉 `style`（只保留 `aria-disabled`、`disabled`、`hidden`、`inert`）。**原因**：车机逐字歌词和进度条会通过内联 CSS 变量 `--car-lyric-progress` 以约 30 次/秒的频率改 `style`，如果监听 `style` 会让焦点观察器每帧调度焦点检查，在低配车机上造成无意义的 CPU 开销。
   - 普通弹窗/主题面板（如 `car-dock-*` 选项）关闭后，`memoryRef` 能正确记住 `controls` 层最后聚焦的按钮（例如 `controls-effects`），焦点恢复到打开面板的按钮，而不是掉回播放键。

### 5.3 驾驶模式独立审查记录（已完成闭环）

- **第一轮**（独立子代理只读审查 `25329b018` 基点改动）提出 4 项中等严重度问题：
  1. 进入驾驶模式后方向键无法从封面/进度条回到模式开关 → **成立，已修**（顶部水平组 + `controls` 根扩大到整个播放页），并在 Playwright 用例中加入从 `controls-play` 用方向键找回开关按 Enter 退出的测试。
  2. Chromium 83 下关闭队列后的退场动画期内按确认仍可能切歌 → **成立，已修**（`getActiveTvFocusElement` 排除 `[inert]`），并补了队列中聚焦曲目按 Escape 后立即按确认的测试。
  3. 主题面板关闭后焦点掉到播放键 → **成立，已修**（统一 `getTvFocusLayerRoot` 归属判断与 `controls` 记忆），并补了打开主题面板按 Escape 后 `controls-effects` 重新获得焦点的测试。
  4. 歌词填充 `style` 变化导致焦点观察器频繁调度 → **成立，已修**（车机播放层忽略 `style` 变更）。
- **第二轮**（新的独立子代理）提出 1 项中等问题：
  - `cinemaFull`（全屏影院）主题右上角本身有 `.tv-control-utilities`（队列、主题按钮，`z-index: 4`），与右上角「驾驶模式」开关重叠 → **成立，已修**（`.car-themed-player[data-car-dock="cinemaFull"] .car-driving-toggle` 加左边距移到返回键右侧），并在浏览器用例中切入 `cinemaFull` 实际点击 `car-driving-toggle` 验证可切换。
  - 修复后重跑类型、lint、261 项单测、10 项浏览器测试、6 项 JVM 单测、4 项仪器测试和模拟器实测，全部通过。

---

## 6. 第三阶段 B：日夜模式（`39cd80565` + 合并后日间样式补强）

### 6.1 模式与入口

- 入口：`src/car/CarPlayerThemeOverlay.tsx`（车机「设置 → 主题设置」或播放页底栏「主题设置」打开的同一个面板）。
- 选项（`CAR_LIGHTING_MODES`）：`preset`（原主题，默认）、`day`（日间）、`night`（夜间）、`system`（跟随系统）、`schedule`（定时切换）、`black`（纯黑）。
- `preset` 表示完全不施加额外亮度/配色覆盖，保留原有六款主题预设（黑胶、暖色封面、紫色大字歌词、液态流光、沉浸影院、胶片宽银幕）本来的暗色外观。
- 当 `data-car-lighting` 为 `day`、`night` 或 `black` 时，会关闭紫色歌词主题的光子波浪画布（`photonWave={false}`），减少光效干扰并避免浅底上出现浅色波形。

### 6.2 数据模型、持久化与备份兼容

代码入口：`src/types/carPlayerLook.ts`、`src/stores/useCarPlayerSettingsStore.ts`（未改动 store 结构本身）、`src/utils/appearanceCodec.ts`、`src/utils/appearanceImportPlan.ts`、`src/components/modal/settings/pages/storage/visualConfigTransfer.ts`。

- 存储键沿用已发布的 `folia_car_player_look`（`dev/dedicatus/storageKeys.mjs` 已登记，无需也不应新增键），JSON 结构为 `CarPlayerLook`：

```ts
type CarPlayerLook = {
    dock: CarPlayerPreset;            // 必填，原六款预设之一
    color?: CarPlayerColor;           // 可选，preset/sand/rose/ice/violet
    lighting?: CarLightingMode;       // 可选，preset 时不写入该字段（undefined）
    dayStart?: string;                // 可选，'HH:mm'，默认 '07:00'
    nightStart?: string;              // 可选，'HH:mm'，默认 '19:00'
};
```

- `parseCarPlayerLook` 负责严格校验：
  - `dock` 兼容历史别名 `'glass' → 'warmCover'`、`'frameless' → 'vinyl'`。
  - 非法 `lighting` 忽略（视为原主题）；`dayStart`/`nightStart` 用正则 `/^(?:[01]\d|2[0-3]):[0-5]\d$/` 校验，非法值丢弃。
  - 旧用户升级后 localStorage 里没有 `lighting` 字段，`lighting` 为 `undefined` → 界面显示选中「原主题」，行为与升级前完全一致。
  - 已有测试（`test/unit/tv/carPlayerLook.test.ts`）和 `storeContract.test.ts` 均通过。
- **外观配置导入导出**：`visualConfigTransfer.ts` 的 `buildCurrentConfig`、`planConfigImport`、`applyImportedConfig` 和 `appearanceCodec.ts` 的 `carlk` 短码字段原本就处理 `carPlayerLook`，因此新增的 `lighting`/`dayStart`/`nightStart` 自动随 JSON 和短码一起导出导入。同时在 `planConfigImport` 里对当前 store 的 look 也过一遍 `parseCarPlayerLook` 规范化（去掉默认值字段，保证两边结构一致）。
- **为什么 `appearanceImportPlan.ts` 对 `carPlayerLook` 特判为整体比较**：
  - `diffLeaves` 只遍历 `to`（备份里的对象）的键。如果备份保存的是「原主题」`{ dock: 'vinyl' }`（没有 `lighting` 键），而当前设置是 `{ dock: 'vinyl', lighting: 'night' }`，逐叶子比较会误判为「完全相同、无需导入」。
  - 实际上 `applyImportedConfig` 的 `setCarPlayerLook(safeLook)` 是**整体替换** `carPlayerLook`。因此在 `appearanceImportPlan.ts` 的普通对象分支中把 `carPlayerLook` 排除在 `diffLeaves` 之外，改用 `isSameValue(incoming[key], current[key])` 做规范化后的整体深比较。这样同布局下恢复「原主题」备份能正确显示为变更项并覆盖夜间设置；导入后再次比较则显示「无变更」。有专门的单元测试 `restores the original display from a backup with the same layout` 覆盖此路径。

### 6.3 日夜解析、系统联动与定时器

代码入口：`src/car/carLighting.ts`（纯函数，可单测）与 `src/car/useCarLighting.ts`（React Hook）。

- `resolveCarLighting(look, systemLight, localTime)`：
  - `system`：`systemLight === true` 返回 `'day'`，`false` 返回 `'night'`，`null`（无偏好）返回 `undefined`（保持原主题）。
  - `schedule`：比较 `localTime`（本地时间 `'HH:mm'` 字符串字典序）与 `dayStart`（默认 `'07:00'`）、`nightStart`（默认 `'19:00'`）：
    - `dayStart <= nightStart`（普通日内区间）：`dayStart <= t < nightStart` 为日间，其余为夜间。
    - `dayStart > nightStart`（跨午夜区间，如 `21:00`～`04:00`）：`t >= dayStart || t < nightStart` 为日间，其余为夜间。
    - `dayStart === nightStart`：按 `dayStart <= nightStart` 分支，区间长度为零 → 全天夜间（确定性规则，有单测）。
- `useCarLighting(enabled, look)`（在 `TvApp.tsx` 中以 `useCarLighting(isCar, carLook)` 调用，只有车机入口生效，TV 和手机版完全不受影响）：
  - **跟随系统**：同时监听 `(prefers-color-scheme: light)` 和 `(prefers-color-scheme: dark)` 两个 `MediaQueryList` 的 `change` 事件（卸载时移除监听）。两个都不匹配时（如部分 Chromium 83 WebView 未开启强制变暗时返回 `no-preference`）把 `systemLight` 置为 `null`，不盲目判成夜间。初始 `systemLight` 也是 `null`，在 effect 里同步读取后立即更新。
  - **定时切换**：用 `window.setTimeout` 对齐到下一分钟整点（`60_000 - Date.now() % 60_000`）自递归调度，触发后重新计算当前 `HH:mm` 字符串；同时监听 `document.visibilitychange` 和 `window.focus` 立即刷新（车机息屏/切后台后回来能马上按正确时间切换）。离开 `schedule` 模式或组件卸载时清理定时器和事件监听。
  - 计算结果写到 `.tv-app` 根节点的 `data-car-lighting` 属性（值为 `day`/`night`/`black` 或属性缺省）。

### 6.4 定时表单与遥控调时

- 选中「定时切换」时展开两行时间设置（`dayStart` / `nightStart`）。
- 每行结构为：`<label>` + `‹` 按钮（`car-lighting-dayStart-earlier`）+ `<input type="time">` + `›` 按钮（`car-lighting-dayStart-later`）。
- **为什么不用 `<input type="time">` 的方向键直接调值**：项目 `useTvRemote.ts` 对带 `data-tv-remote-input="true"` 的输入框会把上下方向键交给焦点导航并 `preventDefault()`，导致遥控器无法触发浏览器原生的时/分上下增减。改成给时间框两侧放普通按钮后，按钮是普通 `data-tv-focusable="true"` 控件，**方向键移动焦点 + 按确认键（Enter/OK）每次提前/推迟 15 分钟**即可用遥控器完整调时；触屏用户也仍可点时间框弹系统时间选择器或输入时间（`adjustCarLightingTime` 自动对 0～1439 分钟取模处理跨午夜回绕）。
- 布局使用 CSS Grid + `grid-gap`（`grid-template-columns: repeat(auto-fit, minmax(190px, 1fr))`），**不依赖 flex `gap`**（Chromium 83 不支持 flex `gap`，项目规则也提醒这一点）。

### 6.5 配色与可读性（含合并主线后的补强）

代码入口：`src/car/carLighting.css`、`src/car/carPlayer.css`（把未唱歌词渐变色抽成变量 `--car-lyric-unsung`）。

- **日间（`day`）**：
  - 背景 `#f2f6fa`（`rgb(242, 246, 250)`）/ `#e7edf3`，文字主色 `--car-ink: #172636`（`rgb(23, 38, 54)`）、次要文字 `--car-muted: #435869`、强调色 `--car-accent: #244c70`。
  - `--car-lyric-unsung` 设为 `#556777`（`rgb(85, 103, 119)`），避免原版浅色 `rgba(245,241,235,0.42)` 渐变在浅底上几乎看不见（对比度曾只有约 1.02:1）。已唱歌词部分仍保留 `--car-accent` 进度渐变填充。
  - 侧栏、面板背景改为浅色 `#ffffff`，`color-scheme: light` 让原生 `<input type="time">` 控件也呈浅色。
  - 驾驶模式开关、主播放键改为深蓝底白字/白底深色字；主题选择面板里未选中的选项背景由硬编码白色半透明改为 `var(--apple-fill)`，避免浅底白块看不见边界。
  - **与主线 dock-meta 布局合并后的额外修正（`555e5a7bf` 中处理）**：
    - 主线 `fd9549033` 把 `vinyl`、`warmCover`、`violetLyrics`、`filmWidescreen` 四款主题的歌名移到了底栏 `.tv-control-main > .tv-control-song strong`（以及 `filmWidescreen` 专门硬编码了 `color: #fff8ea`）。日间模式如果只是改 `h1.car-player-title` 的颜色，宽银幕底栏就会出现「浅米色字配浅灰底」（实测读到 `rgb(255, 248, 234)`）。
    - 因此在 `carLighting.css` 补了针对 `.tv-app.is-car[data-car-lighting="day"]` 的高优先级规则：
      - `.tv-control-main > .tv-control-song strong` 和 `.car-lyric-line` 统一强制 `color: var(--car-ink) !important; text-shadow: none !important`；
      - `.tv-control-main > .tv-control-song small` 强制 `var(--car-muted) !important`；
      - `cinemaFull` 和 `filmWidescreen` 本身不用渐变的 `car-theme-current` 额外设置 `-webkit-text-fill-color: var(--car-ink) !important`（其他主题的 `car-theme-current` 保留逐字渐变填充，不覆盖 `-webkit-text-fill-color`）；
      - `filmWidescreen` 底栏 `> .tv-control-dock` 背景强制为浅色 `var(--car-deep)`。
- **夜间（`night`）**：
  - 深背景 `#0f141d`/`#090c11`，主文字 `#d7dce6`（`rgb(215, 220, 230)`），柔和强调色 `#d1bba7`，封面图 `brightness(.62)` 降低夜间刺眼程度。
- **纯黑（`black`）**：
  - `--apple-canvas`、`--car-bg`、`--car-deep` 均为 `#000`，播放器、侧栏背景强制 `#000`，隐藏 `.car-player-backdrop` 背景封面图，歌词和必要控件保留可读亮度，适合夜间开车减少视觉干扰。

### 6.6 日夜模式独立审查记录（已完成闭环）

- **第一轮**（独立只读子代理）提出 4 项中等 + 1 项低严重度问题：
  1. 原主题备份无法覆盖夜间设置（同布局误判未变化）→ **成立，已修**（整体比较 + 恢复单测）。
  2. Chromium 83 WebView 的 `no-preference` 被当成夜间 → **成立，已修**（同时监听 `light`/`dark`，都不匹配返回 `null` → 保持原主题）。
  3. 时间框上下键被遥控焦点系统拦截，无法调时 → **成立，已修**（新增 ±15 分钟按钮 + 浏览器测试验证按钮按 Enter 从 `07:00` 变为 `07:15`）。
  4. 日间模式部分歌名（宽银幕）、底栏按钮、未唱歌词对比度过低 → **成立，已修**（日间配色覆盖 + 未唱歌词变量化 + 浏览器 `toHaveCSS` 断言验证 `rgb(23, 38, 54)`、`rgb(231, 237, 243)`、`rgb(85, 103, 119)`）。
  5. 低：时间表单 flex `gap` 在 Chromium 83 丢失间距 → **已顺手修复**（改 CSS Grid `grid-gap`）。
- **第二轮**：
  - 首次派出的两个子代理（默认模型 `gpt-6.2-sol`）分别因 `usage cap reached`（5 小时窗口额度上限）和 `Quota exceeded` 报错，未产出审查意见。
  - 随后改用 `group/free` 模型启动新的只读独立子代理，审查固定提交区间 `322f66603..39cd80565`。
  - **第二轮最终结论：「未发现新的中、高严重度问题。」** 子代理确认第一轮四项修复均未复现原症状，并核对了配置编解码与导入计划、定时与跨午夜边界、监听与 CSS 释放、主题叠加及 i18n 同步（en / zh-CN / in / vi 四份语言文件全部补齐，繁体中文由构建脚本自动转换）。

---

## 7. 合并最新主线 `origin/main`（`d9fbbac19`）详情

### 7.1 主线在此期间新增了什么

任务分支最初从 `96d21bed1`（`0.7.27-android.462`）同步过一次（`25329b018`），之后主线又推进了两个 PR：

1. `fd9549033`（PR #13，`0.7.27-android.463`）：优化四款播放主题（`vinyl`、`warmCover`、`violetLyrics`、`filmWidescreen`）的底栏布局与歌词字号：
   - 新增 `hasDockMetaLayout` 概念：这四款主题不再在舞台右侧重复显示 `h1.car-player-title` 歌名块，而是把歌名/歌手放进底栏左侧的 `.tv-control-song`（`strong` + `small`），并用 `data-car-dock-meta` 属性开启对应 CSS 网格布局。
   - `TvControlDock.tsx` 新增 `capsuleTransport?: boolean` 属性：为 `true` 时把「喜欢（Heart）」按钮放进中间 `tv-control-transport` 胶囊组里（在下一首按钮后面），为 `false` 时放在左侧独立位置。
   - `liquidMesh` 和 `cinemaFull` 不属于 `hasDockMetaLayout`（保留各自原有的标题/全屏布局方式，`cinemaFull` 也是胶囊底栏）。
2. `d9fbbac19`（PR #14，`0.7.27-android.464`）：把原来的「自动更新开关」改为**每小时自动检查更新弹窗 + 设置页手动检查更新按钮**：
   - 新增 `src/car/CarUpdateOverlay.tsx`（`id="tv-layer-update"`、`data-tv-layer="update"`、`data-testid="car-update-dialog"`，焦点键 `car-update-action`、`car-update-later`）。
   - `TvApp.tsx` 用 `useSyncExternalStore(carAppUpdater.subscribe, carAppUpdater.getSnapshot)` 订阅更新状态；`carUpdateOpen` 为 true 时 `activeLayer` 切为 `'update'`（已加入 `RESET_FOCUS_MEMORY_LAYERS`），`CarHome` 和 `CarPlayer` 的 `inert` 都会包含 `carUpdateOpen`，`goBack` 优先关闭更新弹窗。
   - 设置页原来的 `settings-auto-update` 开关被移除，改为 `settings-check-update` 按钮（主线浏览器测试 `check-update button opens update dialog when a newer release is found` 覆盖此流程，断言 `settings-auto-update` 数量为 0）。

### 7.2 合并提交 `555e5a7bf` 的冲突解决明细

预演 `git merge-tree` 时只有两个文件冲突，其余自动合并：

#### A. `src/tv/TvApp.tsx`

- 冲突点在播放器初始化：
  - 本分支：`const player = useTvPlayer(isCar);`（传入 `isCar` 参数让车机启用本地音源原生播放桥接逻辑，`src/tv/hooks/useTvPlayer.ts` 定义为 `useTvPlayer = (isCar = false)`）。
  - 主线：`const player = useTvPlayer();` 加 `useSyncExternalStore(carAppUpdater...)`。
- **解决结果**：保留 `useTvPlayer(isCar)`，同时保留 `carUpdate` 和 `carUpdateOpen` 订阅。主线其余更新弹窗逻辑（`activeLayer`、`goBack`、`inert`、`CarUpdateOverlay` JSX）与本分支 `useCarLighting` + `data-car-lighting` 自动合并共存，两者互不干扰。已在合并后浏览器测试中验证更新弹窗测试和驾驶/日夜测试同时通过。

#### B. `src/car/CarPlayer.tsx`

- 冲突原因：主线还在把 `CarThemedStage` 当作 `CarPlayer` 的单根 `<div>` 来写 `data-car-dock-meta`、条件渲染 `metaBlock` 和 `<TvControlDock>`，而本分支已把 `CarPlayer` 改成「外层 `<div>`（含返回栏、模式开关、`TvControlDock`）+ 条件渲染 `CarThemedStage` 或 `CarDrivingStage`」。
- **解决结果**：
  - 提取模块级辅助函数 `hasCarDockMetaLayout(dock)`（`vinyl`、`warmCover`、`violetLyrics`、`filmWidescreen` 返回 `true`）。
  - 在常驻外层 `CarPlayer` 上计算 `const dockMetaLayout = hasCarDockMetaLayout(look.dock)`，并给根节点设置：
    - `data-car-dock={driving ? undefined : look.dock}`
    - `data-car-dock-meta={!driving && dockMetaLayout || undefined}`（**驾驶模式强制不带 `data-car-dock-meta` 和 `data-car-dock`**，防止主线底栏歌名布局在驾驶模式下把驾驶页布局撑乱）
    - 保留 `data-car-driving={driving || undefined}`、`data-tv-layer="controls"`、`data-tv-car-controls`。
  - 外层 `TvControlDock` 传参：
    - `photonWave={!driving && (!look.lighting || look.lighting === 'preset') && look.dock === 'violetLyrics'}`
    - `capsuleTransport={!driving && (look.dock === 'cinemaFull' || dockMetaLayout)}`（非驾驶模式下对 `cinemaFull` 和主线四款 dock-meta 预设开启胶囊喜欢按钮；驾驶模式下关闭 `capsuleTransport`，让喜欢按钮回到左侧独立位置并维持大按钮网格）。
  - `CarThemedStage` 内部使用传入的 `dockMetaLayout`：`{!isLiquidMesh && !dockMetaLayout && metaBlock}`（dock-meta 预设隐藏舞台里的标题块，跟主线一致），`status` 提示仍正常显示。
- **测试同步**：合并后 `test/ui/carCockpit.spec.ts` 中新增的驾驶模式/日夜模式测试原本断言 `player.locator('h1')`，在 `violetLyrics`/`filmWidescreen` 等 dock-meta 主题下找不到 `h1`。已改为：

  ```ts
  const playerTitle = () => player.locator('h1:visible, .tv-control-main > .tv-control-song strong:visible');
  ```

  这样对两种布局都能断言真实的可见歌名，并且日夜模式在 `violetLyrics` 和 `filmWidescreen` 下都断言了 `playerTitle()` 的颜色为日间深色 `rgb(23, 38, 54)`。

### 7.3 主线与本分支合并后的整体行为确认

- 在 `emulator-5582` 模拟器安装合并后的 `0.7.27-android.464` 调试包实测：退出驾驶模式后 `dock` 恢复为 `'vinyl'`、`data-car-dock-meta` 为 true、底栏歌名显示 `BackupTrack`；驾驶模式内 `data-car-dock` 为 undefined、`data-car-dock-meta` 为 false。主线与本轮功能已完整协同工作。

---

## 8. 完整验证记录（按最终合并后代码核对）

### 8.1 静态检查与单元测试（最终合并后通过）

在工作树 `C:/Users/63054/.codex/worktrees/car-recovery/folia-android-car` 执行，全部通过：

- `npm run typecheck`（`tsc --noEmit`）：通过。
- `npm run dedicatus`：通过，`Dedicatus：新问题 0 条（error 0），基线内 46 条，模式 report`。
- `npm run codemap:check`：`docs/CODEMAP.md 是最新的`（本次新增/修改模块未导致 CODEMAP 失配；若后续在 `src/` 增删带导出符号的新文件导致 `codemap:check` 失败，运行 `npm run codemap` 重新生成，不要手改 `docs/CODEMAP.md`）。
- 改动文件 ESLint（`node dev/dedicatus/eslint/eslint.mjs` 指定 `CarPlayer.tsx`、`CarDrivingStage.tsx`、`CarPlayerThemeOverlay.tsx`、`carLighting.ts`、`useCarLighting.ts`、`carPlayerLook.ts`、`focusDom.ts`、`carPlayerLook.test.ts`）：退出码 0，无错误。
  - 注意：直接对 `src/tv/TvApp.tsx`、`src/tv/hooks/useTvFocus.ts`、`src/car/main.tsx` 跑裸 eslint 会看到少量**历史存量告警**（`no-non-null-assertion`、`no-unnecessary-condition`、`ban-ts-comment` 等，均在未修改的旧行上，例如 `useTvFocus.ts:95` 的 `fallback?.dataset` 是 11 月就存在的代码）。不要为了让它们消失去大范围改无关代码，也不要往 `eslint-suppressions.json` 里加新条目。
- `git diff --check`：无空白/换行符问题。
- 单元测试 `npm run test:unit -- test/unit/tv test/unit/i18n test/unit/settings test/unit/services/carAppUpdater.test.ts`：
  - **65 个测试文件、486 项测试全部通过**（合并前 483 项 + 主线 `carAppUpdater.test.ts` 3 项）。

### 8.2 车机浏览器测试（Playwright，最终合并后通过）

- 命令：`npm run test:ui -- test/ui/carCockpit.spec.ts`（独占 4173 端口运行，未与其他构建/测试并行）。
- 结果：**12 passed（耗时 1.6 分钟）**。
- 12 项用例明细：
  1. `car library and transport stay reachable across head unit sizes`（含主线手动检查更新按钮 `settings-check-update`、无 `settings-auto-update` 断言）
  2. `check-update button opens update dialog when a newer release is found`（主线新增更新弹窗测试）
  3. `recent songs open the full player and return to the library`（含本分支在全屏影院主题点击驾驶模式开关测试）
  4. `car driving mode keeps the current track and offers touch and D-pad controls`
  5. `car lighting switches manually, follows the system and restores its schedule`
  6. `car restores paused audio at the saved queue position only`
  7. `car retries an unavailable online track once connectivity returns`
  8. `car pause cancels offline recovery until the driver presses play`
  9. `car identifies playback failures in the toolbar and full player`
  10. `car limits automatic skips, preserves login failures and cancels on pause`
  11. `car skips missing local tracks and allows cancelling decoder errors`
  12. `car rejects invalid audio, exhausts the online retry budget and skips once`

**浏览器测试稳定性经验（务必遵守，否则会碰到假失败）**：

- 本组测试顶部有 `test.use({ hasTouch: true, locale: 'zh-CN', serviceWorkers: 'block' })` 和 `test.beforeEach` 拦截非 `127.0.0.1` 的外部 HTTP/HTTPS 请求（直接 `route.abort()`），避免外部封面（`p1.music.126.net`）或网易云接口卡住 `page.reload` 的 `load` 事件。
- `page.reload` 统一使用 `{ waitUntil: 'commit' }`，重载后**先 `await expect(目标元素).toBeVisible()` 再 `.tap()`**（否则重载后第一个动作立刻 `tap` 可能遇到按钮尚未挂载，`tap` 超时 5 秒报找不到元素）。
- Playwright 配置 `reuseExistingServer: true`。如果上一个测试进程还没完全退出、4173 端口上还挂着它的 Vite dev server，新的 `npm run test:ui` 会直接复用旧服务器；当旧进程退出时 Vite 关闭，正在跑的新测试就会报 `page.reload: net::ERR_CONNECTION_REFUSED`。本组测试在排查过程中确实因此出现过一次假失败。**复跑前先确认 `Get-NetTCPConnection -LocalPort 4173 -State Listen` 为空，并且不要同时跑 Gradle 构建或模拟器重负载任务**（并发时曾出现过 `settings-check-update` 15 秒内未找到、`car-open-player` 重载超时等抖动；单独复跑和独占整跑均一次通过）。

### 8.3 Android 构建、JVM 单测与原生仪器测试（最终合并后通过）

- `npm run build:android:car:debug`：**BUILD SUCCESSFUL**（`versionName` 为 `0.7.27-android.464`，Capacitor `chrome83` JS/CSS target 构建通过）。
- `.\gradlew.bat :app:testDebugUnitTest :app:assembleDebugAndroidTest --console=plain`：**BUILD SUCCESSFUL**。
  - JVM 单测报告：`FoliaAppUpdaterPolicyTest` 5 项 + Capacitor `ExampleUnitTest` 1 项，共 **6 项全部通过**（`failures="0" errors="0"`）。
- 模拟器仪器测试：
  - 第一次整组跑时 `preparesPlaysSeeksAndReplacesLocalAudio` 在第 69 行 `assertTrue(player.getCurrentPosition() < 1500L)` 报了一次 `AssertionError`（切到第二首 6 秒静音片段后断言播放位置小于 1.5 秒，当时模拟器刚安装完 APK 负载较高），另外 3 项（含**损坏音频报错与替换 `corruptAudioReportsErrorAndCanBeReplaced`**、短暂焦点中断恢复、后台媒体会话控制）全部通过。
  - 先单独重跑 `preparesPlaysSeeksAndReplacesLocalAudio` → **OK (1 test)**（6.35s）。
  - 再执行 `adb shell am force-stop top.izuna.foliamajor` 清理残留前台服务后重跑整组 4 项 → **OK (4 tests)**（56.5s，全部通过）。
  - 结论：第 69 行的 1.5 秒上限在极端模拟器 CPU 抖动下存在偶发边界敏感性（Media3 播放位置在断言时已走过 1.5s），业务代码无错误；本轮未改动该测试逻辑。

### 8.4 Android 15 模拟器端到端实测（最终合并后全部通过）

测试环境：AVD `CarResumeQA`（Android 15 / API 35，`google_apis x86_64`，横屏 1280×720），序列号 `emulator-5582`。测试前清理了之前损坏音频测试遗留的 0 字节 `CarResumeQA.mp3` 并重新触发系统媒体扫描，让正常的 `BackupTrack.mp3`（约 3 分钟）进入媒体库。

实测步骤与真实观测结果：

1. **主题设置 → 跟随系统**：系统浅色时 `data-car-lighting = "day"`、`prefers-color-scheme: light` 匹配为 true。
2. **播放本地曲目 `BackupTrack` 并开启驾驶模式**：
   - `title = "BackupTrack"`、`playing = true`、`pos = 3.288s`、`data-car-driving = "true"`、`data-car-dock` 为 undefined、`data-car-dock-meta` 不存在，主题按钮隐藏。
3. **退到 Android 桌面继续播放（后台播放）**：
   - 按 Home 键后页面 `document.hidden = true`，隔 3 秒进度从 `5.296s` 增长到 `9.294s`（原生 Media3 前台服务在 WebView 后台时继续解码播放）。
4. **系统媒体键暂停**：
   - 发送 `input keyevent 85`（`KEYCODE_MEDIA_PLAY_PAUSE`）后，`playing = false`（`data-car-playing` 移除），进度停在 `10.517s`。
5. **回到 App，驾驶模式内跟随系统切换夜间**：
   - 执行 `adb shell cmd uimode night yes`（保持 `CarActivity` 在前台）后：`data-car-lighting = "night"`、`prefers-color-scheme: dark` 匹配为 true、播放页背景变为 `rgb(16, 21, 30)`（`#10151e`）。
   - 恢复 `adb shell cmd uimode night no` 后：`data-car-lighting = "day"`、播放页背景变为 `rgb(242, 246, 250)`。
6. **退出驾驶模式**：
   - 点击 `car-driving-toggle` 后 `data-car-driving` 移除、`data-car-dock = "vinyl"`、`data-car-dock-meta` 恢复为 true、底栏歌名显示 `BackupTrack`。
7. **环境清理**：测试后把 `localStorage` 的 `folia_car_player_look` 恢复为默认（删除测试写入的 follow-system），系统夜间模式恢复为 `no`。模拟器进程目前仍在后台运行（方便接手的人直接接着测）。

### 8.5 尚未验证的项目（诚实边界，不得说已验证）

1. **方程豹 5（BYD DiLink）实车完全未验证**。当前环境没有方程豹 5 的 ADB 连接。实车重点清单见第 9 节。
2. **Chromium 83 WebView 实机未验证**。代码层面已规避已知坑（扁平化 cascade layers、`inert` 过滤、不依赖 flex `gap`、`no-preference` 回退等），但模拟器 WebView 是现代 Chromium，不等于老车机的 Chromium 83（`MediaQueryList.addEventListener` 在 Chromium 83 已支持，理论安全，仍建议实机核对）。
3. **系统时间选择器弹窗内的纯方向键操作未在实车验证**。时间框右侧的 ±15 分钟按钮已用浏览器键盘 Enter 和焦点导航验证；点击时间框本体在 Android 上弹出的原生 `TimePickerDialog` 内的旋钮/数字输入对方向盘键的响应属于系统控件行为。
4. **手动修改系统时间/时区后的切换时机**：定时模式监听每分钟整点定时器 + `visibilitychange` + `window.focus`。如果车辆通电后系统通过 GPS/NTP 校时发生在 App 一直在前台且无焦点切换的同一分钟内，最迟在下一个整分钟定时器触发时（≤60 秒）切到正确日夜模式。
5. **驾驶模式下的自动行驶分心锁定（Driving-distraction lockout）未实现**。原方案里提到「行驶时可限制复杂设置及键盘输入」和「自动识别车辆行驶状态」，经评估 DiLink 不公开标准车速信号给普通第三方音乐应用，因此本版按原方案允许手动切换落地，未做自动车速锁定或设置禁用。

---

## 9. 方程豹 5（DiLink）实车验收清单（交接后最重要的一步）

去实车测试时，请用与当前已安装版本**相同签名**的包执行 `adb install -r`（若车辆上是正式签名版，不能用调试签名直接覆盖，需先备份/卸载正式版或打同正式签名的测试包——注意正式签名属于发布门禁，不要在车上随意升级未验收版本导致无法回滚）。最稳妥的做法是先在车机上记录当前版本号并备份原 APK，再装调试包验证。

| 序号 | 验收项 | 操作方法 | 预期结果 | 不通过时的排查方向 |
| --- | --- | --- | --- | --- |
| 1 | 应用入口与默认音乐应用 | 车机桌面找应用图标；系统「默认应用 → 音乐」里查找 Folia | 只出现一个桌面图标；可被选择为默认音乐应用（若 DiLink 列表不显示第三方应用，属 OEM 限制） | `EntryActivity` 是否识别为车机（检查 `CarActivity` 是否启动：`adb shell dumpsys activity activities \| findstr topResumedActivity`） |
| 2 | 本地音源原生后台播放 | 导入本地目录，播放一首歌，返回车机桌面/打开导航 | 音乐不中断；下拉通知栏或系统媒体卡片显示当前歌曲 | 抓 `adb logcat` 过滤 `CarAudioEngine`、`MediaSessionService`、`FoliaPlayback` |
| 3 | 系统媒体控制与方向盘键 | 在桌面/其他应用按方向盘上一首、下一首、播放/暂停，以及系统媒体卡片按钮 | 与车机内按键行为一致；切上一首永远回上一曲而非从头重播 | 看 `CarActivity` 与 `FoliaPlaybackService` 是否重复收到键事件；DiLink 是否把媒体键只发给自有媒体中心 |
| 4 | 小迪语音标准控制 | 唤醒小迪说「暂停音乐」「继续播放」「下一首」 | 播放/暂停和切歌响应 | DiLink 通常只下发标准媒体键；若要求先设为默认音乐应用，在系统设置里设 |
| 5 | 小迪语音点歌 | 唤醒小迪说「播放周杰伦的晴天」 | 若 DiLink 对第三方下发标准 `MEDIA_PLAY_FROM_SEARCH` / `onPlayFromSearch`，本应用 Omni 搜索并播放 | 若小迪只在其私有媒体中心点歌（比亚迪私有协议未公开），第三方应用无法截获，**这是文档已说明的 OEM 边界**，需向用户解释清楚 |
| 6 | 导航播报与音频焦点 | 播放音乐时触发高德/百度车机导航语音播报，或语音助手播报 | 原生播放按音频焦点策略压低或暂停，播报结束后自动恢复；用户主动暂停过的不恢复 | 观察 `CarAudioEngine` 是否收到 `AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK` / `LOSS_TRANSIENT`，以及 DiLink 是否走系统音频流混音 |
| 7 | 来电中断与蓝牙变化 | 蓝牙连接手机，来电响铃→接听→挂断；或行车中关闭/断开蓝牙音频输出 | 来电时音乐暂停/让出焦点，挂断后按焦点规则恢复；蓝牙音频断开时不外放扬声器爆音（`handleAudioBecomingNoisy` 已开启） | 抓 `AudioManager` / `MediaFocusControl` / `AudioDeviceCallback` 日志 |
| 8 | 息屏、倒车与长时间后台 | 锁屏 30 分钟、挂倒挡切换倒车影像后切回、长途行驶 1 小时以上 | 音乐持续播放或按预期恢复，无内存暴涨、无 ANR/崩溃 | 检查比亚迪后台清理策略是否杀前台服务；关闭车机对该应用的电池优化（需在系统设置中手动允许） |
| 9 | 断点续播与暂停尊重 | 播放到中段暂停 → 锁车休眠或重启车机 → 重新打开 App | 回到上次歌曲和进度，保持暂停；手动按播放从断点继续 | 检查 `folia_car_playback_position` 是否在断电前已写入（`localStorage` 落盘时机） |
| 10 | 驾驶模式与日夜模式 | 播放页切「驾驶模式」；设置里分别试日间、夜间、跟随系统、定时、纯黑 | 布局切换不断歌；方向盘/触控能完成播放、切歌、收藏、打开队列；白天日光下日间模式清晰可读，夜间模式不刺眼 | 若车机 WebView 为 Chromium 83，重点检查样式是否完整生效、单行歌词是否溢出、时间按钮是否能用方向键聚焦 |
| 11 | 车机在线更新策略 | 进入「设置 → 在线更新」点「检查更新」 | 调用 GitHub Releases Feed，手动检查按钮和更新弹窗正常；下载校验 sha256 与签名一致后才唤起系统安装 | 主线 `0.7.27-android.464` 改为每小时检查弹窗，车机默认安装未知应用权限未开时会跳系统授权页（授权页会盖住 `CarActivity`） |

---

## 10. 后续可继续的优化项与建议顺序（供下一轮任务参考，当前未开工）

以下项目按原方案的优先级和风险排序。接手后建议继续遵循用户「逐项测试通过后再做下一项」的要求，每个功能独立 commit/push 到本任务分支（或用户指定的分支），不要一口气堆多个未验收的大功能。

### 下一项 A：车机系统深度适配（原方案第三阶段剩余部分）

先做**不依赖 OEM 私有接口、能在本地/模拟器充分测试**的子项，把需要实车确认的子项留到有方程豹 5 连接时做：

1. **系统媒体中心内容扩展（MediaBrowser 目录树）**
   - 现状：`FoliaPlaybackService` 已实现 `MediaBrowserService`，主要发布当前曲目和最多 300 首队列快照（`queue:<index>`），语音搜索走 `onPlayFromSearch` → `VOICE_PLAY`。
   - 可扩展点：在 `getChildren` 根目录下增加「我的喜欢」「最近播放」「本地音乐/常用歌单」分组节点，由前端同步最近喜欢/歌单元数据到原生桥（注意渲染进程退出后的可用性：原生侧可缓存最近一次快照到私有文件/SharedPreferences，避免冷启动浏览为空）。
   - 验收：写 Android 仪器测试用 `MediaBrowser` 连接服务并遍历 `onLoadChildren`；模拟器用 `adb shell cmd media_session` 或测试用例验证目录非空、点击目录项能触发对应播放/队列请求。不要在 `src/components/` 里直接调平台 Provider，遵循 omni 路由规则。
2. **桌面音乐小组件（AppWidget）适配**
   - 现状：`FoliaPlaybackService` 已有「小组件状态」相关同步代码（在 `FoliaPlaybackService.java` 内搜索 widget 关键字），接手前先核对 `android/app/src/main/java/top/izuna/foliamajor/` 下现有 AppWidget Provider 的实现程度，再决定是补横屏大按钮布局还是修复刷新。
   - 验收：在模拟器桌面添加小组件，验证封面/歌名/播放暂停状态同步，且小组件按钮与原生 MediaSession 状态一致。
3. **导航播报音量比例 / 音频焦点偏好设置**
   - 现状：原生 `CarAudioEngine` 用 Media3 内置音频焦点管理；WebView 播放路径的焦点处理在原生桥/服务中转发。
   - 方案：提供「导航播报时降低音量比例」设置（例如 20%～100%，默认交给系统 duck），写成功能性设置并接入命令面板（见 `settings-feature-integration` skill），新增存储键必须登记到 `dev/dedicatus/storageKeys.mjs`。原生侧在 `AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK` 时按设定比例降低播放器 volume 而非完全依赖系统。
   - 验收：单测测比例计算与状态恢复，仪器测试模拟 transient duck 焦点请求验证音量降到设定比例并在 gain 后恢复；实车验证导航播报效果。
4. **必须实车确认后再做的子项**：
   - 开机自动恢复播放：`BOOT_COMPLETED` 在 Android 后台启动限制下通常只能恢复断点/启动受限服务，不能静默拉起 Activity，且比亚迪常拦截应用自启。
   - 方向盘按键自定义：需确认 DiLink 把哪些按键事件发给第三方 Activity（当前已处理常见的媒体键投到前台 Activity 和 MediaSession 两条路径）。
   - 分屏与小窗适配：可用模拟器多窗口模式测布局不重叠，但 DiLink 分屏策略与原生 Android 不同。
   - 仪表盘歌曲信息：依赖 AAOS `MediaBrowser` 或 OEM 仪表服务；DiLink 若把 `uiMode` 报成普通平板且不读第三方 MediaSession 给仪表，第三方应用无法强制上仪表。
   - 小迪私有深度点歌：无公开 API，文档已写明不可伪造私有广播。

### 后续 B：音质与音效中心（原方案第四阶段 1）

- **在线音质**：先读 `src/types/onlineMusic.ts` 和 `src/services/onlineMusic/omni.ts` 看现有音质等级字段与各 provider（网易云、酷狗、QQ、Bodian 等）支持情况。**在线歌曲取 URL 必须经过 omni**，不要直接调 `*Provider.ts`。只把平台实际支持的音质档位展示给用户（无损/Hi-Res 常需会员，接口返回无该档时回退并提示实际播放音质）。
- **均衡器 / 音效 / 音量均衡**：
  - WebView `<audio>` 路径可通过 Web Audio `AudioContext`（需 `crossOrigin="anonymous"` 且音源支持 CORS，本地回环 HTTP 跨域策略需核对）挂 `BiquadFilterNode` 10 段 EQ 和 `GainNode`（音量均衡/淡入淡出）。
  - **Media3 原生路径**则需要 Android `android.media.audiofx.Equalizer`（挂到 ExoPlayer 的 `audioSessionId`）或 Media3 自定义 `AudioProcessor`，并处理 AudioSession 切换时释放旧实例。**若只在前端 Web Audio 做一套，切到原生播放的本地歌曲就不会生效**，设计时必须两条路径都覆盖或明确标注适用范围。
  - 默认全部关闭/直通（车辆本身有音响调音，避免重复处理染色）。
  - 新设置按 `settings-feature-integration` 处理（功能设置进命令面板），存储键登记 `storageKeys.mjs`。

### 后续 C：播放队列增强（原方案第四阶段 2）

- 现有队列页在 `src/tv/components/TvQueueOverlay.tsx` 与 `src/car/carQueue.css`，车机队列以右侧滑出面板展示，支持点击曲目播放和关闭。
- 可增加：「下一首播放（插播）」「加入队列末尾」「移除单首」「清空队列」「队列内搜索」「当前播放定位」「队列总时长」。
- 核心逻辑（插播位置计算、随机队列历史避免重复、移除当前项后保持正在播放项不变、空队列处理）放在纯函数模型文件（如 `src/tv/model/` 下队列工具）并配 Vitest 单测；UI 操作接 `TvPlayerModel` 队列方法（若缺方法，先读 `useTvPlayer.ts` 看底层 store 是否已有，不要另起一套播放状态）。
- 验收：单测覆盖边界（移除最后一首、插播到队尾、移除当前项后面元素时索引变化），再跑 `carCockpit.spec.ts` 与新增的车机队列浏览器交互测试（方向键可达性、弹层焦点恢复、`inert` 行为）。

### 后续 D：歌词功能增强（原方案第四阶段 3）

- 车机当前歌词样式在 `CarPlayer.tsx` / `CarDrivingStage.tsx` 和 `carPlayer.css`（字号 `clamp`、行高、对齐方式）。
- 可加功能设置：车机歌词字号档位、行间距、点击歌词跳转（现有主题舞台已支持点击歌词跳转 `commitScrubLine`）、歌词时间偏移（作用在传给 `findTvActiveLineIndex` 的时间上，**不要改 `player.currentTime` 本身**，否则进度条会偏）。
- 逐字歌词开关、翻译开关、罗马音开关：`player.lyrics.lines` 里已有 `words`、`translation` 字段，先确认 `Line` 类型和解析器是否提供罗马音字段再排期。

---

## 11. 工程规范与容易踩的坑（给接手 AI / 开发者）

1. **包管理与入口**
   - 包管理器：npm（`package.json` 版本 `0.7.27-android.464`）。
   - 车机网页入口：`car.html` → `src/car/main.tsx` → `src/tv/TvApp.tsx`（传 `variant="car"`）。
   - Android 车机 Activity：`CarActivity` 继承 `TvActivity`；单桌面入口是 `EntryActivity`（根据 AAOS 特性、`uiMode`、Build 型号判断是否 BYD/Fangchengbao 决定跳 `CarActivity`、`TvActivity` 还是手机界面）。模拟器（普通手机镜像）直接 `am start -n top.izuna.foliamajor/.CarActivity` 测试车机界面。
   - 构建车机调试 APK：`npm run build:android:car:debug`（内部执行 `cap:sync:android:car` → 扁平化 cascade layers、目标 `chrome83` 的 Vite 构建 → `cap sync android` → `gradlew assembleDebug`）。
2. **模块边界与依赖规则（检查会卡）**
   - 改完务必跑 `npm run dedicatus`（规则在 `dev/dedicatus/rules.mjs`，基线 `baseline.json` 只减不增，新违规必须修掉而不是加进 baseline）。
   - 依赖方向：`stores`/`utils`/`types`/`services` 不能在运行时依赖 `components`；`utils` 不依赖 `hooks`/`stores`。
   - 在线歌曲搜索、播放、歌词、歌单、账户必须走 `src/services/onlineMusic/omni.ts`；不要在组件里直接 import 平台的 `*Provider.ts`。
   - 命名：组件文件大驼峰（`CarDrivingStage.tsx`），其他文件小驼峰（`carLighting.ts`），文件名不用连字符；4 空格缩进、单引号、LF 换行、文件末尾留一个换行；新建 `.ts`/`.tsx` 文件在 import 后写一行文件说明注释。
   - **存储键**：新加 localStorage 键必须登记到 `dev/dedicatus/storageKeys.mjs`；外观类 store 的新键还要在 `dev/dedicatus/appearanceDestinations.mjs` 声明是否进配置导入导出（D511）。本轮复用了已有的 `folia_car_player_look`，未新增键，因此这两个文件无需改动。
   - **日志**：用 `console.log` / `console.warn` / `console.error` 且行首带 `[模块名]`，异常对象直接传（`console.warn('[模块] ...', error)`），不要打印 token/cookie。
3. **i18n 有 4 份语言文件（不只是 3 份）**
   - 本 fork 的语言文件在 `src/i18n/locales/` 下有 `en.ts`、`zh-CN.ts`、`in.ts`、`vi.ts`（AGENTS.md 只列了前三份，但仓库实际还有 `vi.ts`，主线提交也都同步改这 4 个文件）。
   - 繁体中文不用手写，构建时由 `dev/i18n/traditionalLocalePlugin.mjs` 自动从 `zh-CN` 转换。
   - 改文案后跑 `npm run test:unit -- test/unit/i18n` 校验键完整性。
4. **环境变量（本机已验证可用）**
   - JDK 21：`JAVA_HOME = C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot`（系统环境变量已配好，但某些新开的 shell 若指向 17 需手动覆盖）。
   - Android SDK：仓库 `android/local.properties` 中 `sdk.dir` 指向 `D:\AndroidSDK\Sdk`；同时 `C:\Users\63054\AppData\Local\Android\Sdk` 也存在。本机多次验证使用以下组合构建和驱动 `emulator-5582` 均正常：
     - Gradle 构建：`ANDROID_HOME = D:\AndroidSDK\Sdk`，`ANDROID_SDK_ROOT` 同值。
     - ADB 命令：`C:\Users\63054\AppData\Local\Android\Sdk\platform-tools\adb.exe`。

5. **本机隔离模拟器的启动方式（如果 `emulator-5582` 已关闭）**
   - AVD 目录不在默认 `~/.android/avd` 下，而是在 `$env:TEMP\FoliaCarResumeQa5582\CarResumeQA.avd`，INI 文件在 `$env:TEMP\FoliaCarResumeQa5582\CarResumeQA.ini`。启动时必须设置 `ANDROID_AVD_HOME`：

   ```powershell
   $env:ANDROID_AVD_HOME = "$env:TEMP\FoliaCarResumeQa5582"
   $emu = "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe"
   Start-Process -FilePath $emu -WindowStyle Hidden -ArgumentList `
       '-avd','CarResumeQA','-port','5582','-no-window','-no-snapshot','-gpu','swiftshader_indirect' `
       -RedirectStandardOutput "$env:ANDROID_AVD_HOME\handoff-emu-out.log" `
       -RedirectStandardError "$env:ANDROID_AVD_HOME\handoff-emu-err.log"
   ```

   - 模拟器分辨率/密度被设置为 override 1280×720 / 180（横屏车机比例）。如果哪天变成竖屏 720×1280，执行 `adb -s emulator-5582 shell wm size 1280x720`（必要时 `wm density 180`）。
6. **通过 Chrome DevTools Protocol（CDP）直连模拟器 WebView 的方法**
   - 比盲猜屏幕坐标稳定。可复用现成脚本 `$env:TEMP\folia-car-qa\cdp.py`（其中类 `Cdp` 支持 `.js(expr, await_promise=False)`，默认端口 `19386`）：

   ```powershell
   $adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
   # 注意：每次重装 APK 或重启 App 后 WebView 进程 PID 会变，必须重新读 socket 名再 forward！
   $sock = (& $adb -s emulator-5582 shell cat /proc/net/unix | Select-String 'webview_devtools_remote_\d+' | ForEach-Object { if ($_ -match '(webview_devtools_remote_\d+)') { $Matches[1] } } | Select-Object -First 1)
   & $adb -s emulator-5582 forward tcp:19386 "localabstract:$sock"
   ```

   - 若页面 URL 是 `https://localhost` 而不是 `car.html`，检查 `cdp.py` 里 `next(p for p in pages if ... '/car.html' ...)` 的过滤条件，必要时直接选 `type == 'page'` 的目标。
7. **模拟器 `uimode night` 测试的注意事项**
   - 必须先确认 `adb -s emulator-5582 shell dumpsys activity activities | findstr topResumedActivity` 显示的是 `top.izuna.foliamajor/.CarActivity`。如果前台是「允许安装未知应用」的 `com.android.settings` 页面（在应用内触发在线更新安装时会自动跳过去），后台 WebView 不会实时收到 `prefers-color-scheme` 更新，会造成「跟随系统失效」的假象。按 Back 键或重新 `am start` 切回 `CarActivity` 再测即可。
   - 测完务必执行 `adb -s emulator-5582 shell cmd uimode night no` 恢复模拟器系统日间模式。
8. **媒体库残留对原生测试的影响**
   - 模拟器 `/sdcard/Music` 里若残留 0 字节的测试坏文件（`CarResumeQA.mp3`），App 的最近播放断点会指向它，导致启动后显示「Local file unavailable」甚至自动跳过。测试原生播放前先检查：

   ```powershell
   & $adb -s emulator-5582 shell ls -la /sdcard/Music
   & $adb -s emulator-5582 shell content query --uri content://media/external/audio/media --projection _id:_data:title --where "is_music=1"
   ```

   需要清掉坏文件时只删测试自己创建的坏文件，再广播 `android.intent.action.MEDIA_SCANNER_SCAN_FILE` 刷新正常的 `BackupTrack.mp3`（`/sdcard/Music/BackupTrack.mp3` 是模拟器内的有效 3 分钟测试音源）。
9. **Git 工作流规则（严格按 AGENTS.md 和项目规则）**
   - 所有 shell 命令用 PowerShell（`pwsh` / `powershell`），**不要调用 `bash`、`wsl`、`sh` 或 Git Bash**（本机 WSL 未安装，调 bash 会直接报错）。文档里如果有 Bash 写法，一律转成 PowerShell 再执行。
   - 不要 `git push` 到 `main`，不要绕过 PR/CI。用户明确说「合并到 main」时，才走提交、推分支、开 PR、等 CI、Squash 合并、清理 worktree 的完整流程（本轮检查时 `C:\Users\63054\.codex\skills\git-workflow\SKILL.md` 文件在磁盘上不存在，若接手时仍不存在，按 AGENTS.md 内嵌规则用 `gh pr create` / `gh pr merge --squash` 等标准 GitHub 流程执行，并向用户说明 skill 文件缺失）。
   - 提交时只 `git add` 本次相关文件，禁止 `git add -A` 把其他任务的文件或构建产物带进来；禁止提交 APK/AAB、`android/local.properties`、密钥、签名文件、`dist/`。
   - 合并 worktree 或放弃任务后及时 `git worktree remove` + `git worktree prune`，不要在 `D:\MyProjects` 下留 `-wt` 同级目录。

---

## 12. 完整复测手册（直接复制到 PowerShell 执行）

以下命令均在任务工作树执行，按顺序逐块运行、前一块通过再跑下一块（符合用户逐项验收习惯）：

### 12.1 准备环境与确认工作树

```powershell
Set-Location C:\Users\63054\.codex\worktrees\car-recovery\folia-android-car
git status -sb
git log -3 --oneline
$env:JAVA_HOME = 'C:\Program Files\Eclipse Adoptium\jdk-21.0.11.10-hotspot'
$env:ANDROID_HOME = 'D:\AndroidSDK\Sdk'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$adb = "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe"
& $adb devices -l
```

### 12.2 前端静态检查与单测

```powershell
npm run typecheck
npm run dedicatus
npm run codemap:check
npm run test:unit -- test/unit/tv test/unit/i18n test/unit/settings test/unit/services/carAppUpdater.test.ts
```

预期：486 项单测通过，类型、边界、CODEMAP 检查退出码均为 0。

### 12.3 车机浏览器整组回归（确认 4173 空闲后独占跑）

```powershell
$listener = Get-NetTCPConnection -LocalPort 4173 -State Listen -ErrorAction SilentlyContinue
if ($listener) { throw "4173 被进程 $($listener.OwningProcess) 占用，先确认并等其退出" }
npm run test:ui -- test/ui/carCockpit.spec.ts
```

预期：`12 passed`（约 1.6 分钟）。

### 12.4 Android 构建与 JVM 单测

```powershell
npm run build:android:car:debug
Push-Location android
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebugAndroidTest --console=plain
Pop-Location
```

预期：两个构建命令均 `BUILD SUCCESSFUL`。

### 12.5 原生仪器测试（含损坏音频回退，仅在隔离模拟器执行）

先确认 `emulator-5582` 在线且**不要**把序列号换成 `192.168.1.47:5555`（S621）：

```powershell
& $adb -s emulator-5582 get-state
& $adb -s emulator-5582 shell am force-stop top.izuna.foliamajor
& $adb -s emulator-5582 install -r android/app/build/outputs/apk/debug/app-debug.apk
& $adb -s emulator-5582 install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
& $adb -s emulator-5582 shell am instrument -w -e class top.izuna.foliamajor.CarAudioEngineTest top.izuna.foliamajor.test/androidx.test.runner.AndroidJUnitRunner
```

预期：`OK (4 tests)`。若第 1 项因模拟器高负载出现 `getCurrentPosition() < 1500L` 断言抖动，先 `am force-stop` 后单独重跑该项确认（见 8.3 节说明），不要修改生产代码去迎合测试抖动。

### 12.6 启动车机并检查日志无崩溃

```powershell
& $adb -s emulator-5582 logcat -c
& $adb -s emulator-5582 shell am start -n top.izuna.foliamajor/.CarActivity
Start-Sleep -Seconds 5
& $adb -s emulator-5582 shell dumpsys activity activities | Select-String 'topResumedActivity'
& $adb -s emulator-5582 logcat -b crash -d
```

预期：`topResumedActivity` 为 `.CarActivity`，crash buffer 无新增崩溃记录。

---

## 13. 当前工作树与设备状态快照（交接时刻）

- 任务分支 `codex/car-recovery`：已推送到远端 `origin/codex/car-recovery`（含合并主线提交 `555e5a7bf` 及本交接文档提交）。
- 工作树 `C:/Users/63054/.codex/worktrees/car-recovery/folia-android-car`：交接文档提交后保持干净（`git status -sb` 无未提交修改）。
- 其他现存 worktree（保留不动）：
  - `D:/MyProjects/folia-android-car`（`main`，主线最新为 `d9fbbac19`）
  - `C:/Users/63054/.codex/worktrees/car-theme-polish/folia-android-car`（另一任务）
  - `C:/Users/63054/.codex/worktrees/car-ui-update-fix/folia-android-car`（另一任务 `codex/car-ui-update-fix`）
- 模拟器 `emulator-5582`：正在运行 Android 15，已安装合并后版本 `0.7.27-android.464` 调试 APK（含原生播放、驾驶模式、日夜模式与主线每小时更新弹窗），系统夜间模式为 `no`（日间），本地曲库有正常的 `BackupTrack.mp3`。
- S621（`192.168.1.47:5555`）：在线，本轮未对其做任何安装、卸载或文件修改。
