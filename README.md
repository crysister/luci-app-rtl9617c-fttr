<div align="center">

# 🔆 luci-app-rtl9617c-fttr (v3.3)

**面向 Realtek RTL9617C（天邑 TYFZA1）与 `openwrt-fttr` 平台的五维一体零构建原生 LuCI FTTR 全光组网控制中心**

**简体中文** | [English](README_EN.md)

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Target: RTL9617C / TYFZA1](https://img.shields.io/badge/Platform-RTL9617C%20TYFZA1%20%7C%20openwrt--fttr-brightgreen.svg)](https://github.com/crysister/rtl9617c-packages)
[![Zero Build: Native LuCI](https://img.shields.io/badge/Frontend-Zero--Node%20Native%20LuCI%20SVG-blueviolet.svg)](#核心卖点)
[![i18n: 中文 / EN](https://img.shields.io/badge/i18n-简体中文%20%7C%20English-orange.svg)](#五大功能支柱)

*彻底告别笨重前端打包链，采用纯原生 LuCI JS + SVG 打造仪表级 FTTR 光功率预算矩阵、可缩放光网络拓扑工作室与 TR-069 / OMCI 全栈同步管理中心，100% 兼容上游 `openwrt-fttr` 后端零特性损失。*

</div>

---

## ✨ 核心卖点

- **⚡ 零 Node.js 构建依赖，首屏秒开**：`package` 分支直接提供纯原生 LuCI 视图，不依赖 Webpack/Vite 编译，深度融合 RTL9617C 视觉规范，原生适配 Argon / Vantage / Bootstrap（深色与浅色模式）。
- **📐 多分支光功率预算与衰减矩阵（1–16 路从光猫）**：直观呈现主光猫 TX 光功率、全部在线从光猫（如 `K251e`）RX 收光区间（最佳 / 告警 / 过载）、链路估测光衰（dB）以及 GN25L99 FPGA-I2C 寄存器溯源，一眼揪出弯曲或劣质分光器。
- **🗺️ 纯原生 SVG 交互式全光拓扑工作室**：支持鼠标拖拽平移、滚轮缩放、全屏自适应、实时鹰眼小地图（Minimap）、按收光健康度着色的动态光路连线、可展开下游有线/无线学习主机，点击任意节点即刻弹出右侧光诊断与 OMCI/MIB 检查器。
- **🔄 一体化 CWMP TR-069 同步与子系统总开关**：支持主/从光猫 Wi-Fi 漫游与管理面同步（`plan` / `apply` / `reconcile` / `retry`）、13 状态 ACS 唤醒指引、HL202 管理终端，并在 v3.3 新增 **FTTR 子系统一键总开关** 与 `br-lan` 下 16 路 `fttr1..16` 接口自动折叠美化。
- **🛠️ 面向天邑 TYFZA1 的硬件深度联动**：联动展示 RTL9617C L3FE/L2FE、Taroko PE0/PE1 与 WFO 无线卸载状态，内置 TYFZA1 出厂 NVMEM 光校准工作台与 Cane 2.5G FPGA 实时诊断采样（支持 JSON/NDJSON 导出）。

---

## 🖼️ 实机界面展示（天邑 TYFZA1）

### 1. 多分支光功率预算矩阵、BOSA 四联精密仪表盘与镜像脉冲频谱仪
<div align="center">
  <img src="docs/images/fttr-cockpit.png" alt="FTTR 多分支光功率预算矩阵与 BOSA GN25L99 四联精密仪表盘" width="95%" />
  <br />
  <sub>天邑 TYFZA1 实机运行：16 路光功率预算矩阵、GN25L99 温度/发光功率/激光偏置电流/Vcc 四联仪表盘及校准验证</sub>
</div>

### 2. 纯原生 SVG 交互式全光拓扑工作室 & 光路硬件卸载诊断
<table>
  <tr>
    <td width="50%">
      <img src="docs/images/fttr-topology.png" alt="FTTR 交互式光网拓扑工作室" width="100%" />
      <p align="center"><sub>纯原生 SVG 可缩放拓扑画布、鹰眼缩略图与右侧 BOSA 实时检查器</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/fttr-hardware.png" alt="FTTR 光路、硬件卸载与诊断" width="100%" />
      <p align="center"><sub>BOSA DDMI I2C 寄存器溯源、RTL9617C PE/WFO 联动与出厂光校准方案</sub></p>
    </td>
  </tr>
</table>

---

## 🏗️ 五大功能支柱

```mermaid
flowchart TD
    ROOT["FTTR 全光控制中心<br/>(网络 → FTTR)"]
    ROOT --> P1["1. 光网络驾驶舱<br/>admin/network/fttr/status<br/>多分支光功率矩阵 · 2×2 SVG 可视化 · 16口矩阵"]
    ROOT --> P2["2. 光网络拓扑工作室<br/>admin/network/fttr/topology<br/>原生 SVG 缩放/小地图 · 光路着色 · OMCI 检查器"]
    ROOT --> P3["3. 设备与同步中心<br/>admin/network/fttr/sync<br/>CWMP TR-069 · 在线 ONU · OMCI/MIB · HL202"]
    ROOT --> P4["4. 硬件与卸载工作台<br/>admin/network/fttr/hardware<br/>BOSA DDMI · L3FE/PE/WFO · 光校准 · FPGA 采样"]
    ROOT --> P5["5. 配置与自检中心<br/>admin/network/fttr/config<br/>UCI 编辑 · 一致性校验修复 · 子系统总开关"]
```

| 路由路径 | 模块名称 | 核心功能 |
| :--- | :--- | :--- |
| `admin/network/fttr/status` | **光网络驾驶舱** | Hero 总览卡 + 4 项实时 KPI + 2×2 原生 SVG 可视化（双面积吞吐曲线、`-30..+2 dBm` 多分支光功率预算、流量环形图、3 列光路桑基图）+ 16 路光口状态矩阵 |
| `admin/network/fttr/topology` | **光网络拓扑** | 纯原生 SVG 平移/缩放/适配/全屏画布 + 实时小地图 + 光衰着色链路 + 下游主机展开 + 右侧详情与一键 OMCI/MIB 透视 |
| `admin/network/fttr/sync` | **设备与同步** | CWMP TR-069 与 `br-tr069` 同步控制（`plan/apply/reconcile/retry/reset`）、在线从光猫资产表、OMCI/MIB 浏览器与 HL202 管理台 |
| `admin/network/fttr/hardware` | **硬件与卸载** | BOSA DDMI I2C 溯源、OMCI FEC 性能监控、平台感知硬件卸载（TYFZA1 RTL9617C L3FE/PE/WFO；AN7581 Airoha NPU）、出厂光校准与 FPGA 诊断导出 |
| `admin/network/fttr/config` | **配置管理** | 原生 LuCI UCI `fttr` 编辑器、本地一致性体检与一键修复弹窗、FTTR 守护进程启停与子系统总开关 |

---

## 🚀 安装与编译

> [!IMPORTANT]
> **主仓库要求**：编译 **OpenWrt** 请务必使用 [**lyq1996/rtl9617c-openwrt**](https://github.com/lyq1996/rtl9617c-openwrt)（`refactor` 分支），编译 **ImmortalWrt** 请使用 [**crysister/rtl9617c-immortalwrt**](https://github.com/crysister/rtl9617c-immortalwrt)（两者均已内置 RTL9617C 内核驱动与 `rtl9617c-packages` 源；原版上游 OpenWrt 尚未包含 `rtl9617c` 平台）。

将统一软件源添加到 `feeds.conf.default`：

```text
src-git rtl9617c https://github.com/crysister/rtl9617c-packages.git
```

更新并安装：

```sh
./scripts/feeds update rtl9617c
./scripts/feeds install -a -p rtl9617c
```

在 `make menuconfig` 中勾选：
- `Network → openwrt-fttr`（在 `TARGET_taurus` / `TARGET_rtl9617c` 下自动选中 `tianyi-tyfza1` 后端与 `kmod-tyfza1-cane-fpga`）
- `LuCI → Applications → luci-app-fttr`

---

## 🔗 关联仓库

- 📦 统一软件源集合：[crysister/rtl9617c-packages](https://github.com/crysister/rtl9617c-packages)
- 🦀 底层 Rust FTTR OLT 控制器与 FPGA 驱动：[LazuliKao/openwrt-fttr](https://github.com/LazuliKao/openwrt-fttr)（`feat/tianyi-tyfza1`）
- 🏠 ImmortalWrt 主仓库：[crysister/rtl9617c-immortalwrt](https://github.com/crysister/rtl9617c-immortalwrt)
- 🌐 OpenWrt 主仓库：[lyq1996/rtl9617c-openwrt](https://github.com/lyq1996/rtl9617c-openwrt)

---

## 📄 开源协议

本仓库基于上游 [LazuliKao/luci-app-fttr](https://github.com/LazuliKao/luci-app-fttr) 二次架构与增强，遵循原项目 **Apache License 2.0** 协议，详见 [LICENSE](LICENSE)。
