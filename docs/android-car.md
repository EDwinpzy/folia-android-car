# Android 车机版

本页说明 Folia 在 Android 车机上的独立入口、系统媒体集成、交互取舍和验证边界。当前目标车型包括比亚迪方程豹 5（DiLink）。车机版与手机版共用同一个 APK、Capacitor 容器、在线曲库、本地曲库与播放引擎，但使用单独的横屏渲染入口。

## 入口与目录

| 项目 | 位置 |
| --- | --- |
| 车机网页入口 | `car.html` |
| 车机渲染入口 | `src/car/` |
| 单入口路由 | `android/app/src/main/java/top/izuna/foliamajor/EntryActivity.java` |
| 车机原生 Activity | `android/app/src/main/java/top/izuna/foliamajor/CarActivity.java` |
| 共用播放界面 | `src/tv/TvApp.tsx`、`src/tv/` |
| 原生媒体服务 | `android/app/src/main/java/top/izuna/foliamajor/FoliaPlaybackService.java` |

同一 APK 只声明一个桌面入口 `EntryActivity`，它同时带有 `APP_MUSIC` 分类。设备声明 Android Automotive 特性、当前处于车机 UI 模式，或 Build 标识属于 BYD/Fangchengbao/方程豹时，入口转到 `CarActivity`；声明 Leanback 或处于电视 UI 模式的投影仪/电视转到 `TvActivity`；其他设备进入手机界面，因此手机、电视和车机桌面都不会出现重复图标。DiLink 这类定制车机不一定声明 AAOS 特性，也可能把 `uiMode` 报成普通平板，因此需要车型标识兜底。

`CarActivity` 继承 `TvActivity` 的横屏、沉浸式、WebView 焦点和恢复逻辑，只替换启动页并让硬件音量键控制媒体音量。`TvApp` 通过 `variant="car"` 启用车机控制台、降低装饰动画并切换到车机默认焦点。

## 系统媒体集成

`FoliaPlaybackService` 是系统可发现的 `MediaBrowserService`，同时继续提供前台播放通知、封面、`MediaSession` 和媒体键控制。

- Manifest 声明 `android.media.browse.MediaBrowserService`。
- 单入口 `EntryActivity` 声明 `android.intent.category.APP_MUSIC`，让系统默认音乐应用的选择器可以发现本应用。
- `MediaSession` 处理播放、暂停、上一首、下一首、停止、拖动和媒体浏览器的队列选择。
- 部分 DiLink 车机把方向盘或车机面板的媒体键直接投递给前台 Activity；`CarActivity` 会把播放/暂停、上一首、下一首和停止转换成同一套媒体动作，并同时消费按下与抬起事件，避免 WebView 重复处理。
- 播放状态会把当前曲目和最多 300 首队列快照发布给原生媒体浏览器。长队列的快照随当前曲目移动，系统点歌前会校验快照条目和应用内歌曲，队列重排后的旧请求会被忽略。
- Android 9 及以上，受系统信任的媒体浏览器还能浏览「我喜欢的音乐」「最近播放」「本地音乐」，每组最多展示 100 首。喜欢和最近播放由当前车机会话提供。本地目录可在冷启动时浏览，快照仅含歌曲标识、歌名和歌手，排除在 Android 备份与设备迁移之外。
- 从媒体目录点选时，Folia 按歌曲标识在当前曲库中定位并单曲播放。已删除的本地歌曲会从目录移除。如果系统限制后台拉起 Folia，可从系统媒体界面打开播放器，或在通知获准时点按「打开 Folia 播放所选歌曲」。点选请求保留两分钟。
- 语音搜索通过 `MediaSession.Callback.onPlayFromSearch` 进入现有 `VOICE_PLAY` 通道，再交给 Omni 搜索并播放。
- 媒体浏览器选择队列项后，原生桥会保存一次性请求；即使 Activity 是冷启动，车机页面也会在曲库恢复后消费该请求。
- 语音只给空查询（例如“播放音乐”）时，会恢复当前歌曲；没有当前歌曲则按本地曲库、喜欢列表的优先级启动，而不是忽略命令。
- `EntryActivity` 同时接收 Android 官方标准 `android.media.action.MEDIA_PLAY_FROM_SEARCH`、`android.intent.action.MEDIA_SEARCH` 和本项目的 `VOICE_PLAY`，供实现了开放媒体搜索接口的车机助手直接发起点歌。

