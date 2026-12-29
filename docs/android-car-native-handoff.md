# Folia 车机原生播放交接

## 当前范围

- 车机本地曲库中由应用回环服务提供的音频优先使用 Media3 1.8.0，由 Android 前台媒体服务持有播放器。
- 返回桌面后，系统媒体会话可以直接播放、暂停和定位。临时失焦可以恢复播放，用户主动暂停会取消续播。
- 取不到原生服务或原生解码失败时，释放对应的原生请求并回退到 WebView，保留可用的进度和播放意图。在线曲目和 Blob 音频沿用 WebView 播放。
- WebView 渲染进程退出后释放旧播放器，页面重建按现有断点恢复逻辑等待用户继续。原生播放通过现有媒体观察接口计入最近播放。
- 任务分支为 `codex/car-recovery`，本轮验收基于该分支。主线已推进至 `96d21bed1`。主线与本轮都修改了 `android/app/build.gradle`、`MainActivity.java`、`TvControlDock.tsx` 和 `carCockpit.spec.ts`。后续合并前需要核对重叠改动，并在合并结果上重跑本页测试。工作树在 `C:/Users/63054/.codex/worktrees/car-recovery/folia-android-car`。

## 代码入口

| 位置 | 职责 |
| --- | --- |
| `android/app/src/main/java/top/izuna/foliamajor/CarAudioEngine.java` | Media3 音频、音频焦点和音频输出变化处理 |
| `android/app/src/main/java/top/izuna/foliamajor/FoliaPlaybackService.java` | 播放器生命周期、媒体会话、通知和小组件状态 |
| `android/app/src/main/java/top/izuna/foliamajor/FoliaNativePlugin.java` | 车机本地音源交接和按请求隔离的控制命令 |
| `src/car/carNativeAudio.ts` | 原生接管、状态同步、切歌撤销和 WebView 回退 |
| `src/tv/hooks/useTvAudioTransport.ts` | 音频路径切换、进度和媒体观察 |
| `test/unit/tv/carNativeAudio.test.ts` | 限制源类型、异步取消、暂停定位、回退和进度保留 |
| `android/app/src/androidTest/java/top/izuna/foliamajor/CarAudioEngineTest.java` | Android 原生播放、音频焦点、后台媒体控制和损坏文件 |

## 复测方式

从任务工作树执行。Android SDK、JDK 21 和测试设备准备方法见 [车机开发文档](android-car.md)。

```powershell
npm run typecheck
npm run dedicatus
npm run codemap:check
npm run test:unit -- test/unit/tv test/unit/i18n test/unit/explore
npm run test:ui -- test/ui/carCockpit.spec.ts
npm run build:android:car:debug

Push-Location android
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebugAndroidTest --console=plain
Pop-Location

# 将 serial 替换为隔离测试设备。使用同签名调试版可以保留设备内测试数据。
$adb = "$env:ANDROID_HOME\platform-tools\adb.exe"
$serial = 'emulator-5582'
& $adb -s $serial install -r android/app/build/outputs/apk/debug/app-debug.apk
& $adb -s $serial install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
& $adb -s $serial shell am instrument -w -e class top.izuna.foliamajor.CarAudioEngineTest top.izuna.foliamajor.test/androidx.test.runner.AndroidJUnitRunner
```

## 验收证据

- 最终代码通过类型检查、模块边界、代码地图、改动范围 lint、351 项前端单测、6 项 Android JVM 单测、4 项 Android 仪器用例和 9 项车机浏览器用例。调试 APK 构建成功。
- 断点浏览器用例曾卡在等待整页 load。测试现隔离外部封面请求，重载后直接验证曲目、暂停状态和音频位置。定向重复两次通过。
- Android 回归曾发现 WebView 退出后排队的 HTTP 请求可能到达已关闭的执行器。桥接层现在拒绝这类请求，修复后的仪器测试通过。
- 最新调试版在原生独占播放时更新了最近播放的时间戳，切到 Android 桌面后继续播放，系统暂停键生效。

- Android 15 模拟器使用自制静音文件。车机本地曲目从约 49 秒续播，返回桌面后播放继续，系统暂停和播放均在约 63 秒生效。切歌时旧播放器释放，新曲目从头播放。
- 在隔离模拟器内损坏测试音频。Media3 日志显示解码失败和实例释放，随后确认同一曲目由 WebView 接管，音频进度更新。单测覆盖错误快照中的最新位置和暂停意图。
- 仪器测试覆盖受控的短暂音频焦点中断。车机原生播放仍需方程豹 5 实车核对小迪、导航播报、来电、蓝牙、方向盘按键、息屏与长时间后台。

## 交接边界

- 用户划掉任务会结束当前播放服务。应用被系统结束后只恢复断点。
- 路线回退依赖 WebView 对源的支持。若两种播放器都无法读取，车机按现有错误提示和可选跳过设置处理。
- 本轮范围仅到原生播放和回归。后续优化按用户重新授权推进。
- 分支推送与正式发布是独立流程。调试 APK 用于验收，正式发布需按项目签名和实车门禁执行。
