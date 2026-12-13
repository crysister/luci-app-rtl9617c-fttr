'use strict';
'require view';
'require form';
'require uci';
'require ui';
'require fttr.common as fttr';

var SERVICE_LABELS = ['INTERNET', 'OTHER', 'IPTV', 'VOIP'];

var UCI_DEFAULTS = {
	omci_auth: { schema_version: '1', auth_mode: 'disabled' },
	downstream: { bridge: 'br-lan' },
	acs: { enabled: '1', port: '7547', path: '/cwmp' },
	provisioning: {
		enabled: '1',
		allow_unsupported_as_bridge: '1',
		mode: 'auto',
		freshness: '180',
		interval_minutes: '30',
		trigger: ['config_change', 'device_online', 'cwmp_boot', 'program_start', 'periodic']
	},
	management: {
		enabled: '1',
		mode: 'auto',
		vlan: ['46'],
		priority: '0',
		address: '192.168.46.1/24',
		dhcp_enabled: '1',
		dhcp_start: '100',
		dhcp_limit: '100',
		dhcp_leasetime: '12h'
	},
	fiberhome: { onu_count: '128', rx_snapshot: '0' },
	mqtt_bridge: { enabled: '0' },
	acs_bridge: { enabled: '0', management_gateway: '0' },
	acs_redirect: { enabled: '1', scope: 'lan', target_port: '7547', path: '/cwmp', device: '' }
};

function addMissingSection(type, values, id) {
	id = id || type;
	if (uci.sections('fttr', type).length) return;
	uci.add('fttr', type, id);
	Object.keys(values).forEach(function(k) {
		var v = values[k];
		uci.set('fttr', id, k, Array.isArray(v) ? v.slice() : v);
	});
}

function toList(val) {
	if (Array.isArray(val)) return val.map(String).filter(Boolean);
	if (typeof val === 'string' && val.trim()) return val.trim().split(/\s+/);
	return [];
}

function utf8Len(s) {
	return new TextEncoder().encode(String(s || '')).length;
}

function adapterChoices(caps, kind, fallback) {
	var arr = caps && caps.adapters && caps.adapters[kind];
	if (Array.isArray(arr) && arr.length) {
		return arr.map(function(item) { return [item.id, item.name || item.id]; });
	}
	return fallback;
}

function recommendAdapters(dev, supported) {
	var vendor = (dev && dev.vendor) || (dev && dev.serial_number ? dev.serial_number.slice(0, 4) : '');
	var model = (dev && dev.model) || '';
	var detected = 'generic';
	if (vendor === 'HWTC' && supported.omci.has('hwtc')) detected = 'hwtc';
	else if (model.indexOf('HL202') === 0 && supported.omci.has('hl202')) detected = 'hl202';
	else if ((vendor === 'STAR' || model.indexOf('SG631') >= 0) && supported.omci.has('star')) detected = 'star';
	var omci = supported.omci.has('auto') ? 'auto' : detected;
	if (detected === 'hl202' && supported.prov.has('hl202-mqtt'))
		return { omci: omci, bootstrap: 'none', provisioning: 'hl202-mqtt' };
	if (detected === 'hwtc' && supported.boot.has('manual-acs') && supported.prov.has('hwtc-hw'))
		return { omci: omci, bootstrap: 'manual-acs', provisioning: 'hwtc-hw' };
	return { omci: omci, bootstrap: 'none', provisioning: 'none' };
}

function validIpv4OrCidr(val) {
	var raw = String(val || '').trim();
	var parts = raw.split('/');
	if (parts.length > 2) return _('Invalid IPv4 or CIDR format.');
	var octs = parts[0].split('.');
	if (octs.length !== 4 || octs.some(function(o) { return !/^(0|[1-9]\d{0,2})$/.test(o) || Number(o) > 255; }))
		return _('Enter a valid IPv4 address.');
	if (parts.length === 2) {
		if (!/^\d+$/.test(parts[1])) return _('Invalid CIDR prefix length.');
		var p = Number(parts[1]);
		if (p < 1 || p > 32) return _('CIDR prefix must be between 1 and 32.');
	}
	return true;
}

