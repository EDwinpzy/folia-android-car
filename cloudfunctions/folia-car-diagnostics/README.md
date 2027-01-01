# 车机媒体诊断接收端

此普通云函数通过 CloudBase HTTP 网关接收车机报告。客户端点击「获取并上传媒体诊断」后采集并发送，服务端校验字段并写入 PostgreSQL。只有成功写入后才返回回执。

部署顺序

1. 在目标 CloudBase 环境应用 `cloudbase/migrations/20270101053600_add_car_media_diagnostics.sql`。
2. 从 `cloudfunctions/folia-car-diagnostics/` 部署名为 `folia-car-diagnostics` 的普通云函数，安装依赖。
3. 在 HTTP 网关增加 `/folia-car-diagnostics` 路由，指向该函数，配置每秒和单 IP 请求限制。核验函数运行身份可写入诊断表。
4. 将 HTTPS 地址填写到 `android/app/src/main/res/values/car_media_diagnostics.xml`，使用模拟报告验证写入和回执后再分发车机应用。

报告包含可见音乐应用和服务名称、系统版本及媒体状态。表启用行级安全，匿名和登录客户端均无读写权限。写入函数限制每分钟 60 条、每天 1000 条，单条报告不超过 128 KiB。报告保留在私有表中，按需由管理员清理。
