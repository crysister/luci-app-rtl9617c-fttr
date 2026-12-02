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

function snapshotConfig() {
	return {
		template: uci.sections('fttr', 'template'),
		group: uci.sections('fttr', 'group'),
		device: uci.sections('fttr', 'device'),
		wifi: uci.sections('fttr', 'wifi'),
		network: uci.sections('fttr', 'network')
	};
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

	data.template.forEach(function(r) {
		if (!String(r.name || '').trim()) add('template', r, 'name', _('Name is required.'));
	});
	['wifi', 'network', 'group'].forEach(function(kind) {
		data[kind].forEach(function(r) {
			if (r.template && !templates.has(String(r.template)))
				add(kind, r, 'template', _('References a missing template.'));
		});
	});
	data.wifi.forEach(function(r) {
		var len = utf8Len(r.ssid);
		if (len < 1 || len > 32) add('wifi', r, 'ssid', _('SSID must be 1–32 bytes.'));
		if (r.radio !== '2g' && r.radio !== '5g') add('wifi', r, 'radio', _('Select a wireless band (2g / 5g).'));
		if (['wpa2-psk', 'wpa3-sae', 'wpa2-psk/wpa3-sae', 'wpa-psk/wpa2-psk'].indexOf(String(r.security || '')) >= 0) {
			var kLen = utf8Len(r.key);
			if (kLen < 8 || kLen > 63) add('wifi', r, 'key', _('Password must be 8–63 bytes.'));
		}
	});
	data.network.forEach(function(r) {
		if (!String(r.name || '').trim()) add('network', r, 'name', _('Name is required.'));
		var sv = validateServiceList(r.service_list);
		if (sv !== true) add('network', r, 'service_list', sv);
		toList(r.ssid).forEach(function(id) {
			var w = wifiById[id];
			if (!w || w.template !== r.template)
				add('network', r, 'ssid', _('Select SSIDs belonging to this network\'s template.'));
		});
	});
	data.device.forEach(function(r) {
		if (r.group && !groups.has(String(r.group)))
			add('device', r, 'group', _('References a missing group.'));
		if (String(r.auth_mode || '') === 'loid_password') {
			if (!r.auth_loid || r.auth_loid.length > 24) add('device', r, 'auth_loid', _('Expected LOID must be 1–24 printable ASCII characters.'));
			if (!r.auth_password || r.auth_password.length > 12) add('device', r, 'auth_password', _('Expected password must be 1–12 printable ASCII characters.'));
		}
	});
	return issues;
}

function openRecoveryModal(rootSec, backendError) {
	var data = snapshotConfig();
	var issues = validateConfig(data);
	var grouped = {};
	issues.forEach(function(iss) {
		var key = iss.kind + '/' + iss.sectionId;
		if (!grouped[key]) grouped[key] = { kind: iss.kind, sectionId: iss.sectionId, row: iss.row, items: [] };
		grouped[key].items.push(iss);
	});
	var entries = Object.keys(grouped).map(function(k) { return grouped[k]; });

	function findEditor(kind) {
		var kids = rootSec.children || [];
		for (var i = 0; i < kids.length; i++) {
			if (kids[i].subsection && kids[i].subsection.sectiontype === kind)
				return kids[i].subsection;
		}
		return null;
	}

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
						disabled: !L.hasViewPermission(),
						click: function() {
							var ed = findEditor(ent.kind);
							if (!ed) return;
							ui.hideModal();
							ed.renderMoreOptionsModal(ent.sectionId);
						}
					}, [_('Edit to Repair')]),
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-negative ft-btn-sm',
						disabled: !L.hasViewPermission(),
						click: function(ev) {
							var ed = findEditor(ent.kind);
							if (!ed) return;
							ed.handleRemove(ent.sectionId, ev).then(function() { openRecoveryModal(rootSec, backendError); });
						}
					}, [_('Delete Entry')])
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
	mode.value('loid_password', _('LOID and password'));
	mode.default = isDevice ? 'inherit' : 'disabled';
	mode.rmempty = false;
	if (isDevice) mode.modalonly = true;
	if (!isDevice) {
		mode.write = function(id, val) {
			uci.set('fttr', id, 'auth_mode', val);
			uci.set('fttr', id, 'schema_version', '1');
		};
	}

	var loid = addOpt(form.Value, 'auth_loid', _('Expected LOID'));
	loid.depends('auth_mode', 'loid_password');
	loid.rmempty = false;
	if (isDevice) loid.modalonly = true;
	loid.validate = function(id, v) {
		return typeof v === 'string' && v.length > 0 && v.length <= 24 && /^[\x20-\x7e]+$/.test(v)
			? true : _('Use 1–24 printable ASCII characters.');
	};

	var pass = addOpt(form.Value, 'auth_password', _('Expected password'));
	pass.depends('auth_mode', 'loid_password');
	pass.password = true;
	pass.rmempty = false;
	if (isDevice) pass.modalonly = true;
	pass.validate = function(id, v) {
		return typeof v === 'string' && v.length > 0 && v.length <= 12 && /^[\x20-\x7e]+$/.test(v)
			? true : _('Use 1–12 printable ASCII characters.');
	};
}

