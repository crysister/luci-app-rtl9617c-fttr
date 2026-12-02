# luci-app-rtl9617c-fttr (v3.0)

Re-architected **5-pillar zero-build native LuCI FTTR Control Center** for **Realtek RTL9617C / Tianyi TYFZA1** and upstream `openwrt-fttr` platforms — 100% compatible with the unmodified `openwrt-fttr` backend with zero feature loss.

## 5-Pillar Architecture

1. **Overview Cockpit (`admin/network/fttr/status`)**: Hero card + 4 live KPIs + 2×2 interactive SVG Visual Studio (dual-area live throughput curve, `-30..+2 dBm` optical power budget scale & BOSA DDMI sparklines, traffic composition donut, 3-column optical & client Sankey) + optical quick control + 16-port live matrix.
2. **Optical Topology (`admin/network/fttr/topology`)**: Pure native SVG pan/zoom/fit/fullscreen topology studio with live minimap, animated optical links color-coded by RX health, expandable learned/wireless downstream hosts, and live right-side inspector with one-click OMCI/MIB inspection.
3. **Devices & Sync (`admin/network/fttr/sync`)**: Unified CWMP TR-069 & `br-tr069` synchronization center (`plan`, `apply`, `reconcile`, `retry`, `management_plan`, `management_apply`, `reset`, 13-state ACS wake guidance, CWMP contracts, ACS/MQTT redirect bridges + `nftables` rules), online ONU inventory & OMCI/MIB explorer, and dynamically enabled HL202 management console (MQTT report, account password/enable editor, command console, read-only source inspector).
4. **Hardware & Offload (`admin/network/fttr/hardware`)**: BOSA DDMI I2C provenance & optical control, OMCI FEC PM, platform-aware hardware offload (RTL9617C L3FE/L2FE + Taroko PE0/PE1 & WFO on TYFZA1; Airoha NPU config & PPE flows on AN7581), optical calibration workbench (TYFZA1 factory NVMEM table & full HM2004 288B/56B upload/ADC/register inspector), and live FPGA modulo-delta diagnostics sampler with JSON/NDJSON export.
5. **Configuration (`admin/network/fttr/config`)**: Complete native LuCI UCI `fttr` editor, local consistency checker & interactive Review/Repair modal, daemon check/reload/restart controls, plus integrated Platform & About onboarding guide.

## Related Repositories

- [crysister/rtl9617c-immortalwrt](https://github.com/crysister/rtl9617c-immortalwrt)
- [lyq1996/rtl9617c-openwrt](https://github.com/lyq1996/rtl9617c-openwrt)
- [crysister/rtl9617c-packages](https://github.com/crysister/rtl9617c-packages)
- [LazuliKao/openwrt-fttr](https://github.com/LazuliKao/openwrt-fttr)

## License

Apache-2.0