function validAcsPath(val) {
	var raw = String(val || '').trim();
	if (!raw) return _('Specify an exact path starting with "/" (e.g. "/cwmp") or "*" for wildcard.');
	if (raw === '*') return true;
	if (raw.charAt(0) !== '/') return _('Exact path must start with "/" (or enter "*" explicitly).');
	if (/[?#\s\\]/.test(raw) || raw.indexOf('..') >= 0) return _('Invalid path characters.');
	return true;
}

function validateServiceList(val) {
	var items = toList(val);
	if (!items.length) return _('Select at least one WAN Service List label.');
	return items.every(function(s) { return SERVICE_LABELS.indexOf(s) >= 0; })
		? true : _('WAN Service List may only contain INTERNET, OTHER, IPTV, and VOIP.');
}

var VALID_AUTH_MODES = ['disabled', 'sn', 'loid', 'loid_password', 'ploam_password', 'sn_ploam_password'];

function isPloamAuth(mode) {
	return mode === 'ploam_password' || mode === 'sn_ploam_password';
}

function isPrintableCredential(val, maxLen) {
	return typeof val === 'string' && val.length > 0 && val.length <= maxLen && /^[\x20-\x7e]+$/.test(val);
}

function isPloamHex(val) {
	return typeof val === 'string' && /^[0-9a-fA-F]{20}$/.test(val);
}

function validatePloamChoice(asciiVal, hexVal) {
	var hasAscii = Boolean(String(asciiVal || ''));
	var hasHex = Boolean(String(hexVal || ''));
	if (hasAscii && hasHex)
		return _('Fill only one PLOAM password field (ASCII or hex), not both.');
	if (!hasAscii && !hasHex)
		return _('Enter either an ASCII or a 20-digit hex GPON PLOAM password.');
	return true;
}

function templateAdapters(data, templateId) {
	var set = new Set();
	if (!templateId) return set;
	var groupIds = new Set(
		(data.group || []).filter(function(g) { return String(g.template || '') === templateId; })
			.map(function(g) { return g['.name']; })
	);
	(data.device || []).forEach(function(d) {
		if (groupIds.has(String(d.group || ''))) {
			var adapter = String(d.provisioning_adapter || 'none');
			if (adapter !== 'none') set.add(adapter);
		}
	});
	return set;
}

function encodeUciCandidate() {
	var sections = uci.sections('fttr') || [];
	return JSON.stringify(sections.map(function(row) {
		var opts = {};
		Object.keys(row).filter(function(k) { return k.charAt(0) !== '.'; }).sort().forEach(function(k) {
			var v = row[k];
			if (v == null) return;
			if (Array.isArray(v)) {
				var clean = v.map(String);
				if (clean.length) opts[k] = clean;
			} else {
				opts[k] = String(v);
			}
		});
		return {
			name: row['.name'],
			kind: row['.type'],
			options: opts
		};
	}));
}

function snapshotConfig() {
	return {
		omci_auth: uci.sections('fttr', 'omci_auth'),
		template: uci.sections('fttr', 'template'),
		group: uci.sections('fttr', 'group'),
		device: uci.sections('fttr', 'device'),
		wifi: uci.sections('fttr', 'wifi'),
		network: uci.sections('fttr', 'network')
	};
}

function validateAuthRow(add, kind, row, allowInherit) {
	var mode = String(row.auth_mode || (allowInherit ? 'inherit' : 'disabled'));
	if (mode === 'inherit' && allowInherit) return;
	if (VALID_AUTH_MODES.indexOf(mode) < 0) {
		add(kind, row, 'auth_mode', _('Select a supported authentication mode.'));
		return;
	}
	if ((mode === 'loid' || mode === 'loid_password') && !isPrintableCredential(row.auth_loid, 24))
		add(kind, row, 'auth_loid', _('Expected LOID must be 1–24 printable ASCII characters.'));
	if (mode === 'loid_password' && !isPrintableCredential(row.auth_password, 12))
		add(kind, row, 'auth_password', _('Expected OMCI password must be 1–12 printable ASCII characters.'));
	if (isPloamAuth(mode)) {
		var choice = validatePloamChoice(row.auth_ploam_password, row.auth_ploam_password_hex);
		if (choice !== true) add(kind, row, 'auth_mode', choice);
		if (row.auth_ploam_password && !isPrintableCredential(row.auth_ploam_password, 10))
			add(kind, row, 'auth_ploam_password', _('Expected GPON PLOAM password must be 1–10 printable ASCII characters.'));
		if (row.auth_ploam_password_hex && !isPloamHex(row.auth_ploam_password_hex))
			add(kind, row, 'auth_ploam_password_hex', _('Enter exactly 20 hexadecimal digits.'));
	}
}

function validateConfig(data) {
	var issues = [];
	var templates = new Set(data.template.map(function(r) { return r['.name']; }));
	var groups = new Set(data.group.map(function(r) { return r['.name']; }));
	var wifiById = {};
	data.wifi.forEach(function(w) { wifiById[w['.name']] = w; });

	function add(kind, row, field, msg) {
		issues.push({ kind: kind, sectionId: row['.name'], row: row, field: field, message: msg });
	}

	(data.omci_auth || []).forEach(function(r) {
		validateAuthRow(add, 'omci_auth', r, false);
	});
	data.template.forEach(function(r) {
		if (!String(r.name || '').trim()) add('template', r, 'name', _('Name is required.'));
	});
	['wifi', 'network', 'group'].forEach(function(kind) {
		data[kind].forEach(function(r) {
			if (!templates.has(String(r.template || '')))
				add(kind, r, 'template', _('References a missing template.'));
		});
	});
	data.wifi.forEach(function(r) {
		var len = utf8Len(r.ssid);
		if (len < 1 || len > 32) add('wifi', r, 'ssid', _('SSID must be 1–32 bytes.'));
		if (r.radio !== '2g' && r.radio !== '5g') add('wifi', r, 'radio', _('Select a wireless band (2g / 5g).'));
		if (r.enabled != null && ['', '0', '1', 'true', 'false'].indexOf(String(r.enabled)) < 0)
			add('wifi', r, 'enabled', _('Select 0 or 1.'));
		if (r.broadcast != null && ['', '0', '1', 'true', 'false'].indexOf(String(r.broadcast)) < 0)
			add('wifi', r, 'broadcast', _('Select 0 or 1.'));
		if (['wpa2-psk', 'wpa3-sae', 'wpa2-psk/wpa3-sae', 'wpa-psk/wpa2-psk'].indexOf(String(r.security || '')) >= 0) {
			var kLen = utf8Len(r.key);
			if (kLen < 8 || kLen > 63) add('wifi', r, 'key', _('Password must be 8–63 bytes.'));
		}
	});
	var adaptersByTemplate = {};
	function getAdapters(tpl) {
		if (!adaptersByTemplate[tpl]) adaptersByTemplate[tpl] = templateAdapters(data, tpl);
		return adaptersByTemplate[tpl];
	}
	var boundEndpointsByTemplate = {};
	var vidsByTemplate = {};
	data.network.forEach(function(r) {
		var tpl = String(r.template || '');
		var adapters = getAdapters(tpl);
		var usesOpenwrtOmci = adapters.has('openwrt-omci');
		var usesLegacy = false;
		adapters.forEach(function(a) { if (a !== 'openwrt-omci') usesLegacy = true; });
		if (!String(r.name || '').trim()) add('network', r, 'name', _('Name is required.'));
		var sv = validateServiceList(r.service_list);
		if (sv !== true) add('network', r, 'service_list', sv);
		var vlanRaw = String(r.vlan != null ? r.vlan : '');
		if (!/^\d+$/.test(vlanRaw) || Number(vlanRaw) < 1 || Number(vlanRaw) > 4094) {
			add('network', r, 'vlan', _('VLAN ID must be between 1 and 4094.'));
		} else if (usesOpenwrtOmci) {
			var vid = Number(vlanRaw);
			if (!vidsByTemplate[tpl]) vidsByTemplate[tpl] = new Set();
			if (vidsByTemplate[tpl].has(vid))
				add('network', r, 'vlan', _('VLAN ID must be unique within templates used by OpenWrt OMCI devices.'));
			else
				vidsByTemplate[tpl].add(vid);
		}
		var prioRaw = String(r.priority != null && r.priority !== '' ? r.priority : '0');
		if (!/^\d+$/.test(prioRaw) || Number(prioRaw) > 7) {
			add('network', r, 'priority', _('Value is outside the allowed range.'));
		} else if (usesOpenwrtOmci && Number(prioRaw) !== 0) {
			add('network', r, 'priority', _('Priority must be 0 for templates used by OpenWrt OMCI devices.'));
		}
		if (!boundEndpointsByTemplate[tpl]) boundEndpointsByTemplate[tpl] = new Set();
		var bound = boundEndpointsByTemplate[tpl];
		toList(r.ssid).forEach(function(id) {
			var w = wifiById[id];
			if (!w || w.template !== r.template)
				add('network', r, 'ssid', _('Select SSIDs belonging to this network\'s template.'));
			else if (bound.has('ssid:' + id))
				add('network', r, 'ssid', _('Each SSID can only be bound to one network per template.'));
			else
				bound.add('ssid:' + id);
		});
		var untagged = toList(r.port);
		var tagged = toList(r.tagged_port);
		var untaggedSet = new Set(untagged);
		if (tagged.some(function(p) { return untaggedSet.has(p); }))
			add('network', r, 'tagged_port', _('A LAN port cannot be both untagged and tagged on the same network.'));
		if (usesLegacy && tagged.length)
			add('network', r, 'tagged_port', _('Tagged LAN ports are only supported for OpenWrt OMCI devices.'));
		untagged.forEach(function(p) {
			if (bound.has('port:' + p))
				add('network', r, 'port', _('Each LAN port can only be bound to one network per template.'));
			else
				bound.add('port:' + p);
		});
		tagged.forEach(function(p) {
			if (bound.has('port:' + p))
				add('network', r, 'tagged_port', _('Each LAN port can only be bound to one network per template.'));
			else
				bound.add('port:' + p);
		});
	});
	data.device.forEach(function(r) {
		if (r.group && !groups.has(String(r.group)))
			add('device', r, 'group', _('References a missing group.'));
		if (r.openwrt_omci_managed != null && ['', '0', '1'].indexOf(String(r.openwrt_omci_managed)) < 0)
			add('device', r, 'openwrt_omci_managed', _('Select 0 or 1.'));
		validateAuthRow(add, 'device', r, true);
	});
	return issues;
}

function openRecoveryModal(findEditorAsync, backendError) {
	var data = snapshotConfig();
	var issues = validateConfig(data);
	var grouped = {};
	issues.forEach(function(iss) {
		var key = iss.kind + '/' + iss.sectionId;
		if (!grouped[key]) grouped[key] = { kind: iss.kind, sectionId: iss.sectionId, row: iss.row, items: [] };
		grouped[key].items.push(iss);
	});
	var entries = Object.keys(grouped).map(function(k) { return grouped[k]; });

	var body = [
		E('p', { class: 'ft-note' }, [_('Local consistency checks scan templates, groups, devices, SSIDs, and networks for broken references or invalid values. Repairs are staged until you click Save & Apply.')])
	];
	if (entries.length) {
		entries.forEach(function(ent) {
			var title = (ent.row.name || ent.row.optical_sn || ent.row.ssid || ent.sectionId);
			body.push(E('div', { class: 'ft-opt-tile', style: 'margin-bottom:8px' }, [
				E('div', { class: 'ft-opt-head' }, [
					E('strong', {}, [ent.kind.toUpperCase() + ': ' + title]),
					E('code', { class: 'ft-mono' }, [ent.sectionId])
				]),
				E('ul', { class: 'ft-note', style: 'margin:4px 0 8px;padding-left:18px' }, ent.items.map(function(it) {
					return E('li', {}, [E('strong', {}, [it.field + ': ']), it.message]);
				})),
				E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-action ft-btn-sm',
						disabled: !L.hasViewPermission() ? '' : null,
						click: function() {
							findEditorAsync(ent.kind).then(function(ed) {
								ui.hideModal();
								if (ed && ed.renderMoreOptionsModal)
									ed.renderMoreOptionsModal(ent.sectionId);
							});
						}
					}, [_('Edit to Repair')]),
					ent.kind !== 'omci_auth' ? E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-negative ft-btn-sm',
						disabled: !L.hasViewPermission() ? '' : null,
						click: function(ev) {
							findEditorAsync(ent.kind).then(function(ed) {
								if (!ed || !ed.handleRemove) return;
								ed.handleRemove(ent.sectionId, ev).then(function() { openRecoveryModal(findEditorAsync, backendError); });
							});
						}
					}, [_('Delete Entry')]) : null
				])
			]));
		});
	} else {
		body.push(E('div', { class: 'ft-alert is-good' }, [_('No local consistency issues detected across UCI sections.')]));
	}
	if (backendError) {
		body.push(E('details', { open: true, style: 'margin-top:8px' }, [
			E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Last backend check result')]),
			E('pre', { class: 'ft-pre' }, [String(backendError)])
		]));
	}
	body.push(E('div', { style: 'display:flex;justify-content:flex-end;margin-top:12px' }, [
		E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Close')])
	]));

	ui.showModal(_('Review & Repair Configuration'), [E('div', { class: 'ft-modal' }, body)]);
}