function buildAboutPanel(platform) {
	var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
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
			desc: _('FTTR controller daemon, Pango FPGA OLT driver, OMCI & CWMP TR-069 provisioning backend, and fttrctl CLI utility.')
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
			fttr.card(_('Logical ONU Capacity'), fttr.badge('GPON OLT', 'good'), [
				E('div', { class: 'ft-kpi' }, [_('%d slots').format((platform.onus || []).length)]),
				E('p', { class: 'ft-note' }, [isTyfza1 ? _('Pango P2GL 2.5G FPGA OLT (fttr1–fttr16)') : _('Logical FTTR ONU ports')])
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
		return Promise.all([
			fttr.api.getCapabilities().catch(function() { return null; }),
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			uci.load('fttr'),
			fttr.api.configCheck().catch(function(err) { return { error: String(err) }; }),
			fttr.api.getStatus().catch(function() { return { sub_gateways: [] }; })
		]).then(function(res) {
			var platform = res[1];
			addMissingSection('acs', UCI_DEFAULTS.acs);
			if (platform && platform.platform_id === 'fiberhome-an4475-g2')
				addMissingSection('fiberhome', UCI_DEFAULTS.fiberhome);
			addMissingSection('provisioning', UCI_DEFAULTS.provisioning);
			addMissingSection('management', UCI_DEFAULTS.management);
			addMissingSection('mqtt_bridge', UCI_DEFAULTS.mqtt_bridge);
			addMissingSection('acs_bridge', UCI_DEFAULTS.acs_bridge);
			addMissingSection('omci_auth', UCI_DEFAULTS.omci_auth, 'omci_auth_global');
			return {
				capabilities: res[0],
				platform: platform,
				check: res[3],
				status: res[4] || { sub_gateways: [] }
			};
		});
	},

	render: function(ctx) {
		fttr.ensureCss();
		var platform = ctx.platform || { platform_id: '', vendor: '', model: '', onus: [] };
		var caps = ctx.capabilities;
		var status = ctx.status || {};
		var connected = status.sub_gateways || [];
		var isTyfza1 = platform.platform_id === 'tianyi-tyfza1';
		var supportsPinning = Boolean(status.onu_pinning) || (status.onu_pinning === undefined && !isTyfza1);

		var m = new form.Map('fttr');
		var s = m.section(form.NamedSection, 'acs', 'acs');
		s.addremove = false;
		s.anonymous = false;

		s.tab('basic', _('Basic & Bridge'));
		s.tab('auth', _('ONU Authentication'));
		s.tab('devices', _('Devices & Groups'));
		s.tab('templates', _('Templates'));
		s.tab('wifi', _('SSIDs'));
		s.tab('networks', _('Networks'));

		/* ---- TAB 1: Basic & Bridge ---- */
		if (isTyfza1 || platform.platform_id === 'h3c-hm2004-du' || platform.platform_id === 'fiberhome-an4475-g2' || status.downstream) {
			var dsBridge = s.taboption('basic', form.Value, '_downstream_bridge', _('FTTR downstream bridge'));
			dsBridge.optional = true; dsBridge.rmempty = true; dsBridge.placeholder = 'br-lan';
			dsBridge.description = _('Existing Linux bridge attaching fttr1..fttrN ports (default: br-lan). Restart FTTR to apply.');
			dsBridge.cfgvalue = function() { return String(uci.get('fttr', 'downstream', 'bridge') || ''); };
			dsBridge.write = function(id, val) {
				if (!uci.get('fttr', 'downstream')) uci.add('fttr', 'downstream', 'downstream');
				uci.set('fttr', 'downstream', 'bridge', val);
			};
			dsBridge.remove = function() { if (uci.get('fttr', 'downstream')) uci.unset('fttr', 'downstream', 'bridge'); };
			dsBridge.validate = function(id, val) {
				return !val || (/^[a-zA-Z0-9_.-]{1,15}$/.test(val) && val !== '.' && val !== '..')
					? true : _('Enter a valid Linux interface name (up to 15 characters).');
			};

			var dsPorts = s.taboption('basic', form.Value, '_downstream_ports', _('Downstream bridge port limit'));
			dsPorts.optional = true; dsPorts.rmempty = true; dsPorts.datatype = 'and(uinteger,range(1,128))';
			dsPorts.placeholder = _('All available');
			dsPorts.description = _('Bridge existing fttr1 through fttrN. Leave blank to attach all available ports.');
			dsPorts.cfgvalue = function() { return String(uci.get('fttr', 'downstream', 'bridge_ports') || ''); };
			dsPorts.write = function(id, val) {
				if (!uci.get('fttr', 'downstream')) uci.add('fttr', 'downstream', 'downstream');
				uci.set('fttr', 'downstream', 'bridge_ports', val);
			};
			dsPorts.remove = function() { if (uci.get('fttr', 'downstream')) uci.unset('fttr', 'downstream', 'bridge_ports'); };

			var dsRunning = s.taboption('basic', form.DummyValue, '_downstream_running', _('Running downstream bridge'));
			dsRunning.cfgvalue = function() {
				var d = status.downstream;
				if (!d) return _('Status unavailable');
				var cnt = (d.ports || []).filter(function(p) { return p.master === d.bridge; }).length;
				return [
					d.bridge || '—',
					_('%d / %d ports attached').format(cnt, (d.ports || []).length),
					d.pending_restart ? _('Pending restart') : '',
					d.config_error || d.apply_error || ''
				].filter(Boolean).join(' · ');
			};
		}

		if (platform.platform_id === 'fiberhome-an4475-g2') {
			var fhSec = s.taboption('basic', form.SectionValue, '_fiberhome', form.NamedSection, 'fiberhome', 'fiberhome', _('FiberHome AN4475-G2 Options')).subsection;
			fhSec.addremove = false;
			var fhCnt = fhSec.option(form.Value, 'onu_count', _('ONU interface count'));
			fhCnt.datatype = 'range(1,128)'; fhCnt.default = '128'; fhCnt.rmempty = false;
			var fhSnap = fhSec.option(form.Flag, 'rx_snapshot', _('FSL RX register snapshots'));
			fhSnap.default = '0'; fhSnap.rmempty = false;
		}

		var acsSec = s.taboption('basic', form.SectionValue, '_acs_sec', form.NamedSection, 'acs', 'acs', _('Local CWMP / ACS Listener')).subsection;
		acsSec.addremove = false;
		var o;
		o = acsSec.option(form.Flag, 'enabled', _('Enable ACS')); o.default = '1'; o.rmempty = false;
		o = acsSec.option(form.Value, 'port', _('Listen port')); o.datatype = 'port'; o.default = '7547'; o.rmempty = false;
		o = acsSec.option(form.Value, 'path', _('CWMP path')); o.default = '/cwmp'; o.rmempty = false;
		o.validate = function(id, v) { return typeof v === 'string' && v.charAt(0) === '/' ? true : _('The path must start with "/".'); };
		o = acsSec.option(form.Value, 'username', _('HTTP Basic username')); o.optional = true; o.rmempty = true;
		o = acsSec.option(form.Value, 'password', _('HTTP Basic password')); o.password = true; o.optional = true; o.rmempty = true;

		var mgmtSec = s.taboption('basic', form.SectionValue, '_mgmt_sec', form.NamedSection, 'management', 'management', _('TR-069 Isolated Management Network (br-tr069)')).subsection;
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
		var provSec = s.taboption('basic', form.SectionValue, '_prov_sec', form.NamedSection, provId, 'provisioning', _('Provisioning & Synchronization Policy')).subsection;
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

		var mqttSec = s.taboption('basic', form.SectionValue, '_mqtt_sec', form.NamedSection, 'mqtt_bridge', 'mqtt_bridge', _('Bridge-Mode MQTT Redirect')).subsection;
		mqttSec.addremove = false;
		o = mqttSec.option(form.Flag, 'enabled', _('Enable bridge-mode MQTT redirect')); o.default = '0'; o.rmempty = false;

		var abSec = s.taboption('basic', form.SectionValue, '_ab_sec', form.NamedSection, 'acs_bridge', 'acs_bridge', _('Arbitrary-IP ACS Hijack & Redirect')).subsection;
		abSec.addremove = false;
		o = abSec.option(form.Flag, 'enabled', _('Enable arbitrary-IP ACS redirect')); o.default = '0'; o.rmempty = false;
		o = abSec.option(form.Flag, 'management_gateway', _('Advertise isolated management gateway (DHCP Option 3)'));
		o.default = '0'; o.depends('enabled', '1');

		var redirSec = s.taboption('basic', form.SectionValue, '_acs_redirect', form.GridSection, 'acs_redirect', _('ACS Redirect Rules')).subsection;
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

		/* ---- TAB 2: ONU Authentication ---- */
		var authId = (uci.sections('fttr', 'omci_auth')[0] && uci.sections('fttr', 'omci_auth')[0]['.name']) || 'omci_auth_global';
		var authSec = s.taboption('auth', form.SectionValue, '_auth_sec', form.NamedSection, authId, 'omci_auth', _('Global OMCI Authentication Policy')).subsection;
		authSec.addremove = false;
		addAuthFields(authSec, null, false);

		/* ---- TAB 3: Devices & Groups ---- */
		var grpSec = s.taboption('devices', form.SectionValue, '_groups', form.GridSection, 'group', _('Device Groups')).subsection;
		grpSec.anonymous = true; grpSec.addremove = true;
		o = grpSec.option(form.Value, 'name', _('Name')); o.rmempty = false;
		var grpTpl = grpSec.option(form.ListValue, 'template', _('Template'));
		grpTpl.optional = true;
		uci.sections('fttr', 'template').forEach(function(t) { grpTpl.value(t['.name'], t.name || t['.name']); });

		var devSec = s.taboption('devices', form.SectionValue, '_devices', form.GridSection, 'device', _('Enrolled Optical Sub-Gateways')).subsection;
		devSec.anonymous = true; devSec.addremove = true;
		devSec.tab('general', _('General'));
		devSec.tab('cwmp', _('CWMP'));
		devSec.tab('advanced', _('Advanced'));
		devSec.tab('auth', _('Authentication'));

		var devPrev = devSec.option(form.DummyValue, '_summary', _('Sub-Gateway'));
		devPrev.modalonly = false;
		devPrev.cfgvalue = function(id) {
			var sn = String(uci.get('fttr', id, 'optical_sn') || '');
			var live = connected.find(function(d) { return d.serial_number === sn; });
			var model = (live && ((live.identity && live.identity.equipment_id) || live.model)) || uci.get('fttr', id, 'name') || _('ONU');
			return sn ? (model + ' · ' + sn + (live && live.state === 'o5_operation' ? (' · ' + _('O5 Online')) : (' · ' + _('Offline')))) : _('New device');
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

		var omciChoices = adapterChoices(caps, 'omci', [['auto', 'Auto'], ['generic', 'Generic G.988 Bridge'], ['hwtc', 'Huawei HWTC'], ['hl202', 'H3C HL202']]);
		var bootChoices = adapterChoices(caps, 'bootstrap', [['none', 'None'], ['manual-acs', 'Manual ACS'], ['omci-acs', 'OMCI ACS'], ['hl202-mqtt-acs', 'HL202 MQTT ACS']]);
		var provChoices = adapterChoices(caps, 'provisioning', [['none', 'None'], ['hwtc-hw', 'hwtc-hw'], ['hl202-mqtt', 'hl202-mqtt']]);
		var supportedSets = {
			omci: new Set(omciChoices.map(function(c) { return c[0]; })),
			boot: new Set(bootChoices.map(function(c) { return c[0]; })),
			prov: new Set(provChoices.map(function(c) { return c[0]; }))
		};

		var snOpt = devSec.taboption('general', form.Value, 'optical_sn', _('Optical Serial Number'));
		snOpt.modalonly = true; snOpt.rmempty = false;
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
		devGrp.value('', _('None'));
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

		/* ---- TAB 4: Templates ---- */
		var tplSec = s.taboption('templates', form.SectionValue, '_templates', form.GridSection, 'template', _('Configuration Templates')).subsection;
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

		/* ---- TAB 5: SSIDs ---- */
		var wifiSec = s.taboption('wifi', form.SectionValue, '_wifi', form.GridSection, 'wifi', _('Wi-Fi SSIDs')).subsection;
		wifiSec.anonymous = true; wifiSec.addremove = true;
		var wTpl = wifiSec.option(form.ListValue, 'template', _('Template')); wTpl.rmempty = false;
		uci.sections('fttr', 'template').forEach(function(t) { wTpl.value(t['.name'], t.name || t['.name']); });
		var wSsid = wifiSec.option(form.Value, 'ssid', _('SSID')); wSsid.rmempty = false;
		wSsid.validate = function(id, v) { var l = utf8Len(v); return l >= 1 && l <= 32 ? true : _('SSID must be 1–32 bytes.'); };
		o = wifiSec.option(form.ListValue, 'radio', _('Band')); o.value('2g', '2.4 GHz'); o.value('5g', '5 GHz'); o.default = '2g';
		o = wifiSec.option(form.ListValue, 'security', _('Security'));
		o.value('', _('Keep current key')); o.value('wpa2-psk', 'WPA2-PSK'); o.value('wpa3-sae', 'WPA3-SAE');
		o.value('wpa2-psk/wpa3-sae', 'WPA2-PSK / WPA3-SAE'); o.value('wpa-psk/wpa2-psk', 'WPA-PSK / WPA2-PSK'); o.value('none', _('None (Open)'));
		var wKey = wifiSec.option(form.Value, 'key', _('Password'));
		wKey.password = true; wKey.modalonly = true;
		['wpa2-psk', 'wpa3-sae', 'wpa2-psk/wpa3-sae', 'wpa-psk/wpa2-psk'].forEach(function(sv) { wKey.depends('security', sv); });
		wKey.validate = function(id, v) { var l = utf8Len(v); return l >= 8 && l <= 63 ? true : _('Password must be 8–63 bytes.'); };

		/* ---- TAB 6: Networks ---- */
		var netSec = s.taboption('networks', form.SectionValue, '_networks', form.GridSection, 'network', _('VLAN & Port Networks')).subsection;
		netSec.anonymous = true; netSec.addremove = true;
		var nTpl = netSec.option(form.ListValue, 'template', _('Template')); nTpl.rmempty = false;
		uci.sections('fttr', 'template').forEach(function(t) { nTpl.value(t['.name'], t.name || t['.name']); });
		o = netSec.option(form.Value, 'name', _('Name')); o.rmempty = false;
		o = netSec.option(form.Value, 'vlan', _('VLAN')); o.datatype = 'range(0,4094)'; o.default = '0'; o.rmempty = false;
		o = netSec.option(form.Value, 'priority', _('Priority')); o.datatype = 'range(0,7)'; o.default = '0'; o.modalonly = true;
		var nSvc = netSec.option(form.MultiValue, 'service_list', _('WAN Service List'));
		SERVICE_LABELS.forEach(function(sv) { nSvc.value(sv, sv); });
		nSvc.rmempty = false; nSvc.validate = function(id, v) { return validateServiceList(v); };
		var nSsid = netSec.option(form.MultiValue, 'ssid', _('SSIDs')); nSsid.modalonly = true; nSsid.rmempty = true;
		uci.sections('fttr', 'wifi').forEach(function(w) { nSsid.value(w['.name'], (w.ssid || w['.name']) + ' (' + (w.radio || '') + ')'); });
		var nPorts = netSec.option(form.MultiValue, 'port', _('LAN Ports')); nPorts.modalonly = true;
		['lan1', 'lan2', 'lan3', 'lan4'].forEach(function(p) { nPorts.value(p, p.toUpperCase()); });

		this.handleSave = function() {
			return m.save(function() {
				var snap = snapshotConfig();
				var issues = validateConfig(snap);
				if (issues.length)
					throw new Error(issues.map(function(i) { return '[' + i.kind + '.' + i.sectionId + '.' + i.field + '] ' + i.message; }).join('\n'));
				uci.unset('fttr', 'acs', 'listen');
				uci.unset('fttr', 'management', 'acs_url');
			});
		};

		var backendErr = ctx.check && ctx.check.error ? ctx.check.error : null;
		var cmdOutput = E('pre', { class: 'ft-pre', style: 'display:none' });
		var checkBanner = E('div', {});
		function showCheck(res) {
			backendErr = res && res.error ? res.error : null;
			if (backendErr) {
				checkBanner.replaceChildren(E('div', { class: 'ft-alert is-danger' }, [
					E('strong', {}, [_('Configuration check warning: ')]), String(backendErr)
				]));
			} else {
				checkBanner.replaceChildren();
			}
		}
		showCheck(ctx.check);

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

		var toolbarCard = fttr.card(_('Configuration Validation, Repair & Service Control'), fttr.badge(backendErr ? _('Needs attention') : _('Valid'), backendErr ? 'warn' : 'good'), [
			checkBanner,
			E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					click: function() { openRecoveryModal(s, backendErr); }
				}, [_('Review & Repair')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					click: function() { runAction(_('Checking configuration'), fttr.api.configCheck); }
				}, [_('Check Config')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-action',
					disabled: !L.hasViewPermission(),
					click: function() {
						runAction(_('Reloading FTTR daemon'), function() {
							return fttr.api.configReload().then(fttr.api.configCheck);
						});
					}
				}, [_('Reload Daemon')]),
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-negative',
					disabled: !L.hasViewPermission(),
					click: function() { runAction(_('Restarting FTTR service'), fttr.api.restartService); }
				}, [_('Restart Service')])
			]),
			cmdOutput
		]);

		var activeTab = fttr.initialTabFromHash(['uci', 'about'], 'uci');
		var tabsMount = E('div', {});
		var aboutPanel = buildAboutPanel(platform);

		return m.render().then(function(formEl) {
			var uciWrap = E('div', {}, [toolbarCard, E('div', { class: 'ft-form' }, [formEl])]);
			function switchTab(id) {
				activeTab = id;
				fttr.setTabHash(id);
				uciWrap.style.display = id === 'uci' ? '' : 'none';
				aboutPanel.style.display = id === 'about' ? '' : 'none';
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
			switchTab(activeTab);

			return fttr.setupLivePage(
				_('FTTR Configuration & System'),
				isTyfza1
					? _('Configure Tianyi TYFZA1 downstream bridge (br-lan), TR-069 VLAN, enrolled ONUs, Wi-Fi/VLAN templates, repair consistency issues, and view platform documentation.')
					: _('Configure FTTR controller bridge, CWMP ACS listener, management network, enrolled sub-gateways, templates, and view platform documentation.'),
				E('div', {}, [tabsMount, uciWrap, aboutPanel]),
				null,
				null,
				{ eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Configuration & System') : _('FTTR · Configuration & System') }
			);
		});
	}
});
