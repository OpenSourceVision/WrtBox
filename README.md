# luci-app-wrtbox

OpenWrt 25+（`apk` 包管理体系）专用 LuCI 插件，用于管理 **`reF1nd/sing-box-releases`** 社区版内核、GitHub CDN 加速更新、以及基于 **sing-box JSON** 的本地配置与远程订阅热重载。

## 核心特性

- **独立目录内核管理**：社区版内核默认安装至 `/usr/libexec/wrtbox/sing-box`（可在界面自定义为 `/tmp/wrtbox/sing-box` 或外置存储路径），**不覆盖系统内置 `/usr/bin/sing-box`**，不破坏 `apk` 包依赖。
- **正式版 / 测试版频道切换**：支持从 `reF1nd/sing-box-releases` 拉取 **正式版（Stable）** 或 **测试版（Pre-release / Alpha）**，自动识别设备架构与 x86_64 AVX2 指令集（`amd64-v1` / `amd64-v3` / `arm64` / `armv7` 等），并执行二进制冒烟校验与原子替换。
- **GitHub CDN 加速 + 双路兜底**：内置常用镜像前缀并支持自定义 Cloudflare Workers 地址；API 请求受限时自动降级走 `releases.atom` + CDN 解析，且可选自动加速配置内部的 `rule_set` / `external_ui_download_url` 链接。
- **纯 sing-box JSON 配置与订阅管理**：支持上传本地 JSON、在线编辑校验、添加远程 sing-box JSON 订阅与定时自动更新；每次切换或更新前自动调用 `sing-box check` 校验，失败保留旧配置自动回滚，防止断网。
- **尊重配置文件入站模式**：自动识别 `tun` / `tproxy` / `redirect` / `mixed` 等入站模式；检测到 `tun` 时可选在隔离的 `nftables` 表（`inet wrtbox_tun`）自动放行网卡流量，不干涉其他入站模式。
- **OpenWrt 25+ 纯插件打包**：`LUCI_PKGARCH:=all`，不打包内核二进制，单包全架构通用。

## 安装方法（OpenWrt 25.12+）

从 GitHub Actions Artifact 或 Releases 下载 `luci-app-wrtbox-*.apk` 上传至路由器后执行：

```sh
apk add --allow-untrusted ./luci-app-wrtbox-*.apk
```

安装完成后刷新 LuCI 页面，在 **服务 -> WRTBox** 中进入管理界面。
