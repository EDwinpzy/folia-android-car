# Folia for Android 车机版文档

本目录是 `folia-android-car` 的文档索引。根目录 [README](../README.md) 提供产品概览与车机快速入口；Android 容器与构建说明见 [ANDROID_PORT.md](../ANDROID_PORT.md)；开发规范见 [AGENTS.md](../AGENTS.md)。

> 本仓库是面向 Android 车机（Capacitor）的独立 fork，以 `car.html`、`src/car/` 与 `android/` 为主要交付目标。`electron/`、`deploy/`、`packaging/`、`api/`、`worker/`、`sync-server/` 等目录及对应文档继承自上游 `folia-major`，保留用于共享逻辑与上游同步，并非本仓库的主要发布目标。

## 目录职责速查

| 目录 / 入口 | 职责 | 归属 |
| --- | --- | --- |
| `car.html`、`src/car/` | Android 车机官方前端入口与座舱交互 | 本仓库主目标 |
| `android/` | Capacitor Android 宿主、`EntryActivity` / `CarActivity`、媒体服务与在线更新插件 | 本仓库主目标 |
| `src/tv/`、`src/nativeBridge/`、`src/services/` | 共用播放基元、Android 原生桥与 Omni 在线音乐服务 | 本仓库核心依赖 |
| `test/` | 单元测试（`test/unit/`）、组件与页面测试（`test/component/`、`test/ui/`）及手动脚本（`test/manual/`） | 全仓测试 |
| `docs/`、`skills/` | 项目文档与仓库内开发/测试 skill | 文档与规范 |
| `dev/`、`build/`、`shared/` | 构建脚本、Dedicatus 静态检查、代码地图生成与共享工具 | 工程基础设施 |
| `electron/`、`deploy/`、`packaging/`、`api/`、`api-ts/`、`worker/`、`sync-server/`、`mods/`、`native/` | 桌面端、Docker、打包、云函数与模组支持 | 继承自上游（非本仓库主发布目标） |

## 入门与构建

- [Android 车机版](android-car.md)：车机入口、系统媒体浏览器、默认播放器边界、在线更新与验证范围。
- [Android 移植与构建](../ANDROID_PORT.md)：Capacitor 容器、构建步骤、平台桥与 QQ 接口形态说明。
- [技术与开发说明](technical.md)：本地开发、环境变量、Web 部署、Stage API 和常用脚本。
- [代码地图](CODEMAP.md)：由 TypeScript 编译器生成的模块分布、枢纽模块和动态注册点；生成规则见文件头。

## 功能与平台接入

- [本地音乐库管理](local-library-management.md)：导入、扫描、匹配、歌单和缓存。
- [酷狗与 Omni 能力对齐](kugou-omni-capability-alignment.md)：provider 能力和调用链。
- [酷狗：标准版与概念版支持方案](kugou-concept-and-standard.md)：酷狗双版本账号、权益与接口策略。
- [酷狗接口文档](ku-go-api-docs.md)：上游脚本接口与请求字段参考。
- [QQ 音乐部署](qq-music-deployment.md)：Vercel、Cloudflare、Docker 和裸 Node.js 形态。
- [飞牛音乐服务器协议](fnmusic-protocol.md)：飞牛音乐服务端接口与协议说明。
- [波点音乐桌面接入](bodian.md)：独立 provider、受限 IPC 和服务边界。
- [Spotify：用 Soloist 播放](spotify-soloist.md)：桌面端 Spotify Soloist 播放链路说明。
- [歌词接口](lyric-api.md)：Electron 桌面端本机只读歌词 API。
- [壁纸模式](wallpaper-mode.md)：桌面端窗口层级、交互与平台差异。
- [Ponder 教程清单](ponder-plan.md) 与 [Ponder 文案对照](ponder-copy.md)：思索教程覆盖面和中文文案维护。

## 开发与架构

- [音乐库 core 与 UI suites](library-suites.md)：headless core、UI suite 和实现边界。
- [分析服务重构计划](analysis-service-plan.md)：音频分析服务的架构拆分与演进规划。
- [客户端日志](client-logging.md)：renderer 日志的写入和读取方式。
- [Automix 内存优化](automix-memory-optimization.md)：内存诊断、运行时边界和后续工作。
- [Linux 字形缓存 fd 泄漏](linux-glyph-cache-fd-leak.md)：已定位问题的机制与修复开关。

## 模组与历史记录

- [Folium 快速上手](folium/quickstart.md)：从零创建并运行第一个模组。
- [Folium API 参考](folium/api.md)：由契约文件生成的公开类型参考。
- [Folium 模组开发与贡献](folium/contributing.md)：开发、调试、发布和审查。
- [Folium 首页页面](folium/home-tabs.md)：首页注册表和页面容器。
- [车机版优化交接文档（历史）](android-car-native-handoff.md)：`codex/car-recovery` 阶段（含原生播放、驾驶模式、日夜模式）的详细交接记录；对应改动已于 `0.7.27-android.467` 合入主线。
- [旧视图弃用与迁移](chore/legacy-view-deprecation.md)：旧首页与列表视图的保留范围。
- [已知非 Bug 问题](chore/known-non-bug-issues.md)：容易误判为回归的环境问题。
- [macOS 应用损坏提示](desktop/macos-app-damaged.md)：上游桌面版的 Gatekeeper 说明。

## 文档维护

- 新增文档时，先更新本索引，再从根 README 或相关代码附近添加入口。
- `docs/CODEMAP.md` 和 `docs/folium/api.md` 由生成器产出，不手工改写；修改源文件后按对应脚本（`npm run codemap`、`npm run folium:api`）重新生成。
- 仓库中保留了继承自上游的 `deploy/docker/` 与 `packaging/` 目录，但本仓库不维护桌面/Docker 发布流程；相关上游发布说明以 [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) 为准。
