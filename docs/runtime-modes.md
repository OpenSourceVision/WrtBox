# 运行模式：TUN 与 eBPF

sing-box 有两条把流量接进代理的路径。插件都支持，当前生效的那条显示在首页「服务状态 → 运行模式」。

```
TUN    应用 ──► nftables tproxy ──► tun0 ──► sing-box ──► 出站
eBPF   应用 ──► cgroup / TC 钩子 ──────────► sing-box ──► 出站
```

## 对比

| | TUN + auto_redirect | eBPF |
| :--- | :--- | :--- |
| 拦截点 | nftables tproxy + 策略路由 | 本机 cgroup，LAN 侧 TC（tcx / clsact） |
| 内核对象 | 虚拟网卡、fwmark、`inet wrtbox_tun` 表 | 不建设备、不建 nft 表、不改路由 |
| 数据拷贝 | 经虚拟网卡在用户态与内核间往返 | 内核内改写后直接投递 socket |
| 匹配粒度 | 端口、地址 | cgroup、UID、源 CIDR、源 MAC |
| 成熟度 | 正式特性，长期验证 | 实验性，字段随 alpha 版本变动 |
| 内核要求 | `/dev/net/tun` | BPF JIT、cgroup v2、TCX 或 clsact |
| 文档 | 上游公开文档 | 仅 fork 分支 `docs/configuration/inbound/ebpf.md` |

## 行为差异

- **本机 ping fakeip**：TUN 两侧都响应；eBPF 只有 LAN 侧响应，本机侧挂的是 cgroup，没有包钩子。
- **分片报文**：eBPF 下 IPv4 分片与非原子 IPv6 分片拿不到完整五元组，直接放行。
- **旁路由回程**：eBPF 的 shared 路径不做 NAT 与转发，依赖上游接口已开 masquerade。
- **互斥**：`auto_route` / `auto_redirect` / `strict_route` 是 TUN 专属字段，不能与 ebpf 入站并用；一个配置里只允许一个 eBPF 入站开启 `local`。
- **性能**：省掉的是内核对象与拷贝次数，不是代理带宽——瓶颈通常在出口节点。

## 配置

TUN

```json
{ "type": "tun", "tag": "tun-in", "interface_name": "tun0",
  "auto_route": true, "auto_redirect": true }
```

eBPF

```json
{ "type": "ebpf", "tag": "ebpf-in",
  "local":  { "enabled": true, "data_plane": "cgroup" },
  "shared": { "enabled": true, "data_plane": "packet_rewrite",
              "interface": ["br-lan"], "default_interface": true } }
```

单网口旁路由（`br-lan` 同时是默认上游）必须带 `"default_interface": true`，否则该接口被当作上游排除，shared 路径不会挂载。

两条路径切换时，`route.rules` 里引用入站 tag 的规则要同步改名；插件状态页会显示实际生效的模式与接口。

## 选型

| 场景 | 选择 |
| :--- | :--- |
| 默认、兼容优先 | TUN |
| 内核 ≥ 5.15、有 cgroup v2、希望内核更干净 | eBPF |
| 老设备或内核裁剪过 | TUN |
| 需要按 UID / cgroup 精细分流 | eBPF |

切换前先自检，全部 PASS 再改配置：

```sh
sing-box tools ebpf status --interface br-lan
```