在 Folia 打开「设置 → 车机适配 → 默认播放器」。若 Android 报告可用的系统音乐选择器，请选择 Folia，系统提供「始终」时再选「始终」。已有默认应用或找不到选择器时会尝试进入系统默认应用设置。Android 不允许普通应用静默设为默认播放器。

驻车后返回桌面，说“你好小迪，打开音乐”，观察系统启动的应用。原生层记录标准音乐入口、普通启动及媒体浏览连接事件，最近 16 条事件只在当前进程保留。媒体诊断报告会列出当前进程见过的浏览客户端。这些信息不能单独证明原厂音源列表已接入。

在「设置 → 车机适配 → 获取并上传媒体诊断」可生成报告并自动上传。报告列出系统可见的音乐入口、媒体浏览服务、默认音乐入口的解析结果、连接过 Folia 的浏览客户端和 Folia 播放会话状态。上传成功后显示报告 ID，可复制报告和 ID 供排查。系统包可见性会限制列表，选择器结果显示为 `chooser`，无法证明原厂菜单支持注册。报告不读取歌曲内容、设备唯一编号或其他应用的私有数据。上传失败时可重新获取并上传。

云端接收代码位于 `cloudfunctions/folia-car-diagnostics`，数据库迁移位于 `cloudbase/migrations`。接收端限制请求大小、字段和写入频率，诊断表仅授权服务端角色访问。部署时需配置该函数的 HTTP 网关路径，并核验云函数具有调用数据库写入函数的权限。云端未成功写入时，客户端不会显示上传成功。

“打开音乐”只打开应用。若希望保持静音，请同时关闭「启动后继续播放」和「开机自动续播」。开启「开机自动续播」后，收到系统开机广播时会尝试启动 Folia 并续播上次队列；若车机系统限制后台启动，则回退为重启后首次打开 Folia 时自动续播。语音播放开关对系统选择哪个应用没有影响。

外接演示屏歌词默认关闭，只在用户确认的外接电视路由上显示。内置仪表、私有屏及未知路由不在支持范围内。

本项目编译所用的 Android API 36.1 公开 `RoleManager` 没有音乐角色（没有 `ROLE_MUSIC`），因此不能实现成一次静默授权。`APP_MUSIC`、`MediaBrowserService` 和 `MediaSession` 负责让系统发现并接入本应用；默认应用归属仍由 OEM 的默认应用选择器或车机设置决定。

## 方程豹 5 / DiLink 语音边界

小迪语音在 DiLink 上对第三方音乐应用通常只下发标准媒体控制（播放、暂停、上一首、下一首、音量），这些命令由本应用的 `MediaSession` 接收，不依赖比亚迪私有协议。播放/暂停和切歌应在车机已经建立媒体会话后生效；车机未启动过应用时，桌面入口或默认音乐应用选择仍由 DiLink 决定。

比亚迪没有公开第三方应用的点歌搜索 API。若某版 DiLink 语音调用了 Android 标准 `onPlayFromSearch` 或 `MEDIA_PLAY_FROM_SEARCH`，本应用会搜索当前 Omni 平台并直接播放；若小迪只在其自有媒体中心内点歌，本应用无法截获该私有请求。出现这种情况时只能在车机侧设置默认音乐应用或使用车机支持的第三方语音桥，不能靠监听未公开广播伪装成官方集成。

外部脚本或已验证的语音桥可以用显式 Intent 发起点歌：

```powershell
adb shell am start -a top.izuna.foliamajor.action.VOICE_PLAY `
  --es query "周杰伦 晴天" `
  -n top.izuna.foliamajor/.EntryActivity
```

## 车机交互

播放队列超过 40 首时按需渲染。打开队列会定位当前歌曲。选择「编辑待播」后，可以把待播放歌曲设为下一首、移动、移除或清空待播。正在播放的歌曲和进度会保留。

