<div align="center">

# luci-app-wrtbox

[![OpenWrt](https://img.shields.io/badge/OpenWrt-25%2B%20(apk)-00B5E2?style=flat-square&logo=openwrt&logoColor=white)](https://openwrt.org/)
[![Core](https://img.shields.io/badge/Core-reF1nd%2Fsing--box-6E44FF?style=flat-square)](https://github.com/reF1nd/sing-box-releases)
[![License](https://img.shields.io/badge/License-Apache--2.0-orange?style=flat-square)](Makefile)

</div>

               OpenWrt 25+ 的 sing-box 面板。全架构通装，内核按设备架构自动匹配。

## 安装

从 [Releases](https://github.com/OpenSourceVision/WrtBox/releases) 下载 `luci-app-wrtbox-*.apk`，上传到 `/tmp`：

```sh
apk add --allow-untrusted /tmp/luci-app-wrtbox-*.apk
```

## 依赖

安装后自动检测补齐，已装跳过、源里有则装、内核已内建则记 `n/a`；固件升级后下次启动重新检测。

| 场景 | 依赖 |
| :--- | :--- |
| TUN | `kmod-tun` `nftables` `ip-full` |
| eBPF | `kmod-veth` `kmod-sched-core` `kmod-sched` |
| TProxy | `kmod-nft-tproxy` `kmod-nft-socket` `kmod-nft-queue` |
| 通用 | `kmod-inet-diag` `ca-bundle` |

```sh
apk update && apk add kmod-tun kmod-inet-diag kmod-veth kmod-sched-core kmod-sched \
  kmod-nft-tproxy kmod-nft-socket kmod-nft-queue ip-full
```

`kmod-*` 须与固件内核严格一致，请用本机包管理器安装，不要跨设备拷贝。

## 卸载

```sh
# CDN
wget -qO- https://cdn.jsdelivr.net/gh/OpenSourceVision/WrtBox@main/uninstall.sh | sh

# 直连
wget -qO- https://raw.githubusercontent.com/OpenSourceVision/WrtBox/main/uninstall.sh | sh
```

清掉包、配置、订阅、内核、计划任务、nft 表与缓存，依赖包保留。CDN 与直连都不通时，给 raw 地址加 `https://ghfast.top/` 前缀；`-n` 演练、`-y` 免确认、`-k` 留配置、`-b` 先备份到 `/root`。jsDelivr 有缓存，脚本更新后可能滞后数小时。

## 目录

| 用途 | 路径 |
| :--- | :--- |
| 内核 | `/usr/libexec/wrtbox/sing-box` |
| 配置 | `/etc/wrtbox/profiles/` |
| 运行配置 | `/etc/wrtbox/active.json` |
| 插件设置 | `/etc/config/wrtbox` |
