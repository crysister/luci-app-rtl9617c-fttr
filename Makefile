include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-fttr
PKG_VERSION:=3.4.0
PKG_RELEASE:=2
PKG_LICENSE:=Apache-2.0
PKG_PO_VERSION:=$(PKG_VERSION)-r$(PKG_RELEASE)

LUCI_TITLE:=FTTR Control Center & Visual Cockpit (Realtek Taurus / OpenWrt)
LUCI_DEPENDS:=+luci-base +rpcd +openwrt-fttr
LUCI_DESCRIPTION:=Re-architected 5-pillar zero-build native LuCI FTTR Control Center with live SVG data visualization, interactive optical topology, unified CWMP/OMCI sync & HL202 hub, hardware offload/calibration/FPGA diagnostics, and full UCI configuration with repair.
LUCI_MAINTAINER:=crysister
LUCI_PKGARCH:=all
# Preserve modern JS and CSS custom properties / responsive grid rules.
LUCI_MINIFY_JS:=0
CONFIG_LUCI_CSSTIDY:=

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
