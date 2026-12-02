# 运行模式：TUN 与 eBPF

`tun` 与 `ebpf` 不是两套功能，而是同一个内核里两个不同的拦截点。能不能用、用哪个，取决于内核提供了什么——BPF JIT、cgroup v2、TC、netns——与封装层无关。当前生效的一个显示在首页「服务状态 → 运行模式」。

## 拦截点

```
tun   包走完路由与 netfilter ──► 虚拟网卡 ──► sing-box

ebpf  ├ 本机流量  cgroup socket 钩子（连接/地址阶段，不经包路径）──► sing-box
      └ 转发流量  下游接口 TC ingress（包级重定向）──────────────► sing-box
```

`tun` 需要先让内核把包交给一块虚拟网卡：建设备、写路由、打 fwmark、下 nft 规则。包从设备读出时已经过完整协议栈，用户态为此多付一次拷贝。

`ebpf` 不建设备、不改路由，在内核更靠前的位置改变目的地，回程由同一套钩子还原。代价是钩子能看到的上下文有限——下文所有约束都由此而来。

## 差异

| 维度 | tun | ebpf |
| :--- | :--- | :--- |
| 拦截位置 | 协议栈之上，经 nftables 与策略路由导向 | 本机 cgroup socket 钩子、转发侧 TC ingress |
| 内核对象 | 虚拟网卡、路由表、fwmark、nft 规则 | 无设备、无路由改动、无 nft 表 |
| 用户态拷贝 | 每包经虚拟网卡进出一次 | 无 |
| 可见信息 | 端口、目标地址 | 端口、地址、cgroup、UID、源 MAC |
| 内核能力 | `/dev/net/tun`、nftables | BPF JIT、cgroup v2、TC、按数据面另需 netns/veth |
| 运行观测 | 设备计数、nft 计数器 | `tools ebpf status`、`api ebpf` |

两个入站都不依赖 `bpftool`、`tc`、`ip`、libbpf、clang 参与运行；缺能力时启动显式失败，不会静默换路径。

## 约束

分流、出站、DNS、fakeip 由 `route` 与 `dns` 决定，与模式无关。剩下的差异都能追到拦截点：

- **本机 ICMP**：本机侧走 `cgroup` 时只有 socket 钩子，没有包钩子，路由器自身 ping fakeip 地址不会得到回应；`socket_assign` 与转发侧走各自包路径，不受此限。
- **分片报文**：IPv4 分片与非原子 IPv6 分片拿不到完整五元组，不参与重定向。`udp_fragment` 只作用于代理侧回包，不改变这一点。
- **不做转发面工作**：`shared` 只把命中的包交给透明监听并还原回程，不提供 NAT、IP 转发、DHCP、RA。设备作为网关时，这些仍由系统自身配置承担。
- **单实例**：一个配置只允许一个 `ebpf` 入站启用 `local`。
- **互斥**：同一批包只能有一个重定向点。`auto_route` / `auto_redirect` / `strict_route` 属于 `tun`，两条路径同时启用会让同一包被两处改写。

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

`default_interface` 用于被挂载接口同时是默认上游的场景（单网口旁路由、单臂网关）：不开时该接口被当作上游跳过，`shared` 不挂载。

`data_plane` 两侧各自独立：

| local | shared | 机制 |
| :--- | :--- | :--- |
| `cgroup` | `packet_rewrite` | 默认组合，兼容性优先 |
| `cgroup` | `socket_assign` | 转发侧改用独立命名空间，支持 raw-IP、PPP/PPPoE 与隧道链路 |
| `socket_assign` | `packet_rewrite` | 本机侧改用分配命名空间 |
| `socket_assign` | `socket_assign` | 两侧共用分配引擎，内核能力要求最高 |

`socket_assign` 需 netns/veth 与创建命名空间的权限；旧名 `tc` 已迁移至此名，不是别名。

切换模式后，`route.rules` 中引用入站 tag 的规则需同步改名。

## 前置检查

```sh
sing-box tools ebpf status --interface br-lan
```

覆盖内核 BPF/TC 配置、cgroup v2、挂载机制与接口二层帧格式，全部 PASS 再切换。探针不真正挂载，通过也不代表启动必然成功——真实挂载还会校验接口与命名空间，建议在可回滚的窗口内切换。

## 选择

| 条件 | 模式 |
| :--- | :--- |
| 内核较旧、模块被裁剪、容器化或虚拟化环境 | `tun` |
| 不掌握目标内核配置，以兼容性为先 | `tun` |
| 内核具备 BPF JIT 与 cgroup v2，希望省掉设备与路由改动 | `ebpf` |
| 需要按 UID / cgroup 精细分流 | `ebpf` |

两者代理吞吐上限一致，瓶颈通常在出口节点；`ebpf` 省掉的是内核中间对象与拷贝次数，不是链路带宽。
