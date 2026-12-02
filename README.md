# luci-app-rtl9617c-fttr

Zero-build native LuCI data-visualization cockpit for **FTTR (Fiber-To-The-Room)** on **Realtek RTL9617C / Tianyi TYFZA1** and upstream `openwrt-fttr` platforms.

## Highlights

- **Visual FTTR Cockpit (`admin/network/fttr/status`)**: Matches the `luci-app-rtl9617c-qos-v2` Visual Audit Studio design language (Argon light/dark + Vantage + mobile adaptive) with 4 KPI cards, live dual-area SVG throughput curve, optical power budget scale (`-30..+2 dBm` health zones) & BOSA DDMI sparklines, interactive per-ONU traffic donut chart, and 3-column interactive SVG optical & client flow Sankey.
- **Interactive Optical Topology Studio (`admin/network/fttr/topology`)**: Zero-build pure native SVG topology canvas with smooth drag-pan, wheel zoom, fit/fullscreen controls, live minimap, animated optical links color-coded by RX health, expandable learned/wireless downstream hosts, and a live side inspector drawer with one-click OMCI/MIB inspection.
- **Hardware & RTL9617C Offload Studio (`admin/network/fttr/hardware`)**: Controller BOSA DDMI telemetry, RTL9617C L3FE flow table/resource gauges, Taroko PE0/PE1 & WFO radio diagnostics, ONU inventory, and live Pango P2GL Gen1 / Cane Gen2 FPGA register sampler with modulo-delta analysis.
- **Native Configuration, Sync, Calibration & OMCI/MIB**: Full UCI `fttr` editor, CWMP/TR-069 & MQTT synchronization dashboard, TYFZA1 factory BOSA calibration view, and on-demand OMCI/MIB explorer with G.988 VLAN rule decoder and JSON export.
- **Zero-Build Native OpenWrt Package**: Pure LuCI JS + pure SVG + `luci.mk` with no Node/TypeScript build step required to edit or package views.

## Related Repositories

- [crysister/rtl9617c-immortalwrt](https://github.com/crysister/rtl9617c-immortalwrt)
- [lyq1996/rtl9617c-openwrt](https://github.com/lyq1996/rtl9617c-openwrt)
- [crysister/rtl9617c-packages](https://github.com/crysister/rtl9617c-packages)
- [LazuliKao/openwrt-fttr](https://github.com/LazuliKao/openwrt-fttr)

## License

Apache-2.0