function addAuthFields(sec, tabName, isDevice) {
	var addOpt = function(cls, name, label) {
		return tabName ? sec.taboption(tabName, cls, name, label) : sec.option(cls, name, label);
	};
	var mode = addOpt(form.ListValue, 'auth_mode', _('Authentication mode'));
	if (isDevice) mode.value('inherit', _('Inherit global policy'));
	mode.value('disabled', _('Disabled (skip authentication)'));
	mode.value('sn', _('Optical SN allowlist'));
	mode.value('loid', _('LOID only'));
	mode.value('loid_password', _('LOID and password'));
	mode.value('ploam_password', _('GPON PLOAM password'));
	mode.value('sn_ploam_password', _('Optical SN and GPON PLOAM password'));
	mode.default = isDevice ? 'inherit' : 'disabled';
	mode.rmempty = false;
	mode.description = _('SN modes use the optical serial numbers of configured devices as an allowlist.') +
		(isDevice ? (' ' + _('Inherit uses the entire global policy. A device override uses only the credentials entered here.')) : '');
	if (isDevice) mode.modalonly = true;
	if (!isDevice) {
		mode.write = function(id, val) {
			uci.set('fttr', id, 'auth_mode', val);
			uci.set('fttr', id, 'schema_version', '1');
		};
	}
	mode.validate = function(id, selected) {
		if (!isPloamAuth(selected)) return true;
		var getVal = function(key) {
			var child = (this.section && this.section.children || []).find(function(opt) { return opt.option === key; });
			return child ? child.formvalue(id) : uci.get('fttr', id, key);
		}.bind(this);
		return validatePloamChoice(getVal('auth_ploam_password'), getVal('auth_ploam_password_hex'));
	};

	var loid = addOpt(form.Value, 'auth_loid', _('Expected LOID'));
	loid.depends('auth_mode', 'loid');
	loid.depends('auth_mode', 'loid_password');
	loid.rmempty = false;
	loid.retain = true;
	if (isDevice) loid.modalonly = true;
	loid.validate = function(id, v) {
		return isPrintableCredential(v, 24)
			? true : _('Use 1–24 printable ASCII characters.');
	};

	var pass = addOpt(form.Value, 'auth_password', _('Expected OMCI password'));
	pass.depends('auth_mode', 'loid_password');
	pass.password = true;
	pass.rmempty = false;
	pass.retain = true;
	if (isDevice) pass.modalonly = true;
	pass.validate = function(id, v) {
		return isPrintableCredential(v, 12)
			? true : _('Use 1–12 printable ASCII characters.');
	};

	var ploamAscii = addOpt(form.Value, 'auth_ploam_password', _('Expected GPON PLOAM password (ASCII)'));
	var ploamHex = addOpt(form.Value, 'auth_ploam_password_hex', _('Expected GPON PLOAM password (hex)'));
	[ploamAscii, ploamHex].forEach(function(opt) {
		opt.depends('auth_mode', 'ploam_password');
		opt.depends('auth_mode', 'sn_ploam_password');
		opt.password = true;
		opt.optional = true;
		opt.rmempty = true;
		opt.retain = true;
		if (isDevice) opt.modalonly = true;
		opt.onchange = function(ev, id) {
			var mOpt = (this.section && this.section.children || []).find(function(f) { return f.option === 'auth_mode'; });
			if (mOpt && mOpt.triggerValidation) mOpt.triggerValidation(id);
		};
	});
	ploamAscii.description = _('Fill only one PLOAM password field. ASCII is padded with zero bytes to 10 bytes.');
	ploamAscii.validate = function(id, v) {
		return (!v || isPrintableCredential(v, 10)) ? true : _('Use 1–10 printable ASCII characters.');
	};
	ploamHex.description = _('Use 20 hexadecimal digits to specify the exact 10 bytes.');
	ploamHex.validate = function(id, v) {
		return (!v || isPloamHex(v)) ? true : _('Enter exactly 20 hexadecimal digits.');
	};
}

function buildAboutPanel(platform) {
	var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
	var hw = fttr.oltHardwareMeta(platform, null);
	var repos = isTyfza1 ? [
		{
			category: _('Firmware'), tone: 'warn', title: _('RTL9617C ImmortalWrt'),
			repo: 'crysister/rtl9617c-immortalwrt', url: 'https://github.com/crysister/rtl9617c-immortalwrt',
			desc: _('ImmortalWrt firmware repository for Realtek RTL9617C (Taurus) platforms including Tianyi TYFZA1.')
		},
		{
			category: _('Upstream SoC'), tone: '', title: _('RTL9617C OpenWrt'),
			repo: 'lyq1996/rtl9617c-openwrt', url: 'https://github.com/lyq1996/rtl9617c-openwrt',
			desc: _('Upstream Realtek RTL9617C OpenWrt target, kernel drivers, L3FE/PE hardware acceleration, and board support.')
		},
		{
			category: _('Packages'), tone: 'info', title: _('RTL9617C Packages Feed'),
			repo: 'crysister/rtl9617c-packages', url: 'https://github.com/crysister/rtl9617c-packages',
			desc: _('OpenWrt package feed bundling FTTR, PON, PE coprocessor, Smart QoS v2, and system management packages.')
		},
		{
			category: _('Backend'), tone: 'info', title: _('OpenWrt FTTR Daemon'),
			repo: 'LazuliKao/openwrt-fttr', url: 'https://github.com/LazuliKao/openwrt-fttr',
			desc: _('FTTR controller daemon, FPGA / UMM1001M ASIC OLT driver, OMCI & CWMP TR-069 provisioning backend, and fttrctl CLI utility.')
		},
		{
			category: _('Frontend'), tone: 'good', title: _('LuCI FTTR Control Center (RTL9617C)'),
			repo: 'crysister/luci-app-rtl9617c-fttr', url: 'https://github.com/crysister/luci-app-rtl9617c-fttr',
			desc: _('Zero-build 5-pillar native LuCI data-visualization interface for RTL9617C / TYFZA1, based on upstream LazuliKao/luci-app-fttr.')
		}
	] : [
		{
			category: _('Firmware'), tone: 'warn', title: _('PONWrt Firmware'),
			repo: 'pbs05/ponwrt', url: 'https://github.com/pbs05/ponwrt',
			desc: _('OpenWrt firmware distribution tailored for PON / FTTR gateway devices.')
		},
		{
			category: _('Backend'), tone: 'info', title: _('OpenWrt FTTR Daemon'),
			repo: 'LazuliKao/openwrt-fttr', url: 'https://github.com/LazuliKao/openwrt-fttr',
			desc: _('FTTR controller daemon, OMCI & CWMP TR-069 provisioning backend service, and fttrctl CLI utility.')
		},
		{
			category: _('Frontend'), tone: 'good', title: _('LuCI FTTR App'),
			repo: 'LazuliKao/luci-app-fttr', url: 'https://github.com/LazuliKao/luci-app-fttr',
			desc: _('LuCI web management application for FTTR network monitoring, device configuration, and optical calibration.')
		}
	];

	var steps = [
		[_('Enable optical transmission'), _('On Overview Cockpit or Hardware & Offload, confirm the optical controller master switch and 1490 nm GPON downstream emission are enabled and BOSA DDMI readings are normal.')],
		[_('Connect the optical sub-gateway'), _('Connect the sub-gateway to the downstream optical splitter and wait for O5 operational status. Keep sub-gateway RX optical power within -8 dBm to -25 dBm (avoid exceeding -3 dBm).')],
		[_('Enroll device and select adapters'), _('In UCI Configuration → Devices & Groups, add the registered ONU by optical serial number and choose its OMCI, ACS bootstrap, and provisioning adapters (or enable Allow unsupported ONUs as bridge for transparent G.988 L2 bridging).')],
		[_('Synchronize and verify'), _('Open Devices & Sync to apply the br-tr069 management bridge and CWMP plan, then monitor live throughput, optical budget, and downstream hosts in Overview Cockpit or Optical Topology.')]
	];

	return E('div', {}, [
		(platform && platform.selection === 'selected') ? E('div', { class: 'ft-grid' }, [
			fttr.card(_('Active Board'), fttr.badge(platform.vendor || 'FTTR', 'info'), [
				E('div', { class: 'ft-kpi' }, [(platform.vendor || '') + ' ' + (platform.model || '')]),
				E('p', { class: 'ft-note ft-mono' }, [fttr.text(platform.platform_id)])
			]),
			fttr.card(_('Logical ONU Capacity'), fttr.badge(hw.isAsic ? 'GPON ASIC OLT' : 'GPON OLT', 'good'), [
				E('div', { class: 'ft-kpi' }, [_('%d slots').format((platform.onus || []).length)]),
				E('p', { class: 'ft-note' }, [hw.oltDesc])
			]),
			fttr.card(_('SoC Acceleration'), fttr.badge(isTyfza1 ? 'RTL9617C' : _('Platform'), 'accent'), [
				E('div', { class: 'ft-kpi' }, [isTyfza1 ? _('L3FE + Taroko PE') : (platform.operations && platform.operations.npu_offload ? _('NPU Offload') : _('Standard'))]),
				E('p', { class: 'ft-note' }, [isTyfza1 ? _('Realtek RTL9617C (Taurus) · Quad-core Cortex-A55') : _('Platform data path')])
			])
		]) : null,
		fttr.card(_('Open-Source Repositories'), fttr.badge(_('%d projects').format(repos.length), 'info'), [
			E('div', { class: 'ft-repo-grid' }, repos.map(function(r) {
				return E('div', { class: 'ft-repo-card' }, [
					E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
						E('strong', { style: 'font-size:14px' }, [r.title]),
						fttr.badge(r.category, r.tone)
					]),
					E('p', { class: 'ft-note', style: 'margin:0' }, [r.desc]),
					E('div', { class: 'ft-repo-foot' }, [
						E('code', { class: 'ft-mono', style: 'color:var(--ft-muted)' }, [r.repo]),
						E('a', { href: r.url, target: '_blank', rel: 'noopener noreferrer', class: 'btn cbi-button cbi-button-action ft-btn-sm' }, ['GitHub ↗'])
					])
				]);
			}))
		]),
		fttr.card(_('Quick Onboarding Guide'), fttr.badge(_('4 steps'), 'good'), [
			E('ul', { class: 'ft-steps' }, steps.map(function(st, i) {
				return E('li', { class: 'ft-step' }, [
					E('span', { class: 'ft-step-num' }, [String(i + 1)]),
					E('div', {}, [
						E('strong', { style: 'display:block;margin-bottom:3px' }, [st[0]]),
						E('p', { class: 'ft-note', style: 'margin:0' }, [st[1]])
					])
				]);
			}))
		])
	]);
}