- 1280×720 等横屏大屏优先展示当前曲目、播放/暂停、上一首、下一首，以及当前队列、最近播放和喜欢歌曲；首页不再加载在线电台、歌单和专辑首页流。
- 队列、最近播放和喜欢歌曲使用车机专用的大尺寸海报网格：1920×1080 为 5 列，1280×720 为 4 列，窄屏降为 3 列或 2 列。卡片保持大触控面积，可直接点按播放。
- “最近播放”读取 Folia 自己的播放记录，合并本机歌曲与当前在线账户最近七天的记录；未登录时读取游客在线记录，不再把“最近添加”当成播放历史。
- 首页队列只取当前位置附近的一小段，完整队列由队列按钮打开。最近播放最多 14 首，我喜欢和本地曲库每批显示 14 首，可点“加载更多”。从列表选曲会载入完整列表。
- 横屏首页左侧固定当前曲目、进度条、上一首、播放或暂停、下一首和队列入口。点封面打开播放页，未选曲时点封面进入搜索。右侧独立滚动，可切换最近播放、我喜欢和本地音乐。
- 车机控制台、播放页和实体媒体键的“上一首”始终切到上一曲，不沿用 TV 遥控器“播放超过三秒先回到当前曲开头”的重播语义。
- 车机播放控制栏可返回首页、切歌、暂停或继续、收藏和打开队列。首页和播放页的进度条支持点按、拖动及聚焦后左右键跳转 10 秒。
- 保留 TV 的几何方向键焦点系统；初始焦点为车机播放键，网格内可用上下左右键按屏幕位置移动。
- 播放页支持触屏：左滑切到下一首、右滑回到上一首，轻触画面显示标题、进度和传输控制。
- 「主题设置」内置「驾驶模式」大字主题，可与其他主题自由切换并持久化保存。模式内保留进度、播放键、收藏和队列，点封面可显示或隐藏当前歌词。
- 车机默认开启「无法播放时自动跳过」（下架、无音源、VIP/版权受限或本地文件缺失等情况倒计时 3 秒自动切歌，单轮最多连跳 3 首，需登录和网络错误仍停下提示），不再在设置页单独提供开关。
- 「设置 → 账号与平台」中已登录的平台支持直接点击「退出登录」。
- 「主题设置 → 日夜模式」支持原主题、日间、夜间、跟随系统、定时切换和纯黑。定时模式使用车机本地时间，默认 07:00 进入日间、19:00 进入夜间。可触屏输入时间，也可用方向键选择时间旁的按钮，按确认键每次调整 15 分钟。日夜选择和定时设置随车机外观配置一同保存。
- 播放页进入后控制层默认隐藏；车机控制层在 10 秒无操作后自动隐藏，每次触摸会重新计时。
- 弹窗支持右上角关闭、点空白处关闭和系统 Back。播放控制栏左侧的收起按钮可直接回到首页。
- 全量车机弹窗（账号登录、主题与光照、在线更新、播放队列悬浮抽屉、模块加载异常恢复）采用统一「座舱磨砂悬浮舱」视觉体系，原生适配日间、夜间与纯黑 OLED 三套光照模式。
- 车机模式天然使用 constrained 性能档：关闭轨道装饰、背景光斑和按钮弹性动画，降低持续渲染负担。
- 车机不再显示“后台播放/退出应用”确认层。Back 键逐层关闭弹窗、返回首页，首页再按一次直接退到后台，播放继续。

## 旧车机 WebView 兼容

部分 Android 11 车机的系统 WebView 仍停留在 Chromium 83。车机入口需要同时处理以下几类兼容问题：

- Capacitor 构建通过 `FOLIA_BUILD_TARGET=capacitor` 把 JS 目标设为 `chrome83`，同时把 `cssTarget` 设为 `chrome83`，避免压缩器重新生成旧 WebView 不识别的 `inset` 简写。
- 关键定位容器保留显式 `top/right/bottom/left`，`inset` 只作为现代浏览器的补充。
- `car.html` 在模块脚本之前同步加载 `public/carLegacyWebViewPolyfills.js`，补齐 `Object.hasOwn`、`Array/TypedArray.prototype.at`、`String.prototype.replaceAll`、`AbortSignal.timeout`、`crypto.randomUUID` 和 `Intl.Segmenter`。
- 车机冷启动时 WebView 可能把焦点自动放回首屏 Hero；`useCarInitialFocus` 在 5 秒内把焦点纠正到 `car-play`，首次键盘、指针或触摸输入后立即停止干预。
- Chromium 83 会忽略整个 `@layer` 块，Tailwind 的布局和视觉工具类因此全部失效；只有车机 Capacitor 构建会在打包阶段扁平化这些 cascade layers 并保留原声明顺序，播放页不会再把歌词压缩到左上角。手机、TV 与现代 Web 构建保留原有层叠语义。

