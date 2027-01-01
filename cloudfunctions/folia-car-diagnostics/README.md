# 车机媒体诊断接收端

此普通云函数通过 CloudBase HTTP 网关接收车机报告。客户端点击「获取并上传媒体诊断」后采集并发送，服务端校验字段并写入 PostgreSQL。只有成功写入后才返回回执。

部署顺序

1. 在目标 CloudBase 环境应用 `cloudbase/migrations/20270101053600_add_car_media_diagnostics.sql`。
2. 从 `cloudfunctions/folia-car-diagnostics/` 部署名为 `folia-car-diagnostics` 的普通云函数，安装依赖。
3. 在 HTTP 网关增加 `/folia-car-diagnostics` 路由，指向该函数，配置每秒和单 IP 请求限制。核验函数运行身份可写入诊断表。
4. 将 HTTPS 地址填写到 `android/app/src/main/res/values/car_media_diagnostics.xml`，使用模拟报告验证写入和回执后再分发车机应用。

报告包含可见音乐应用和服务名称、系统版本及媒体状态。表启用行级安全，匿名和登录客户端均无读写权限。写入函数限制每分钟 60 条、每天 1000 条，单条报告不超过 128 KiB。报告保留在私有表中，按需由管理员清理。

## DiLink 报告 v2

接收端兼容 v1。v2 的 center 字段记录 com.byd.mediacenter 的版本及标准 Intent 匹配结果。music、player、search、viewAudio、browser、mediaButton 分别对应音乐分类、播放器、语音点歌、音频查看、媒体浏览服务和静态媒体按键接收器。匹配仅表示有导出组件，不能证明有调用权限或支持第三方音源注册。

events 按发生顺序排列，每项为 [距采集秒数, 事件, 来源分类]。仅保留本进程最近 15 分钟至多 32 条。byd 表示原厂媒体中心，systemUI 表示系统界面。browse 表示请求根目录，控制回调与音频焦点丢失、播放抑制分别记录。焦点变化不能确定新音源。诊断时先播放 Folia，再打开原厂音源菜单，切换到蓝牙或收音机，然后返回 Folia 上传。进程重启会清空事件。