return view.extend({
	load: function() {
		/* Keep first-paint critical path ultra-fast (~10ms): DT probe + cached metadata + uci.load('fttr') only.
		 * configCheck() and getStatus() hydrate non-blocking post-paint. */
		return fttr.checkMissingDeviceTree().then(function(missingNode) {
			if (missingNode)
				return { missingNode: true };
			return Promise.all([
				fttr.getServiceState(),
				fttr.api.getCapabilities().catch(function() { return null; }),
				fttr.api.getPlatformInfo().catch(function() { return null; }),
				uci.load('fttr')
			]).then(function(res) {
				var platform = res[2];
				addMissingSection('acs', UCI_DEFAULTS.acs);
				if (platform && platform.platform_id === 'fiberhome-an4475-g2')
					addMissingSection('fiberhome', UCI_DEFAULTS.fiberhome);
				addMissingSection('provisioning', UCI_DEFAULTS.provisioning);
				addMissingSection('management', UCI_DEFAULTS.management);
				addMissingSection('mqtt_bridge', UCI_DEFAULTS.mqtt_bridge);
				addMissingSection('acs_bridge', UCI_DEFAULTS.acs_bridge);
				addMissingSection('omci_auth', UCI_DEFAULTS.omci_auth, 'omci_auth_global');
				return {
					svcState: res[0],
					capabilities: res[1],
					platform: platform
				};
			});
		});
	},

	render: function(ctx) {
		fttr.ensureCss();
		if (ctx && ctx.missingNode)
			return fttr.renderMissingNodePanel(_('FTTR Configuration & System'));
		var svcState = ctx.svcState || { known: false, enabled: true, running: true };
		var svcRunning = !svcState.known || svcState.running;
		var platform = ctx.platform || { platform_id: '', vendor: '', model: '', onus: [] };
		var caps = ctx.capabilities;
		var isTyfza1 = platform.platform_id === 'tianyi-tyfza1';
		var supportsPinning = !isTyfza1;
		var liveStatus = null;
		var connected = [];
		var snOptRef = null;
		var dsRunningEl = E('span', { class: 'ft-mono' }, [
			svcRunning
				? ((uci.get('fttr', 'downstream', 'bridge') || 'br-lan') + ' · ' + _('Checking…'))
				: _('Subsystem disabled (br-lan cleared)')
		]);

		function formatDownstreamRunning(d) {
			if (!d) return _('Status unavailable');
			var cnt = (d.ports || []).filter(function(p) { return p.master === d.bridge; }).length;
			return [
				d.bridge || '—',
				_('%d / %d ports attached').format(cnt, (d.ports || []).length),
				d.pending_restart ? _('Pending restart') : '',
				d.config_error || d.apply_error || ''
			].filter(Boolean).join(' · ');
		}

		function formatDeviceSummary(id) {
			var sn = String(uci.get('fttr', id, 'optical_sn') || '');
			if (!sn) return _('New device');
			var live = connected.find(function(d) { return d.serial_number === sn; });
			var model = (live && ((live.identity && live.identity.equipment_id) || live.model)) || uci.get('fttr', id, 'name') || _('ONU');
			if (!liveStatus)
				return model + ' · ' + sn;
			return model + ' · ' + sn + (live && live.state === 'o5_operation' ? (' · ' + _('O5 Online')) : (' · ' + _('Offline')));
		}

		var subTabDefs = [
			['basic', _('Basic & Bridge')],
			['auth', _('ONU Authentication')],
			['devices', _('Devices & Groups')],
			['templates', _('Templates')],
			['wifi', _('SSIDs')],
			['networks', _('Networks')]
		];
		var activeSubTab = 'basic';
		var subTabsBar = E('div', {});
		var subTabPanes = {};
		var subTabMaps = {};
		var subTabPromises = {};
		var sectionEditors = {};
		var subTabHost = E('div', { class: 'ft-form' });

		function buildSubTabMap(tabId) {
			var m = new form.Map('fttr');
			var o;

			if (tabId === 'basic') {
				if (isTyfza1 || platform.platform_id === 'h3c-hm2004-du' || platform.platform_id === 'fiberhome-an4475-g2' || uci.get('fttr', 'downstream')) {
					addMissingSection('downstream', UCI_DEFAULTS.downstream);
					var dsSec = m.section(form.NamedSection, 'downstream', 'downstream', _('FTTR Downstream Bridge'));
					dsSec.addremove = false;

					var dsBridge = dsSec.option(form.Value, 'bridge', _('FTTR downstream bridge'));
					dsBridge.optional = true; dsBridge.rmempty = true; dsBridge.placeholder = 'br-lan';
					dsBridge.description = _('Existing Linux bridge attaching fttr1..fttrN ports (default: br-lan). Restart FTTR to apply.');
					dsBridge.validate = function(id, val) {
						return !val || (/^[a-zA-Z0-9_.-]{1,15}$/.test(val) && val !== '.' && val !== '..')
							? true : _('Enter a valid Linux interface name (up to 15 characters).');
					};

					var dsPorts = dsSec.option(form.Value, 'bridge_ports', _('Downstream bridge port limit'));
					dsPorts.optional = true; dsPorts.rmempty = true; dsPorts.datatype = 'and(uinteger,range(1,128))';
					dsPorts.placeholder = _('All available');
					dsPorts.description = _('Bridge existing fttr1 through fttrN. Leave blank to attach all available ports.');

					var dsRunning = dsSec.option(form.DummyValue, '_downstream_running', _('Running downstream bridge'));
					dsRunning.cfgvalue = function() {
						if (liveStatus) dsRunningEl.textContent = formatDownstreamRunning(liveStatus.downstream);
						return dsRunningEl;
					};
				}

				if (platform.platform_id === 'fiberhome-an4475-g2') {
					var fhSec = m.section(form.NamedSection, 'fiberhome', 'fiberhome', _('FiberHome AN4475-G2 Options'));
					fhSec.addremove = false;
					var fhCnt = fhSec.option(form.Value, 'onu_count', _('ONU interface count'));
					fhCnt.datatype = 'range(1,128)'; fhCnt.default = '128'; fhCnt.rmempty = false;
					var fhSnap = fhSec.option(form.Flag, 'rx_snapshot', _('FSL RX register snapshots'));
					fhSnap.default = '0'; fhSnap.rmempty = false;
				}

				var acsSec = m.section(form.NamedSection, 'acs', 'acs', _('Local CWMP / ACS Listener'));
				acsSec.addremove = false;
				o = acsSec.option(form.Flag, 'enabled', _('Enable ACS')); o.default = '1'; o.rmempty = false;
				o = acsSec.option(form.Value, 'port', _('Listen port')); o.datatype = 'port'; o.default = '7547'; o.rmempty = false;
				o = acsSec.option(form.Value, 'path', _('CWMP path')); o.default = '/cwmp'; o.rmempty = false;
				o.validate = function(id, v) { return typeof v === 'string' && v.charAt(0) === '/' ? true : _('The path must start with "/".'); };
				o = acsSec.option(form.Value, 'username', _('HTTP Basic username')); o.optional = true; o.rmempty = true;
				o = acsSec.option(form.Value, 'password', _('HTTP Basic password')); o.password = true; o.optional = true; o.rmempty = true;

				var mgmtSec = m.section(form.NamedSection, 'management', 'management', _('TR-069 Isolated Management Network (br-tr069)'));
				mgmtSec.addremove = false;
				o = mgmtSec.option(form.Flag, 'enabled', _('Enable management network')); o.default = '1'; o.rmempty = false;
				o = mgmtSec.option(form.ListValue, 'mode', _('Management application mode'));
				o.value('manual', _('Manual')); o.value('auto', _('Automatic')); o.default = 'manual'; o.rmempty = false;
				o = mgmtSec.option(form.Value, 'address', _('Management IPv4 address / prefix'));
				o.datatype = 'cidr4'; o.placeholder = '192.168.46.1/24'; o.rmempty = false;
				o = mgmtSec.option(form.DummyValue, '_gen_url', _('Generated ACS URL'));
				o.cfgvalue = function() {
					var addr = String(uci.get('fttr', 'management', 'address') || '').trim().split('/')[0];
					var port = uci.get('fttr', 'acs', 'port') || '7547';
					var path = uci.get('fttr', 'acs', 'path') || '/cwmp';
					return addr ? ('http://' + addr + ':' + port + path) : '—';
				};
				var mgmtVlan = mgmtSec.option(form.DynamicList, 'vlan', _('TR-069 VLANs'));
				mgmtVlan.datatype = 'range(1,4094)'; mgmtVlan.rmempty = false;
				o = mgmtSec.option(form.Value, 'priority', _('802.1p Priority')); o.datatype = 'range(0,7)'; o.default = '0'; o.rmempty = false;
				o = mgmtSec.option(form.Flag, 'dhcp_enabled', _('Enable management DHCP')); o.default = '1'; o.rmempty = false;
				o = mgmtSec.option(form.Value, 'dhcp_start', _('DHCP start offset')); o.default = '100'; o.depends('dhcp_enabled', '1');
				o = mgmtSec.option(form.Value, 'dhcp_limit', _('DHCP address count')); o.default = '100'; o.depends('dhcp_enabled', '1');
				o = mgmtSec.option(form.Value, 'dhcp_leasetime', _('DHCP lease time')); o.default = '12h'; o.depends('dhcp_enabled', '1');

				var provId = (uci.sections('fttr', 'provisioning')[0] && uci.sections('fttr', 'provisioning')[0]['.name']) || 'provisioning';
				var provSec = m.section(form.NamedSection, provId, 'provisioning', _('Provisioning & Synchronization Policy'));
				provSec.addremove = false;
				o = provSec.option(form.Flag, 'enabled', _('Enable provisioning')); o.default = '0'; o.rmempty = false;
				o = provSec.option(form.Flag, 'allow_unsupported_as_bridge', _('Allow unsupported ONUs as bridge'));
				o.default = '1'; o.rmempty = false;
				o.description = _('Automatically provision standard G.988 transparent Layer 2 bridge for third-party GPON ONUs in O5 state.');
				o = provSec.option(form.ListValue, 'mode', _('Synchronization mode'));
				o.value('auto', _('Automatic')); o.value('manual', _('Manual')); o.default = 'manual';
				o = provSec.option(form.MultiValue, 'trigger', _('Automatic triggers'));
				o.value('config_change', _('Configuration changed')); o.value('device_online', _('Device online'));
				o.value('cwmp_boot', _('CWMP boot')); o.value('program_start', _('Program start')); o.value('periodic', _('Periodic'));
				o.depends('mode', 'auto');
				o = provSec.option(form.Value, 'interval_minutes', _('Periodic interval (minutes)'));
				o.default = '0'; o.depends('mode', 'auto');
				o = provSec.option(form.Value, 'freshness', _('CWMP freshness (seconds)')); o.datatype = 'range(1,86400)'; o.default = '180';

				var mqttSec = m.section(form.NamedSection, 'mqtt_bridge', 'mqtt_bridge', _('Bridge-Mode MQTT Redirect'));
				mqttSec.addremove = false;
				o = mqttSec.option(form.Flag, 'enabled', _('Enable bridge-mode MQTT redirect')); o.default = '0'; o.rmempty = false;

				var abSec = m.section(form.NamedSection, 'acs_bridge', 'acs_bridge', _('Arbitrary-IP ACS Hijack & Redirect'));
				abSec.addremove = false;
				o = abSec.option(form.Flag, 'enabled', _('Enable arbitrary-IP ACS redirect')); o.default = '0'; o.rmempty = false;
				o = abSec.option(form.Flag, 'management_gateway', _('Advertise isolated management gateway (DHCP Option 3)'));
				o.default = '0'; o.depends('enabled', '1');

				var redirSec = m.section(form.GridSection, 'acs_redirect', _('ACS Redirect Rules'));
				redirSec.anonymous = true; redirSec.addremove = true; redirSec.modaltitle = _('Edit ACS redirect rule');
				o = redirSec.option(form.Flag, 'enabled', _('Enabled')); o.default = '1'; o.rmempty = false;
				o = redirSec.option(form.Value, 'name', _('Name')); o.optional = true;
				o = redirSec.option(form.ListValue, 'scope', _('Scope'));
				o.value('lan', _('Bridge / LAN (fttrN)')); o.value('management', _('TR-069 (br-tr069)')); o.value('both', _('Both')); o.default = 'lan';
				o = redirSec.option(form.Value, 'target_ip', _('Target IPv4 / CIDR'));
				o.rmempty = false; o.placeholder = '10.0.0.1'; o.validate = function(id, v) { return validIpv4OrCidr(v); };
				o = redirSec.option(form.Value, 'target_port', _('Port')); o.datatype = 'port'; o.default = '7547'; o.rmempty = false;
				o = redirSec.option(form.Value, 'path', _('CWMP POST path'));
				o.rmempty = false; o.placeholder = '/cwmp or *'; o.validate = function(id, v) { return validAcsPath(v); };
				var rDev = redirSec.option(form.ListValue, 'device', _('Target FTTR ONU'));
				rDev.optional = true; rDev.modalonly = true; rDev.value('', _('All online FTTR ONUs'));
				uci.sections('fttr', 'device').forEach(function(d) { rDev.value(d['.name'], (d.name || d.optical_sn || d['.name'])); });
			} else if (tabId === 'auth') {
				var authId = (uci.sections('fttr', 'omci_auth')[0] && uci.sections('fttr', 'omci_auth')[0]['.name']) || 'omci_auth_global';
				var authSec = m.section(form.NamedSection, authId, 'omci_auth', _('Global OMCI Authentication Policy'));
				authSec.addremove = false;
				addAuthFields(authSec, null, false);
			} else if (tabId === 'devices') {
				var grpSec = m.section(form.GridSection, 'group', _('Device Groups'));
				grpSec.anonymous = true; grpSec.addremove = true;
				o = grpSec.option(form.Value, 'name', _('Name')); o.rmempty = false;
				var grpTpl = grpSec.option(form.ListValue, 'template', _('Template'));
				grpTpl.optional = true;
				uci.sections('fttr', 'template').forEach(function(t) { grpTpl.value(t['.name'], t.name || t['.name']); });
				sectionEditors.group = grpSec;

				var devSec = m.section(form.GridSection, 'device', _('Enrolled Optical Sub-Gateways'));
				devSec.anonymous = true; devSec.addremove = true;
				devSec.tab('general', _('General'));
				devSec.tab('cwmp', _('CWMP'));
				devSec.tab('advanced', _('Advanced'));
				devSec.tab('auth', _('Authentication'));
				sectionEditors.device = devSec;

				var devPrev = devSec.option(form.DummyValue, '_summary', _('Sub-Gateway'));
				devPrev.modalonly = false;
				devPrev.cfgvalue = function(id) {
					return E('span', { 'data-fttr-dev-id': id }, [formatDeviceSummary(id)]);
				};
				var devAdapters = devSec.option(form.DummyValue, '_adapters', _('Adapters'));
				devAdapters.modalonly = false;
				devAdapters.cfgvalue = function(id) {
					return [
						'OMCI: ' + (uci.get('fttr', id, 'omci_adapter') || 'auto'),
						'ACS: ' + (uci.get('fttr', id, 'bootstrap_adapter') || 'none'),
						'Prov: ' + (uci.get('fttr', id, 'provisioning_adapter') || 'none')
					].join(' · ');
				};

				var omciChoices = adapterChoices(caps, 'omci', [
					['auto', _('Auto')], ['generic', _('Generic G.988 Bridge')],
					['hwtc', 'Huawei HWTC'], ['hl202', 'H3C HL202'],
					['star', 'STAR'], ['zte', 'ZTE'], ['scty', 'SCTY'],
					['fiberhome', 'FiberHome'], ['realtek', 'Realtek'], ['umzq', 'UMZQ / UNP720Z']
				]);
				var bootChoices = adapterChoices(caps, 'bootstrap', [['none', _('None')], ['manual-acs', 'Manual ACS'], ['omci-acs', 'OMCI ACS'], ['hl202-mqtt-acs', 'HL202 MQTT ACS']]);
				var provChoices = adapterChoices(caps, 'provisioning', [['none', _('None')], ['hwtc-hw', 'hwtc-hw'], ['hl202-mqtt', 'hl202-mqtt'], ['openwrt-omci', 'OpenWrt OMCI']]);
				var supportedSets = {
					omci: new Set(omciChoices.map(function(c) { return c[0]; })),
					boot: new Set(bootChoices.map(function(c) { return c[0]; })),
					prov: new Set(provChoices.map(function(c) { return c[0]; }))
				};

				var snOpt = devSec.taboption('general', form.Value, 'optical_sn', _('Optical Serial Number'));
				snOpt.modalonly = true; snOpt.rmempty = false;
				snOptRef = snOpt;
				connected.forEach(function(d) {
					var model = (d.identity && d.identity.equipment_id) || d.model || _('ONU');
					snOpt.value(d.serial_number, model + ' · ' + d.serial_number + ' (ONU ' + d.onu_id + ')');
				});
				snOpt.description = _('Select an online O5 sub-gateway or enter an optical serial number manually.');

				var omciOpt = devSec.taboption('general', form.ListValue, 'omci_adapter', _('OMCI adapter'));
				omciOpt.modalonly = true; omciOpt.default = 'auto'; omciOpt.rmempty = false;
				omciChoices.forEach(function(c) { omciOpt.value(c[0], c[1]); });

				var bootOpt = devSec.taboption('general', form.ListValue, 'bootstrap_adapter', _('ACS bootstrap'));
				bootOpt.modalonly = true; bootOpt.default = 'none'; bootOpt.rmempty = false;
				bootChoices.forEach(function(c) { bootOpt.value(c[0], c[1]); });

				var provOpt = devSec.taboption('general', form.ListValue, 'provisioning_adapter', _('Business provisioning'));
				provOpt.modalonly = true; provOpt.default = 'none'; provOpt.rmempty = false;
				provChoices.forEach(function(c) { provOpt.value(c[0], c[1]); });

				var openwrtManaged = devSec.taboption('general', form.Flag, 'openwrt_omci_managed', _('Allow OpenWrt OMCI writes'));
				openwrtManaged.modalonly = true; openwrtManaged.default = '0'; openwrtManaged.rmempty = false; openwrtManaged.retain = true;
				openwrtManaged.depends('provisioning_adapter', 'openwrt-omci');
				openwrtManaged.description = _('Enable staged configuration writes over the OpenWrt private OMCI channel. When disabled, openwrt-omci only reads and previews planned changes.');

				snOpt.onchange = function(ev, id, val) {
					var live = connected.find(function(d) { return d.serial_number === String(val || ''); });
					if (!live) return;
					var rec = recommendAdapters(live, supportedSets);
					var u1 = omciOpt.getUIElement(id); if (u1) u1.setValue(rec.omci);
					var u2 = bootOpt.getUIElement(id); if (u2) u2.setValue(rec.bootstrap);
					var u3 = provOpt.getUIElement(id); if (u3) u3.setValue(rec.provisioning);
				};

				var devGrp = devSec.taboption('general', form.ListValue, 'group', _('Group'));
				devGrp.modalonly = true; devGrp.optional = true;
				devGrp.value('', _('No group'));
				devGrp.description = _('The group determines the device\'s template. Only OpenWrt OMCI devices may have no group; without a group there is no template target.');
				uci.sections('fttr', 'group').forEach(function(g) { devGrp.value(g['.name'], g.name || g['.name']); });

				if (supportsPinning) {
					var pinOpt = devSec.taboption('general', form.ListValue, 'onu_id', _('Fixed ONU interface'));
					pinOpt.modalonly = true; pinOpt.optional = true;
					pinOpt.value('', _('Automatic allocation'));
					(platform.onus || []).forEach(function(slot) {
						pinOpt.value(String(slot.onu_id), (slot.interface || ('fttr' + (slot.onu_id + 1))) + ' · ONU-ID ' + slot.onu_id);
					});
					var pinBtn = devSec.taboption('general', form.Button, '_pin_current', _('Use current interface'));
					pinBtn.modalonly = true; pinBtn.inputtitle = _('Pin current interface'); pinBtn.inputstyle = 'apply';
					pinBtn.onclick = function(ev, id) {
						var sn = String(snOpt.formvalue(id) || uci.get('fttr', id, 'optical_sn') || '').toUpperCase();
						var cur = connected.find(function(d) { return String(d.serial_number || '').toUpperCase() === sn; });
						if (!cur || cur.state !== 'o5_operation' || cur.onu_id == null) {
							ui.addNotification(null, E('p', {}, [_('Select a registered O5 device first.')]), 'warning');
							return;
						}
						var uiEl = pinOpt.getUIElement(id);
						if (uiEl) uiEl.setValue(String(cur.onu_id));
					};
				}

				o = devSec.taboption('cwmp', form.Flag, 'connection_request', _('Supports Connection Request')); o.modalonly = true; o.default = '1'; o.rmempty = false;
				o = devSec.taboption('cwmp', form.Flag, 'connection_request_defaults', _('Use backend defaults')); o.modalonly = true; o.default = '1'; o.depends('connection_request', '1');
				o = devSec.taboption('cwmp', form.Value, 'connection_request_username', _('CPE Connection Request username')); o.modalonly = true; o.optional = true; o.depends({ connection_request: '1', connection_request_defaults: '0' });
				o = devSec.taboption('cwmp', form.Value, 'connection_request_password', _('CPE Connection Request password')); o.modalonly = true; o.password = true; o.optional = true; o.depends({ connection_request: '1', connection_request_defaults: '0' });
				o = devSec.taboption('cwmp', form.Value, 'connection_request_port', _('CPE Connection Request port')); o.modalonly = true; o.datatype = 'port'; o.default = '7547'; o.depends({ connection_request: '1', connection_request_defaults: '0' });

				o = devSec.taboption('advanced', form.ListValue, 'wifi_cleanup', _('Unconfigured WLANs'));
				o.modalonly = true; o.default = 'disable';
				o.value('disable', _('Disable (keep WLAN object)')); o.value('preserve', _('Leave unchanged')); o.value('delete', _('Delete WLAN object'));
				addAuthFields(devSec, 'auth', true);
			} else if (tabId === 'templates') {
				var tplSec = m.section(form.GridSection, 'template', _('Configuration Templates'));
				tplSec.anonymous = true; tplSec.addremove = true;
				o = tplSec.option(form.Value, 'name', _('Name')); o.rmempty = false;
				var tplStat = tplSec.option(form.DummyValue, '_counts', _('Linked Items'));
				tplStat.modalonly = false;
				tplStat.cfgvalue = function(id) {
					var w = uci.sections('fttr', 'wifi').filter(function(x) { return x.template === id; }).length;
					var n = uci.sections('fttr', 'network').filter(function(x) { return x.template === id; }).length;
					var g = uci.sections('fttr', 'group').filter(function(x) { return x.template === id; }).length;
					return _('%d SSIDs · %d Networks · %d Groups').format(w, n, g);
				};
				sectionEditors.template = tplSec;
			} else if (tabId === 'wifi') {
				var wifiSec = m.section(form.GridSection, 'wifi', _('Wi-Fi SSIDs'));
				wifiSec.anonymous = true; wifiSec.addremove = true;
				var wTpl = wifiSec.option(form.ListValue, 'template', _('Template')); wTpl.rmempty = false;
				uci.sections('fttr', 'template').forEach(function(t) { wTpl.value(t['.name'], t.name || t['.name']); });
				[
					['enabled', _('Enabled')],
					['broadcast', _('Broadcast SSID')]
				].forEach(function(pair) {
					var key = pair[0];
					var fl = wifiSec.option(form.Flag, key, pair[1]);
					fl.modalonly = true;
					fl.rmempty = false;
					fl.default = '1';
					fl.description = _('An existing empty value is kept unless you change this setting.');
					var touched = new Set();
					var origRender = fl.renderWidget;
					fl.renderWidget = function(id, index, val) {
						touched.delete(id);
						var norm = val === 'true' ? '1' : (val === 'false' ? '0' : val);
						var widget = origRender.call(this, id, index, norm);
						var bind = function(node) {
							if (node && node.addEventListener)
								node.addEventListener('change', function() { touched.add(id); });
							return node;
						};
						return (widget && typeof widget.then === 'function') ? widget.then(bind) : bind(widget);
					};
					var origParse = fl.parse;
					fl.parse = function(id) {
						if (this.isActive(id) && this.isValid(id) && !touched.has(id)) {
							var stored = uci.get('fttr', id, key);
							if (stored == null || stored === '' || stored === 'true' || stored === 'false')
								return Promise.resolve();
						}
						return origParse.call(this, id);
					};
				});
				var wSsid = wifiSec.option(form.Value, 'ssid', _('SSID')); wSsid.rmempty = false;
				wSsid.validate = function(id, v) { var l = utf8Len(v); return l >= 1 && l <= 32 ? true : _('SSID must be 1–32 bytes.'); };
				o = wifiSec.option(form.ListValue, 'radio', _('Band')); o.value('2g', '2.4 GHz'); o.value('5g', '5 GHz'); o.default = '2g';
				o = wifiSec.option(form.ListValue, 'security', _('Security'));
				o.value('', _('Keep current key')); o.value('wpa2-psk', 'WPA2-PSK'); o.value('wpa3-sae', 'WPA3-SAE');
				o.value('wpa2-psk/wpa3-sae', 'WPA2-PSK / WPA3-SAE'); o.value('wpa-psk/wpa2-psk', 'WPA-PSK / WPA2-PSK'); o.value('none', _('None (Open)'));
				var wKey = wifiSec.option(form.Value, 'key', _('Password'));
				wKey.password = true; wKey.modalonly = true; wKey.retain = true;
				['wpa2-psk', 'wpa3-sae', 'wpa2-psk/wpa3-sae', 'wpa-psk/wpa2-psk'].forEach(function(sv) { wKey.depends('security', sv); });
				wKey.validate = function(id, v) { var l = utf8Len(v); return l >= 8 && l <= 63 ? true : _('Password must be 8–63 bytes.'); };
				sectionEditors.wifi = wifiSec;
			} else if (tabId === 'networks') {
				var netSec = m.section(form.GridSection, 'network', _('VLAN & Port Networks'));
				netSec.anonymous = true; netSec.addremove = true;
				var nTpl = netSec.option(form.ListValue, 'template', _('Template')); nTpl.rmempty = false;
				uci.sections('fttr', 'template').forEach(function(t) { nTpl.value(t['.name'], t.name || t['.name']); });
				o = netSec.option(form.Value, 'name', _('Name')); o.rmempty = false;
				o = netSec.option(form.Value, 'vlan', _('Uplink VLAN')); o.datatype = 'range(1,4094)'; o.placeholder = '1–4094'; o.rmempty = false;
				o = netSec.option(form.Value, 'priority', _('802.1p priority (PCP)')); o.datatype = 'range(0,7)'; o.default = '0'; o.modalonly = true;
				o.description = _('802.1p priority (0–7). Must be 0 for templates used by OpenWrt OMCI devices.');
				var nSvc = netSec.option(form.MultiValue, 'service_list', _('WAN Service List'));
				SERVICE_LABELS.forEach(function(sv) { nSvc.value(sv, sv); });
				nSvc.rmempty = false; nSvc.validate = function(id, v) { return validateServiceList(v); };
				var nSsid = netSec.option(form.MultiValue, 'ssid', _('SSIDs')); nSsid.modalonly = true; nSsid.rmempty = true;
				uci.sections('fttr', 'wifi').forEach(function(w) { nSsid.value(w['.name'], (w.ssid || w['.name']) + ' (' + (w.radio || '') + ')'); });
				var nPorts = netSec.option(form.MultiValue, 'port', _('Untagged LAN ports')); nPorts.modalonly = true;
				['lan1', 'lan2', 'lan3', 'lan4'].forEach(function(p) { nPorts.value(p, p.toUpperCase()); });
				var nTagged = netSec.option(form.MultiValue, 'tagged_port', _('Tagged LAN ports')); nTagged.modalonly = true; nTagged.rmempty = true;
				nTagged.description = _('Optional trunk LAN ports carrying this network\'s VLAN tag (openwrt-omci).');
				['lan1', 'lan2', 'lan3', 'lan4'].forEach(function(p) { nTagged.value(p, p.toUpperCase()); });
				sectionEditors.network = netSec;
			}

			return m;
		}

		function ensureSubTab(tabId) {
			if (subTabPromises[tabId]) return subTabPromises[tabId];
			var m = buildSubTabMap(tabId);
			subTabMaps[tabId] = m;
			var pane = E('div', { style: tabId === activeSubTab ? '' : 'display:none' });
			subTabPanes[tabId] = pane;
			subTabHost.appendChild(pane);
			subTabPromises[tabId] = m.render().then(function(el) {
				pane.replaceChildren(el);
				return m;
			});
			return subTabPromises[tabId];
		}

		function renderSubTabsBar() {
			subTabsBar.replaceChildren(E('div', { class: 'ft-tabs', style: 'margin-bottom:10px' }, subTabDefs.map(function(d) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeSubTab === d[0] ? ' is-active' : ''),
					click: function() { switchSubTab(d[0]); }
				}, [d[1]]);
			})));
		}

		function switchSubTab(id) {
			activeSubTab = id;
			renderSubTabsBar();
			Object.keys(subTabPanes).forEach(function(k) {
				subTabPanes[k].style.display = k === id ? '' : 'none';
			});
			return ensureSubTab(id).then(function() {
				if (subTabPanes[id]) subTabPanes[id].style.display = '';
			});
		}

		var kindToTab = {
			omci_auth: 'auth',
			template: 'templates',
			group: 'devices',
			device: 'devices',
			wifi: 'wifi',
			network: 'networks'
		};

		function findEditorAsync(kind) {
			var tabId = kindToTab[kind];
			if (!tabId) return Promise.resolve(null);
			return switchSubTab(tabId).then(function() {
				return sectionEditors[kind] || null;
			});
		}

		this.handleSave = function() {
			var keys = Object.keys(subTabMaps);
			keys.forEach(function(k) { subTabMaps[k].checkDepends(); });
			return Promise.all(keys.map(function(k) { return subTabMaps[k].parse(); })).then(function() {
				var snap = snapshotConfig();
				var issues = validateConfig(snap);
				if (issues.length)
					throw new Error(issues.map(function(i) { return '[' + i.kind + '.' + i.sectionId + '.' + i.field + '] ' + i.message; }).join('\n'));
				if (platform.platform_id === 'fiberhome-an4475-g2') {
					var maxCnt = Number(uci.get('fttr', 'fiberhome', 'onu_count') || UCI_DEFAULTS.fiberhome.onu_count);
					if (snap.device.some(function(d) { return d.onu_id != null && d.onu_id !== '' && Number(d.onu_id) >= maxCnt; }))
						throw new Error(_('A fixed ONU interface is outside the configured count.'));
				}
				uci.unset('fttr', 'acs', 'listen');
				uci.unset('fttr', 'management', 'acs_url');
				if (!svcRunning)
					return null;
				return fttr.api.configCheckCandidate(encodeUciCandidate()).then(function(res) {
					if (res && res.error)
						throw new Error(String(res.error));
					if (res && typeof res === 'object')
						showCheck(res);
				});
			}).then(function() {
				return uci.save();
			}).then(function() {
				return uci.load('fttr');
			}).then(function() {
				return Promise.all(keys.map(function(k) { return subTabMaps[k].renderContents(); }));
			}).catch(function(e) {
				ui.showModal(_('Save error'), [
					E('p', {}, [_('An error occurred while saving the form:')]),
					E('p', {}, [E('em', { style: 'white-space:pre-wrap' }, [e && e.message ? e.message : String(e)])]),
					E('div', { class: 'right' }, [
						E('button', { class: 'cbi-button', click: ui.hideModal }, [_('Dismiss')])
					])
				]);
				return Promise.reject(e);
			});
		};

		this.handleReset = function() {
			var keys = Object.keys(subTabMaps);
			uci.unload('fttr');
			return uci.load('fttr').then(function() {
				return Promise.all(keys.map(function(k) { return subTabMaps[k].renderContents(); }));
			});
		};

		var backendErr = null;
		var cmdOutput = E('pre', { class: 'ft-pre', style: 'display:none' });
		var checkBanner = E('div', {});
		var checkBadge = svcRunning ? fttr.badge(_('Checking…'), '') : fttr.badge(_('Subsystem Disabled'), 'danger');

		if (!svcRunning) {
			checkBanner.replaceChildren(E('div', { class: 'ft-alert is-warn' }, [
				_('FTTR subsystem is currently disabled and fttr0–fttr16 have been removed from br-lan. You may still edit UCI settings below, or enable the master switch to resume operation.')
			]));
		}

		function showCheck(res) {
			backendErr = res && res.error ? res.error : null;
			checkBadge.className = 'ft-badge ' + (backendErr ? 'ft-warn' : 'ft-good');
			checkBadge.textContent = backendErr ? _('Needs attention') : _('Valid');
			if (backendErr) {
				checkBanner.replaceChildren(E('div', { class: 'ft-alert is-danger' }, [
					E('strong', {}, [_('Configuration check warning: ')]), String(backendErr)
				]));
			} else {
				checkBanner.replaceChildren();
			}
		}

		function runAction(label, fn) {
			cmdOutput.style.display = '';
			cmdOutput.textContent = label + '…';
			return fn().then(function(res) {
				cmdOutput.textContent = JSON.stringify(res, null, 2);
				if (res && typeof res === 'object') showCheck(res);
			}).catch(function(err) {
				cmdOutput.textContent = err && err.message ? err.message : String(err);
			});
		}

		var masterRow = E('div', { class: 'ft-master-row' }, [
			E('div', { class: 'ft-master-row-info' }, [
				E('div', { class: 'ft-master-row-title' }, [
					E('span', {}, [_('FTTR Subsystem Master Switch')]),
					fttr.badge(svcRunning ? _('Running') : _('Stopped'), svcRunning ? 'good' : 'danger'),
					fttr.badge(svcState.enabled ? _('Autostart Enabled') : _('Autostart Disabled'), svcState.enabled ? 'info' : '')
				]),
				E('span', { class: 'ft-note', style: 'margin:0' }, [
					_('Disabling stops fttrd, powers down the optical laser, removes fttr0–fttr16 from br-lan, and disables startup on boot.')
				])
			]),
			fttr.createMasterSwitch(svcState, {
				onDone: function() { window.location.reload(); }
			})
		]);

		var toolbarCard = fttr.card(_('Configuration Validation, Repair & Service Control'), checkBadge, [
			masterRow,
			checkBanner,
			E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					click: function() { openRecoveryModal(findEditorAsync, backendErr); }
				}, [_('Review & Repair')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					disabled: !svcRunning ? '' : null,
					click: function() { runAction(_('Checking configuration'), fttr.api.configCheck); }
				}, [_('Check Config')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					disabled: (!L.hasViewPermission() || !svcRunning) ? '' : null,
					click: function() {
						runAction(_('Reloading FTTR daemon'), function() {
							return fttr.api.configReload().then(fttr.api.configCheck);
						});
					}
				}, [_('Reload Daemon')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-negative',
					disabled: (!L.hasViewPermission() || !svcRunning) ? '' : null,
					click: function() { runAction(_('Restarting FTTR service'), fttr.api.restartService); }
				}, [_('Restart Service')])
			]),
			cmdOutput
		]);

		var activeTab = fttr.initialTabFromHash(['uci', 'about'], 'uci');
		var tabsMount = E('div', {});
		var aboutWrap = E('div', { style: 'display:none' });
		var aboutBuilt = false;
		var uciWrap = E('div', {}, [toolbarCard, subTabsBar, subTabHost]);

		function ensureAbout() {
			if (aboutBuilt) return;
			aboutBuilt = true;
			aboutWrap.replaceChildren(buildAboutPanel(platform));
		}

		function switchTab(id) {
			activeTab = id;
			fttr.setTabHash(id);
			uciWrap.style.display = id === 'uci' ? '' : 'none';
			aboutWrap.style.display = id === 'about' ? '' : 'none';
			if (id === 'about') ensureAbout();
			else ensureSubTab(activeSubTab);
			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, [
				['uci', _('UCI Configuration')],
				['about', _('Platform & About')]
			].map(function(t) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === t[0] ? ' is-active' : ''),
					click: function() { switchTab(t[0]); }
				}, [t[1]]);
			})));
		}

		renderSubTabsBar();
		var initialRenderTask = activeTab === 'about'
			? (ensureAbout(), Promise.resolve())
			: ensureSubTab(activeSubTab);

		return initialRenderTask.then(function() {
			switchTab(activeTab);

			var pageRoot = fttr.setupLivePage(
				_('FTTR Configuration & System'),
				isTyfza1
					? _('Configure Tianyi TYFZA1 downstream bridge (br-lan), TR-069 VLAN, enrolled ONUs, Wi-Fi/VLAN templates, repair consistency issues, and view platform documentation.')
					: _('Configure FTTR controller bridge, CWMP ACS listener, management network, enrolled sub-gateways, templates, and view platform documentation.'),
				E('div', {}, [tabsMount, uciWrap, aboutWrap]),
				null,
				null,
				{ eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Configuration & System') : _('FTTR · Configuration & System') }
			);

			/* Post-paint non-blocking hydration: configCheck (~20ms) + getStatus (~210ms) */
			if (svcRunning) {
				window.setTimeout(function() {
					if (!pageRoot || !pageRoot.isConnected) return;
					fttr.api.configCheck().then(function(res) {
						if (!pageRoot || !pageRoot.isConnected) return;
						showCheck(res);
					}).catch(function(err) {
						if (!pageRoot || !pageRoot.isConnected) return;
						showCheck({ error: err && err.message ? err.message : String(err) });
					});

					fttr.api.getStatus().then(function(st) {
						if (!pageRoot || !pageRoot.isConnected || !st) return;
						liveStatus = st;
						connected = st.sub_gateways || [];
						if (st.onu_pinning !== undefined) supportsPinning = Boolean(st.onu_pinning);
						if (!backendErr && st.onu_pinning && (st.onu_pinning.startup_error || st.onu_pinning.config_error)) {
							showCheck({ error: st.onu_pinning.startup_error || st.onu_pinning.config_error });
						}
						dsRunningEl.textContent = formatDownstreamRunning(st.downstream);
						if (snOptRef) {
							var existing = new Set(snOptRef.keylist || []);
							connected.forEach(function(d) {
								if (!existing.has(d.serial_number)) {
									var model = (d.identity && d.identity.equipment_id) || d.model || _('ONU');
									snOptRef.value(d.serial_number, model + ' · ' + d.serial_number + ' (ONU ' + d.onu_id + ')');
								}
							});
						}
						var devNodes = subTabHost.querySelectorAll('[data-fttr-dev-id]');
						for (var i = 0; i < devNodes.length; i++) {
							var did = devNodes[i].getAttribute('data-fttr-dev-id');
							if (did) devNodes[i].textContent = formatDeviceSummary(did);
						}
					}).catch(function() {
						dsRunningEl.textContent = _('Status unavailable');
					});
				}, 20);
			}

			return pageRoot;
		});
	}
});