车机首页和播放页的核心流程已在 Chromium 83 验证。播放页仍可能使用较新的 `color-mix()`、`@property`、容器查询或运行时注入的 mod 样式，这些高级视觉能力可能降级，不能据此保证所有主题和 mod 完整可用；更老的 WebView 也需单独验证。

## 本地音乐

进入“本地”后可导入音乐，使用 Android 系统文件选择器选择目录。曲库刷新后可直接点按曲目播放，复用现有本地曲库和原生回环 HTTP 播放能力。

## 构建

车机构建仅打包 `car.html` 和它使用的资源，并将同一入口复制为 `index.html` 供 Capacitor 使用。车机 PR 检查包含同步打包资源、资源校验、原生编译和 Gradle 单测。

车机通过 Omni 优先请求平台支持的最高音质，实际可播音质仍取决于歌曲和账号权限。顺序播放在线歌曲时，车机在当前歌曲即将结束前尝试解析下一首地址。离线或开启流量节省时不预取。

```powershell
$env:ANDROID_HOME = '<Android SDK 路径>'
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
$env:JAVA_HOME = '<JDK 21 路径>'

npm run typecheck
npm run test:unit -- test/unit/tv
npm run build:android:car:debug
```

APK 输出：

```text
android/app/build/outputs/apk/debug/app-debug.apk
```

开发时可用 `npm run dev:car` 打开 `/car.html`。`npm run build:android:tv:debug` 仍用于 TV 入口，两者共用同一 Android 工程。

## 在线更新

车机「设置 → 在线更新」通过 GitHub Releases 网页 Feed（`EDwinpzy/folia-android-car/releases.atom`）检查正式版本，并读取同 Release 发布的 `.apk.sha256` 校验文件，不依赖匿名 `api.github.com`（避免多车共用公网 IP 触发每小时 60 次限额 403）：

- 启动 15 秒后首次检查，之后每小时检查一次。自动下载默认开启，发现新版本后会下载并校验安装包。在命令面板关闭「车机自动更新」后，仍会收到新版本提示，并可手动下载安装。
- 元数据（`releases.atom` 和最新版本的 `.sha256`）优先请求 GitHub 直连（2 秒窗口，并附带防缓存时间戳参数与 `Cache-Control: no-cache`），未在窗口内返回即并发启动所有公共镜像竞速，GitHub 请求仍在继续参与；镜像返回的版本若不高于当前已装版本，会先暂存为兜底并等待仍在跑的 GitHub 官方源返回或超时，避免旧缓存镜像抢先误报“已是最新”。Atom 与 `.sha256` 两轮共享 15 秒总截止预算（单请求超时不超过 10 秒）；只取最高版本号对应的一条 Release，不再逐个历史版本串行拉取 `.sha256`。元数据用流式上限（1MB）读取且必须解析出完整非空车机 Feed；镜像/网络全部失败时明确报错并按当前语言本地化提示（DNS / 断网 / HTTP 异常与超时分开展示），不会误报“已是最新版本”。
- 自动更新只接受 `vA.B.C-android.N` 车机正式标签且附带 `Folia-Car-*.apk` 资产的正式 Release，忽略桌面 `vA.B.C` 标签、nightly 与 prerelease。
- 安装包下载按 GitHub 直连 → 镜像列表依次回退（单源总超时 5 分钟、流式体积上限 512MB、校验最终跳转 URL 仍为白名单主机），每个来源下载后都独立校验 SHA-256 摘要、包名 `top.izuna.foliamajor`、更高的 `versionCode` 以及签名证书与当前安装应用一致；镜像只作传输通道，无法伪造签名。签名、包名或版本号不一致属于确定性失败，立即终止并给出本地化原因，不会换镜像重复下载。
- 车机正式 Release 统一使用 `npm run build:android:car:release`（或单独执行 `npm run verify:android:car:release`）。`android/app/build.gradle` 会按 `-PfoliaKeystoreProperties` → `FOLIA_KEYSTORE_PROPERTIES` → `android/keystore.properties` → `~/.codex/release-keys/folia-android/keystore.properties` 自动定位正式密钥，无需手工拷贝到仓库；若未找到正式签名配置，`assembleRelease` / `bundleRelease` 会直接失败，同时门禁脚本会校验 `apksigner` 证书 SHA-256 必须为 `afcd43873b92b72e05d48ca5403b78771d8fb41fd4e320e2cf6e8d21c8adbade` 且非 debuggable（严禁用 debug 签名的 `app-debug.apk` 发正式版）。
- 自动下载完成后，已验证的安装包留在「设置 → 在线更新」。用户点按「立即安装」后才打开 Android 安装界面，首次安装授权也由这次操作触发。

