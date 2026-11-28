<div align="center">

# WRTBox (`luci-app-wrtbox`)

**专为 OpenWrt 25+ 打造的 sing-box 社区版网页管理插件**

[![OpenWrt](https://img.shields.io/badge/OpenWrt-25%2B%20(apk)-00B5E2?style=flat-square&logo=openwrt&logoColor=white)](https://openwrt.org/)
[![Core](https://img.shields.io/badge/Core-reF1nd%2Fsing--box-6E44FF?style=flat-square)](https://github.com/reF1nd/sing-box-releases)
[![Package](https://img.shields.io/badge/Package-all%20(.apk)-2EA44F?style=flat-square)](#安装方式)
[![License](https://img.shields.io/badge/License-Apache--2.0-orange?style=flat-square)](Makefile)

</div>

---


---

## 主要功能

- **内核目录**  
  内核默认放在 `/usr/libexec/wrtbox/sing-box`
- **版本切换**  
  一键从社区版仓库拉取最新 **正式版** 或 **测试版** 内核，自动识别路由器 CPU 架构（含 x86 指令集检测）。
- **GitHub 下载 CDN 加速**  
  内置常用加速节点，也支持填写你自己的加速域名，并支持失败自动回退直连。配置里的规则集链接也能顺便加速。
- **纯 sing-box JSON 配置与订阅**  
  支持直接上传 JSON 文件、网页在线修改、添加远程 sing-box JSON 订阅链接并定时自动更新。
- **改配置不断网（安全热重载）**  
  每次切换或更新配置前，都会先用内核自动检查语法；检查不通过会自动保留旧配置，不用担心改错配置导致路由器失联。
- **跟着你的配置文件走**  
  插件不乱改你的代理模式。如果配置里用到了 `tun` 网卡，插件会自动在防火墙里帮它放行流量，开箱省心。

---

## 安装方式

> **适用系统**：OpenWrt 25.12 及以上版本（使用 `apk` 安装包格式，全架构通用）。

1. 从本项目的 **Actions** 或 **Releases** 下载 `luci-app-wrtbox-*.apk` 安装包。
2. 将安装包上传到路由器（例如 `/tmp` 目录），在终端运行：

```sh
apk add --allow-untrusted /tmp/luci-app-wrtbox-*.apk
```

3. 刷新路由器后台页面，在菜单 **服务 → WRTBox** 即可进入使用。

---

## 快速上手

1. **下载内核**：进入 **状态概览**，选择「正式版」或「测试版」，点击 **下载并安装内核**（如国内拉取慢，可先在 **基本设置 → CDN 加速** 测试或更换节点）。
2. **导入配置**：进入 **配置与订阅**，上传本地 `.json` 配置文件，或添加你的 `sing-box JSON` 订阅链接，点击 **激活**。
3. **启动服务**：回到 **状态概览**，点击 **启动**（并在基本设置中勾选「启用服务」实现开机自启）。

---

## 手动构建安装包

本项目已配置 GitHub Actions 手动编译工作流（不会在每次提交时自动运行）：

1. 进入仓库顶部的 **Actions** 页面；
2. 在左侧选择 **Build OpenWrt 25+ APK**；
3. 点击右侧 **Run workflow**（可留空版本号自动匹配最新 OpenWrt 25.12.x，也可按需勾选顺便发布 Release）；
4. 等待编译完成后，在任务详情页底部下载 `.apk` 产物即可。
