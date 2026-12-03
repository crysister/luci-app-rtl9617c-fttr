<div align="center">

# 🔆 luci-app-rtl9617c-fttr (v3.3)

**5-Pillar Zero-Build Native LuCI FTTR Optical Control Center for Realtek RTL9617C (Tianyi TYFZA1) & Upstream `openwrt-fttr`**

[简体中文](README.md) | **English**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Target: RTL9617C / TYFZA1](https://img.shields.io/badge/Platform-RTL9617C%20TYFZA1%20%7C%20openwrt--fttr-brightgreen.svg)](https://github.com/crysister/rtl9617c-packages/blob/main/README_EN.md)
[![Zero Build: Native LuCI](https://img.shields.io/badge/Frontend-Zero--Node%20Native%20LuCI%20SVG-blueviolet.svg)](#key-highlights)
[![i18n: EN / 中文](https://img.shields.io/badge/i18n-English%20%7C%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-orange.svg)](#live-screenshots-tianyi-tyfza1)

*Re-architected from the ground up with zero Node.js build chain: pure native LuCI JS + SVG delivering an optical power budget instrument deck, pan/zoom optical topology studio, and full TR-069 / OMCI provisioning — 100% compatible with unmodified `openwrt-fttr`.*

</div>

---

## ✨ Key Highlights

- **⚡ Zero Node.js Build Pipeline, Instant First-Paint**: The `package` branch ships pure native LuCI views styled to match the RTL9617C Argon / Vantage / Bootstrap (Dark & Light) design system.
- **📐 Multi-Branch Optical Power Budget Matrix (1–16 Sub-ONUs) & Quad BOSA Precision Gauges**: Visualizes primary OLT TX power, per-ONU RX health zones, link attenuation (dB), 4-gauge `GN25L99` BOSA precision arcs (Temperature, TX Power, Bias Current, Vcc), and dual-axis mirrored pulse spectrum.
- **🗺️ Pure Native SVG Optical Topology Studio**: Interactive pan/zoom/fit/fullscreen canvas with live minimap, optical-health-coded links, expandable downstream wired/wireless hosts, and instant right-side BOSA & OMCI/MIB inspector.
- **🔄 Unified CWMP TR-069 Sync & v3.3 Master Subsystem Switch**: Full `plan` / `apply` / `reconcile` / `retry` / `reset` sync center, 13-state ACS guidance, HL202 management console, plus v3.3 one-click FTTR master toggle and automatic `br-lan` `fttr1..16` port collapsing in Network → Interfaces.
- **🛠️ Deep Tianyi TYFZA1 Silicon Integration**: Live RTL9617C L3FE/L2FE + Taroko PE0/PE1 & WFO status, factory NVMEM optical calibration workbench, and Cane 2.5G FPGA modulo-delta diagnostics sampler with JSON/NDJSON export.

---

## 🖼️ Live Screenshots (Tianyi TYFZA1)

### 1. Multi-Branch Optical Power Budget Matrix, Quad BOSA Precision Gauges & Pulse Spectrum
<div align="center">
  <img src="docs/images/en/fttr-cockpit.png" alt="FTTR Optical Power Budget Matrix & BOSA GN25L99 Quad Gauges" width="95%" />
  <br />
  <sub>Live Tianyi TYFZA1 capture: 16-slot PON optical budget matrix, GN25L99 quad precision gauges (Temperature, TX Power, Laser Bias, Vcc) with verified calibration, and dual-axis pulse spectrum</sub>
</div>

### 2. Pure Native SVG Optical Topology Studio & Optical Hardware / Offload Workbench
<table>
  <tr>
    <td width="50%">
      <img src="docs/images/en/fttr-topology.png" alt="FTTR Interactive Optical Topology Studio" width="100%" />
      <p align="center"><sub>Pure native SVG pan/zoom topology canvas, live minimap & right-side GN25L99 inspector</sub></p>
    </td>
    <td width="50%">
      <img src="docs/images/en/fttr-hardware.png" alt="FTTR Optical Hardware, Offload & Diagnostics" width="100%" />
      <p align="center"><sub>BOSA DDMI I2C register provenance, RTL9617C PE/WFO offload status & factory calibration</sub></p>
    </td>
  </tr>
</table>

---

## 🏗️ 5-Pillar Architecture

```mermaid
flowchart TD
    ROOT["FTTR Optical Control Center<br/>(Network → FTTR)"]
    ROOT --> P1["1. Overview Cockpit<br/>admin/network/fttr/status<br/>Optical Budget Matrix · Quad BOSA Gauges · 16-Port Matrix"]
    ROOT --> P2["2. Optical Topology Studio<br/>admin/network/fttr/topology<br/>Native SVG Pan/Zoom/Minimap · Health Links · OMCI Inspector"]
    ROOT --> P3["3. Devices & Sync<br/>admin/network/fttr/sync<br/>CWMP TR-069 · Online ONUs · OMCI/MIB · HL202"]
    ROOT --> P4["4. Hardware & Offload<br/>admin/network/fttr/hardware<br/>BOSA DDMI · L3FE/PE/WFO · Calibration · FPGA Sampler"]
    ROOT --> P5["5. Configuration<br/>admin/network/fttr/config<br/>UCI Editor · Consistency Check/Repair · Master Switch"]
```

---

## 🚀 Installation & Build

> [!IMPORTANT]
> **Required Main Tree**: To build **OpenWrt**, you **must** use [**lyq1996/rtl9617c-openwrt**](https://github.com/lyq1996/rtl9617c-openwrt) (`refactor` branch). To build **ImmortalWrt**, use [**crysister/rtl9617c-immortalwrt**](https://github.com/crysister/rtl9617c-immortalwrt). Both trees include the RTL9617C SoC kernel drivers and pre-configure `rtl9617c-packages` (vanilla upstream OpenWrt does not yet include the `rtl9617c` target).

```text
src-git rtl9617c https://github.com/crysister/rtl9617c-packages.git
```

```sh
./scripts/feeds update rtl9617c
./scripts/feeds install -a -p rtl9617c
```

Select `Network → openwrt-fttr` (auto-selects `tianyi-tyfza1` & `kmod-tyfza1-cane-fpga` on RTL9617C) and `LuCI → Applications → luci-app-fttr` in `make menuconfig`.

---

## 🔗 Related Repositories

- 📦 Unified Package Feed: [crysister/rtl9617c-packages](https://github.com/crysister/rtl9617c-packages/blob/main/README_EN.md)
- 🦀 Rust FTTR OLT Controller & FPGA Driver: [LazuliKao/openwrt-fttr](https://github.com/LazuliKao/openwrt-fttr) (`feat/tianyi-tyfza1`)
- 🏠 ImmortalWrt Main Tree: [crysister/rtl9617c-immortalwrt](https://github.com/crysister/rtl9617c-immortalwrt)
- 🌐 OpenWrt Main Tree: [lyq1996/rtl9617c-openwrt](https://github.com/lyq1996/rtl9617c-openwrt)

---

## 📄 License

Derived from [LazuliKao/luci-app-fttr](https://github.com/LazuliKao/luci-app-fttr) and licensed under the **Apache License 2.0** — see [LICENSE](LICENSE).
