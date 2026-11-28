<div align="center">

# luci-app-wrtbox


**专为 OpenWrt 25+ 打造的 sing-box 社区版网页管理插件**

[![OpenWrt](https://img.shields.io/badge/OpenWrt-25%2B%20(apk)-00B5E2?style=flat-square&logo=openwrt&logoColor=white)](https://openwrt.org/)
[![Core](https://img.shields.io/badge/Core-reF1nd%2Fsing--box-6E44FF?style=flat-square)](https://github.com/reF1nd/sing-box-releases)
[![Package](https://img.shields.io/badge/Package-all%20(.apk)-2EA44F?style=flat-square)](#安装方式)
[![License](https://img.shields.io/badge/License-Apache--2.0-orange?style=flat-square)](Makefile)

</div>

---

## 安装方式

> [!IMPORTANT]
> **适用系统**：**OpenWrt 25.x.x 及以上版本**  
> 本插件采用 **`apk` 安装包格式，全架构通用（x86_64 / ARM64 / ARM 等平台均可直接安装）**，内核会在网页端按设备架构自动匹配下载。

1. 从本项目的 **Releases** 或 **Actions** 下载 `luci-app-wrtbox-*.apk` 安装包。
2. 上传到路由器 `/tmp` 目录后，在终端运行：

```sh
apk add --allow-untrusted /tmp/luci-app-wrtbox-*.apk
```

3. 刷新路由器后台页面，进入 **服务 → WrtBox** 即可使用。

---

## 目录说明

| 用途 | 路径 |
| :--- | :--- |
| **内核位置（默认）** | `/usr/libexec/wrtbox/sing-box`（可在设置中自定义） |
| **配置文件目录** | `/etc/wrtbox/profiles/`（存放上传或订阅拉取的 JSON） |
| **当前运行配置** | `/etc/wrtbox/active.json`（失败回滚备份为 `active.json.bak`） |
| **插件设置文件** | `/etc/config/wrtbox` |
