# 运行模式：TUN 与 eBPF

WrtBox 支持两种透明代理入站：`tun` 与 `ebpf`。二者接管同一批流量，互斥使用；当前生效的一种显示在首页「服务状态 → 运行模式」。本文说明两条路径的机制、约束与选择依据。

## 机制

```
tun    内核网络栈 ──► nftables / 策略路由 ──► tun 设备 ──► sing-box
ebpf   内核钩子（本机 cgroup、转发侧 TC）──────────────► sing-box
```

`tun` 依赖一条虚拟网卡：流量先被 nftables 与策略路由导向该设备，再由 sing-box 从设备读取。`ebpf` 不创建任何网络设备，包在内核钩子处完成重定向后直接投递到 socket。

## 对比

| 维度 | tun | ebpf |
| :--- | :--- | :--- |
| 接管位置 | nftables + 策略路由 | 本机 cgroup 钩子、转发侧 TC |
| 内核对象 | 虚拟网卡、路由表、fwmark、nft 规则 | 无设备、无 nft 表、无路由改动 |
| 用户态拷贝 | 每包经虚拟网卡进出一次 | 无 |
| 匹配维度 | 端口、目标地址 | 端口、地址、cgroup、UID、源 MAC |
| 前置条件 | `/dev/net/tun`、nftables | 匹配的 BPF/TC 内核配置、cgroup v2 |
| 来源 | 上游正式入站，文档公开 | reF1nd 分支引入，需对应构建，字段以该分支文档为准 |
| 运行观测 | 设备计数、nft 计数器 | `tools ebpf status`、`api ebpf`；`bpftool`、`tc`、`libbpf`、`clang` 均非必需 |

## 共同点与约束

分流、出站、DNS、fakeip 由 `route` 与 `dns` 决定，与模式无关。差异集中在以下五点。

- **互斥**：`auto_route` / `auto_redirect` / `strict_route` 是 `tun` 专有字段；两条路径同时启用会争抢同一批流量。
- **单实例**：一个配置中只允许一个 `ebpf` 入站启用 `local`。
- **本机 ICMP**：`local` 的 `cgroup` 数据面没有包钩子，路由器自身 ping fakeip 地址无回应；客户端侧与 `tun` 一致，`socket_assign` 数据面不受此限。
- **分片报文**：IPv4 分片与非原子 IPv6 分片缺少完整五元组，不参与重定向。`udp_fragment` 只影响代理侧回包，不改变这一点。
- **转发与 NAT**：`ebpf` 的 shared 路径不做 NAT，也不开启 IP 转发、DHCP、RA。设备充当网关时须在上游接口启用 masquerade，否则旁路流量的回程会绕开本机。

## 配置

`tun`

```json
{ "type": "tun", "tag": "tun-in", "interface_name": "tun0",
  "auto_route": true, "auto_redirect": true }
```

`ebpf`

```json
{ "type": "ebpf", "tag": "ebpf-in",
  "local":  { "enabled": true, "data_plane": "cgroup" },
  "shared": { "enabled": true, "data_plane": "packet_rewrite",
              "interface": ["br-lan"], "default_interface": true } }
```

`interface` 填承载客户端流量的接口，OpenWrt 默认是 LAN 网桥 `br-lan`，按实际拓扑替换。

`default_interface` 用于被挂载接口同时是默认上游的场景（单网口旁路由、单臂网关）。不开启时该接口会被视为上游而跳过，shared 路径不挂载。

`data_plane` 两条路径各自独立，常用组合：

| local | shared | 说明 |
| :--- | :--- | :--- |
| `cgroup` | `packet_rewrite` | 默认组合，兼容性优先 |
| `cgroup` | `socket_assign` | 转发侧改用独立命名空间，支持 raw-IP、PPP/PPPoE 与隧道链路 |
| `socket_assign` | `packet_rewrite` | 本机侧改用分配命名空间 |
| `socket_assign` | `socket_assign` | 两侧共用分配引擎，能力要求最高 |

`socket_assign` 需 netns/veth 支持与创建命名空间的权限；旧名 `tc` 已迁移至此名，不是别名。

切换模式后，`route.rules` 中引用入站 tag 的规则需同步改名。

## 前置检查

```sh
sing-box tools ebpf status --interface br-lan
```

覆盖内核 BPF/TC 配置、cgroup v2、挂载机制与接口二层帧格式，全部 PASS 再切换。探针通过不代表启动必然成功——真实挂载还会校验接口与命名空间，建议在可回滚的窗口内切换。

## 选择

| 条件 | 模式 |
| :--- | :--- |
| 追求兼容性，或不掌握目标内核配置 | `tun` |
| 内核具备 BPF JIT 与 cgroup v2，希望减少内核中间对象 | `ebpf` |
| 需要按 UID / cgroup 精细分流 | `ebpf` |
| 内核较旧、模块被裁剪、容器化或虚拟化环境 | `tun` |

两者代理吞吐上限一致，瓶颈通常在出口节点；`ebpf` 减少的是内核对象与拷贝次数，不是链路带宽。
