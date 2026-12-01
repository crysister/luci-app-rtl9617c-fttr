include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-fttr
PKG_VERSION:=2.0.0
PKG_RELEASE:=1
PKG_LICENSE:=Apache-2.0
PKG_PO_VERSION:=$(PKG_VERSION)-r$(PKG_RELEASE)

LUCI_TITLE:=RTL9617C / FTTR Visual Cockpit & Management Interface
LUCI_DEPENDS:=+luci-base +rpcd +openwrt-fttr
LUCI_DESCRIPTION:=Data-visualization-first native LuCI cockpit for FTTR OLT controllers, optical diagnostics, RTL9617C L3FE/PE offload, OMCI/MIB inspection, CWMP sync, and topology.
LUCI_MAINTAINER:=crysister
LUCI_PKGARCH:=all
# Preserve modern JS (including G6 topology bundle) and CSS custom properties / responsive grid rules.
LUCI_MINIFY_JS:=0
CONFIG_LUCI_CSSTIDY:=

include $(TOPDIR)/feeds/luci/luci.mk

# call BuildPackage - OpenWrt buildroot signature