## 验证边界

已可在 Android 构建中检查 Manifest、`MediaBrowserService`、`APP_MUSIC`、车机 Activity、语音搜索 action 和 APK 产物。浏览器或 TV 模拟器只能验证横屏布局、触控尺寸和方向键焦点，不能替代真实车机。

仍需真实设备验证：

- OEM 车机 Launcher 是否展示应用，以及默认音乐播放器设置的实际入口。
- 方向盘媒体键、蓝牙媒体键和系统语音助手的行为。
- Android Automotive OS 上的媒体浏览、驾驶限制和后台策略。
- 音频焦点、来电中断、倒车/熄屏时的播放行为。
- 不同屏幕尺寸、亮度、GPU 和车机 WebView 版本的性能与可读性。
- 方程豹 5 实车的小迪语音点歌、默认音乐应用列表和方向盘媒体键。

## 已知限制

- Android 车机本地曲库通过应用回环服务读取的文件优先交给前台服务中的 Media3 播放。退到桌面后，系统媒体会话可以直接暂停、播放和定位。
- 在线音频通过应用本地回环代理登记后同样可由 Media3 接管，同时通过 `TeeAudioProcessor` 向实时频谱主题提供 PCM 采样；原生播放无法接管、解码失败或仅支持 Blob 直连时，自动从当前进度回退到 WebView。
- 顺序和随机播放会在接近曲终时预取下一个在线音源。网络条件允许且页面可见时，已登记的 Android 回环代理流还会预读最多 384 KiB，Media3 切歌时读取同一份缓存。跳过预读或预读失败时仍按原方式打开音源。
- 车机音效中心支持 10 段均衡器、内置预设、自动防削波预留负增益、响度均衡与淡入淡出，在 Web Audio 与 Media3 (`CarAudioEffectsProcessor`) 两条路径同步生效；设置页同时提供导航混音策略（跟随系统 / 播报压低音量 / 播报暂停恢复），确保播报结束后不会擅自恢复用户手动暂停的音乐。
- 车机队列面板支持总时长统计、队列内搜索（保留真实索引）、待播区插队/上下移/拖拽排序/移除/清空，以及一键另存为在线或本地歌单。
- 车机首屏静态包已剥离桌面播放与 HiFi 子图，繁简转换词典与非默认语言按需加载，静态预加载 JS 控制在 2 MiB 以内。
- 正在播放、缓冲或暂时失去音频焦点的 Media3 会话在移除车机任务后继续保留。已暂停时划掉任务会结束服务。页面重建后按歌曲标识接回原生播放器，保留实际进度和暂停状态。
- Android 回收进程后，只有系统主动重建播放服务、同一次开机内最近 45 秒有播放记录、未检测到其他音乐或通话时，才尝试续播当前曲目。播放中约每 10 秒加密保存一次断点，恢复时可能回退数秒。断点仅保存在应用私有的免备份目录，暂停、结束、切歌或停止时清除。需额外请求头的音源、失效链接、仅由 WebView 播放的音源不能保证恢复。
- 页面完全销毁时，原生服务可以继续播放已准备好的队列（最多 16 首，含当前曲目），支持上一首、下一首和单曲循环。在线音源仅使用已经预取且仍有效的地址。遇到尚未解析的音源、超出已准备的范围或系统禁止服务重启时，需要重新打开应用。
- `APP_MUSIC` 能被系统发现不等于 OEM 会把它列为默认音乐应用；部分车机只在自己的媒体中心或语音助手中维护默认播放器。
- 比亚迪 DiLink 的私有语音点歌 API 未公开；本应用只能保证标准媒体控制，以及车机主动调用标准媒体搜索时的点歌。
