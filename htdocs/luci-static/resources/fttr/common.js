'use strict';
'require baseclass';
'require poll';
'require rpc';
'require ui';

var SVG_NS = 'http://www.w3.org/2000/svg';
var VIZ_COLORS = ['#5e72e4', '#2dce89', '#11cdef', '#fb6340', '#8965e0', '#f5365c', '#f59e0b', '#64748b'];

function decl(object, method, params, reject) {
	var spec = {
		object: object,
		method: method,
		expect: { '': {} },
		reject: reject !== false
	};
	if (params)
		spec.params = params;
	return rpc.declare(spec);
}

function cachedRpc(storageKey, rawFn) {
	var mem = null;
	var inflight = null;
	return function(force) {
		if (!force && mem)
			return Promise.resolve(mem);
		if (!force && !mem) {
			try {
				var raw = window.sessionStorage && window.sessionStorage.getItem(storageKey);
				if (raw) {
					var parsed = JSON.parse(raw);
					if (parsed && typeof parsed === 'object') {
						mem = parsed;
						return Promise.resolve(mem);
					}
				}
			} catch (e) {}
		}
		if (inflight)
			return inflight;
		inflight = rawFn().then(function(res) {
			if (res && typeof res === 'object') {
				mem = res;
				try {
					if (window.sessionStorage)
						window.sessionStorage.setItem(storageKey, JSON.stringify(res));
				} catch (e) {}
			}
			return res;
		}).finally(function() {
			inflight = null;
		});
		return inflight;
	};
}

var rawGetCapabilities = decl('fttr', 'get_capabilities', null, true);
var rawGetPlatformInfo = decl('fttr', 'get_platform_info', null, true);

var api = {
	getCapabilities: cachedRpc('fttr.cache.capabilities.v1', rawGetCapabilities),
	getPlatformInfo: cachedRpc('fttr.cache.platform.v2', rawGetPlatformInfo),
	getStatus: decl('fttr', 'get_status', null, true),
	opticalStatus: decl('fttr', 'optical_status', null, true),
	opticalSet: decl('fttr', 'optical_set', ['enabled', 'downstream_tx_enabled', 'fec_enabled'], true),
	getTopology: decl('fttr', 'get_topology', null, false),
	getTopologyNode: decl('fttr', 'get_topology_node', ['node_id', 'snapshot_id'], false),
	getTopologyClients: decl('fttr', 'get_topology_clients', ['node_id', 'snapshot_id', 'cursor', 'limit'], false),
	fpgaDiagnostic: decl('fttr', 'fpga_diagnostic', ['onu_id'], true),
	getSync: decl('fttr', 'get_sync', null, true),
	sync: decl('fttr', 'sync', ['action', 'target', 'management', 'item'], true),
	configCheck: decl('fttr', 'config_check', null, true),
	configCheckCandidate: decl('fttr', 'config_check_candidate', ['candidate'], true),
	configReload: decl('fttr', 'config_reload', null, true),
	restartService: decl('fttr', 'restart_service', null, true),
	npuStatus: decl('fttr', 'npu_status', null, true),
	npuSet: decl('fttr', 'npu_set', ['enabled', 'bridge', 'wan_upstream', 'wan_downstream', 'onu_bridge'], true),
	onuReboot: decl('fttr', 'onu_reboot', ['onu_id', 'serial', 'generation'], true),
	mibStart: decl('fttr', 'mib_start', ['onu_id', 'optical_sn', 'tables'], true),
	mibResult: decl('fttr', 'mib_result', ['job', 'chunk'], true),
	jobResult: decl('fttr', 'job_result', ['job', 'chunk'], true),
	jobRelease: decl('fttr', 'job_release', ['job'], false),
	hl202List: decl('fttr', 'hl202_list', null, true),
	hl202Report: decl('fttr', 'hl202_report', ['target'], true),
	hl202AccountsStart: decl('fttr', 'hl202_accounts_start', ['target'], true),
	hl202AccountUpdate: decl('fttr', 'hl202_account_update', ['target', 'kind', 'entry', 'password', 'active'], true),
	hl202ExecStart: decl('fttr', 'hl202_exec_start', ['target', 'script', 'timeout_seconds'], true),
	getCalibration: decl('fttr', 'get_calibration', null, true),
	selectCalibration: decl('fttr', 'select_calibration', ['source'], true),
	saveCalibration: decl('fttr', 'save_calibration', ['data'], true),
	applyCalibration: decl('fttr', 'apply_calibration', null, true),
	getNetworkDevices: decl('luci-rpc', 'getNetworkDevices', null, false),
	fttrDeviceStatus: decl('luci.fttr_device', 'status', null, true),
	sessionAccess: rpc.declare({
		object: 'session',
		method: 'access',
		params: ['scope', 'object', 'function'],
		expect: { access: false }
	}),
	getRtl9617cPonStatus: decl('luci.rtl9617c-pon', 'status', null, false),
	getRtl9617cPeStatus: decl('luci.rtl9617c-pe', 'status', null, false),
	serviceStatus: decl('luci.fttr-service', 'status', null, false),
	serviceStart: decl('luci.fttr-service', 'start', null, true),
	serviceStop: decl('luci.fttr-service', 'stop', null, true),
	serviceRestart: decl('luci.fttr-service', 'restart', null, true),
	serviceReload: decl('luci.fttr-service', 'reload', null, true),
	serviceEnable: decl('luci.fttr-service', 'enable', null, true),
	serviceDisable: decl('luci.fttr-service', 'disable', null, true)
};

function clearStaticCaches() {
	try {
		if (window.sessionStorage) {
			window.sessionStorage.removeItem('fttr.cache.capabilities.v1');
			window.sessionStorage.removeItem('fttr.cache.platform.v1');
			window.sessionStorage.removeItem('fttr.cache.platform.v2');
		}
	} catch (e) {}
}

function getServiceState() {
	return api.serviceStatus().then(function(entry) {
		if (!entry || typeof entry !== 'object' || !entry.known)
			return { known: false, enabled: true, running: true };
		return {
			known: true,
			enabled: Boolean(entry.enabled),
			running: Boolean(entry.running)
		};
	}).catch(function() {
		return { known: false, enabled: true, running: true };
	});
}

function setSubsystemEnabled(enable) {
	var seq = enable
		? api.serviceEnable().then(function() { return api.serviceStart(); })
		: api.serviceDisable().then(function() { return api.serviceStop(); });

	return seq.then(function() {
		var deadline = Date.now() + (enable ? 18000 : 15000);
		function waitLoop() {
			return getServiceState().then(function(st) {
				if (!enable) {
					if (!st.running || Date.now() >= deadline)
						return st;
					return sleep(600).then(waitLoop);
				}
				if (st.running) {
					return api.getStatus().then(function() {
						clearStaticCaches();
						return st;
					}).catch(function() {
						if (Date.now() >= deadline) {
							clearStaticCaches();
							return st;
						}
						return sleep(700).then(waitLoop);
					});
				}
				if (Date.now() >= deadline)
					return st;
				return sleep(600).then(waitLoop);
			});
		}
		return sleep(500).then(waitLoop);
	});
}

function confirmToggleSubsystem(nextEnabled, opts) {
	opts = opts || {};
	function execute() {
		ui.showModal(
			nextEnabled ? _('Starting FTTR Subsystem') : _('Stopping FTTR Subsystem'),
			[
				E('p', { class: 'spinning' }, [
					nextEnabled
						? _('Enabling autostart, initializing optical transceiver, and attaching downstream ports…')
						: _('Stopping fttrd, shutting down optical laser, and removing fttr0–fttr16 from br-lan…')
				])
			]
		);
		return setSubsystemEnabled(nextEnabled).then(function(st) {
			ui.hideModal();
			ui.addNotification(
				null,
				E('p', {}, [
					nextEnabled
						? _('FTTR subsystem is now enabled and running.')
						: _('FTTR subsystem is now disabled and fttr0–fttr16 have been removed from br-lan.')
				]),
				'info'
			);
			if (typeof opts.onDone === 'function')
				opts.onDone(st);
			else
				window.location.reload();
		}).catch(function(err) {
			ui.hideModal();
			ui.addNotification(
				null,
				E('p', {}, [_('Failed to switch FTTR subsystem: %s').format(err && err.message ? err.message : String(err))]),
				'error'
			);
			if (typeof opts.onError === 'function')
				opts.onError(err);
		});
	}

	if (nextEnabled)
		return execute();

	ui.showModal(_('Disable FTTR Subsystem'), [
		E('p', {}, [
			_('Turning off the FTTR master switch will stop the fttrd controller, power off the OLT optical laser, disconnect all optical sub-gateways, remove fttr0–fttr16 from br-lan, and disable automatic startup on boot.')
		]),
		E('div', { class: 'right', style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px' }, [
			E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Cancel')]),
			E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-negative',
				click: function() { execute(); }
			}, [_('Disable & Clean Up')])
		])
	]);
}

function createMasterSwitch(svcState, opts) {
	var st = svcState || { known: false, enabled: true, running: true };
	var isOn = Boolean(st.running);
	var isPartial = isOn && !st.enabled;
	var cls = 'ft-master-switch ' + (isPartial ? 'is-partial' : (isOn ? 'is-on' : 'is-off'));
	var label = isPartial
		? _('FTTR Running (No Autostart)')
		: (isOn ? _('FTTR Master: ON') : _('FTTR Master: OFF'));
	var title = isOn
		? _('Click to stop FTTR subsystem and remove fttr0–fttr16 from br-lan')
		: _('Click to enable and start FTTR subsystem');

	return E('button', {
		type: 'button',
		role: 'switch',
		'aria-checked': isOn ? 'true' : 'false',
		class: cls,
		title: title,
		disabled: !L.hasViewPermission() ? '' : null,
		click: function() {
			confirmToggleSubsystem(!isOn, opts);
		}
	}, [
		E('span', { class: 'ft-ms-track' }, [
			E('span', { class: 'ft-ms-thumb' })
		]),
		E('span', { class: 'ft-ms-label' }, [label])
	]);
}

function renderStoppedPanel(svcState, onEnabled) {
	var st = svcState || { known: true, enabled: false, running: false };
	return E('section', { class: 'ft-card ft-stopped-panel' }, [
		E('div', { class: 'ft-card-head' }, [
			E('h3', {}, [_('FTTR Subsystem is Disabled')]),
			E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [
				badge(_('Stopped'), 'danger'),
				badge(st.enabled ? _('Autostart Enabled') : _('Autostart Disabled'), st.enabled ? 'warn' : '')
			])
		]),
		E('div', { class: 'ft-card-body' }, [
			E('p', { class: 'ft-stopped-desc' }, [
				_('The FTTR Micro-OLT subsystem is currently turned off. Optical transmission and sub-gateway bridging are inactive.')
			]),
			E('ul', { class: 'ft-stopped-list' }, [
				E('li', {}, [_('Controller daemon (fttrd) is stopped')]),
				E('li', {}, [_('OLT optical transceiver laser is powered down')]),
				E('li', {}, [_('FTTR interfaces (fttr0–fttr16) have been detached and cleared from br-lan')])
			]),
			E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-positive',
					disabled: !L.hasViewPermission() ? '' : null,
					click: function() {
						confirmToggleSubsystem(true, {
							onDone: onEnabled || function() { window.location.reload(); }
						});
					}
				}, [_('Enable & Start FTTR Subsystem')]),
				E('a', {
					class: 'btn cbi-button',
					href: L.url('admin', 'network', 'fttr', 'config')
				}, [_('UCI Configuration')])
			])
		])
	]);
}

function checkMissingDeviceTree() {
	return api.fttrDeviceStatus().then(function(reply) {
		return Boolean(reply && typeof reply === 'object' && reply.state === 'missing_node');
	}).catch(function() {
		return false;
	});
}

function renderMissingNodePanel(title) {
	ensureCss();
	return E('div', { class: 'fttr-app' }, [
		E('div', { class: 'ft-header' }, [
			E('div', {}, [
				E('p', { class: 'ft-eyebrow' }, [_('FTTR Controller')]),
				E('h2', {}, [title || _('FTTR')])
			])
		]),
		card(_('FTTR Hardware Unavailable'), badge(_('Missing Device Tree Node'), 'warn'), [
			E('div', { class: 'ft-alert is-warn', role: 'status', style: 'margin:0' }, [
				_('The device tree does not contain the corresponding node.')
			])
		])
	]);
}

function ensureCss() {
	var id = 'fttr-visual-cockpit-css';
	if (document.getElementById(id))
		return;
	document.head.appendChild(E('link', {
		id: id,
		rel: 'stylesheet',
		href: L.resource('fttr/common.css') + '?v=20261213a'
	}));
}

function renderHash(hash) {
	if (!hash) return E('span', { class: 'ft-note' }, ['—']);
	var s = String(hash);
	var shortTxt = s.length > 20 ? (s.slice(0, 10) + '…' + s.slice(-8)) : s;
	var el = E('code', {
		class: 'ft-mono',
		style: 'cursor:pointer;padding:2px 6px;border-radius:4px;background:var(--ft-inset);border:1px solid var(--ft-border)',
		title: s + '\n(' + _('Click to copy full SHA-256') + ')',
		click: function(ev) {
			ev.stopPropagation();
			if (navigator.clipboard && navigator.clipboard.writeText) {
				navigator.clipboard.writeText(s);
				var prev = el.textContent;
				el.textContent = _('Copied!');
				window.setTimeout(function() { el.textContent = prev; }, 1200);
			}
		}
	}, [shortTxt]);
	return el;
}

function initialTabFromHash(allowed, fallback) {
	var h = String(window.location.hash || '').replace(/^#/, '');
	return allowed.indexOf(h) >= 0 ? h : fallback;
}

function setTabHash(id) {
	try {
		if (window.history && window.history.replaceState)
			window.history.replaceState(null, '', '#' + id);
	} catch (e) {}
}

function svgEl(tag, attrs, children) {
	var el = document.createElementNS(SVG_NS, tag);
	if (attrs) {
		Object.keys(attrs).forEach(function(k) {
			if (attrs[k] != null)
				el.setAttribute(k, String(attrs[k]));
		});
	}
	if (children) {
		children.forEach(function(ch) {
			if (ch == null)
				return;
			el.appendChild(typeof ch === 'string' ? document.createTextNode(ch) : ch);
		});
	}
	return el;
}

function createTooltip() {
	var tip = document.querySelector('.ft-viz-tip');
	if (!tip) {
		tip = E('div', { class: 'ft-viz-tip' });
		document.body.appendChild(tip);
	}
	function show(ev, title, lines) {
		var nodes = [E('strong', {}, [title])];
		(lines || []).forEach(function(line) {
			if (line != null && line !== '')
				nodes.push(E('div', { class: 'ft-tip-sub' }, [String(line)]));
		});
		tip.replaceChildren.apply(tip, nodes);
		tip.style.display = 'block';
		var tw = tip.offsetWidth || 220;
		var th = tip.offsetHeight || 64;
		var cx = ev && ev.clientX != null ? ev.clientX : window.innerWidth / 2;
		var cy = ev && ev.clientY != null ? ev.clientY : window.innerHeight / 2;
		var left = Math.min(window.innerWidth - tw - 12, Math.max(10, cx + 14));
		var top = cy + 16 + th > window.innerHeight ? Math.max(10, cy - th - 12) : cy + 16;
		tip.style.left = left + 'px';
		tip.style.top = top + 'px';
	}
	function hide() {
		tip.style.display = 'none';
	}
	return { el: tip, show: show, hide: hide };
}

function badge(label, tone, title) {
	var attrs = { class: 'ft-badge' + (tone ? ' ft-' + tone : '') };
	if (title)
		attrs.title = title;
	return E('span', attrs, [label]);
}

function card(title, badgeNode, body, extraClass) {
	return E('section', { class: 'ft-card' + (extraClass ? ' ' + extraClass : '') }, [
		E('div', { class: 'ft-card-head' }, [
			E('h3', {}, [title]),
			badgeNode || E('span')
		]),
		E('div', { class: 'ft-card-body' }, Array.isArray(body) ? body : [body])
	]);
}

function meterBar(used, total, tone, title) {
	var u = Number(used || 0);
	var t = Math.max(1e-9, Number(total || 1));
	var pct = Math.max(0, Math.min(100, (u / t) * 100));
	var cls = 'ft-meter';
	if (tone === 'auto')
		cls += pct >= 90 ? ' is-danger' : pct >= 70 ? ' is-warn' : '';
	else if (tone)
		cls += ' is-' + tone;
	return E('div', { class: cls, title: title || (Math.round(pct) + '%') }, [
		E('span', { style: 'width:' + pct.toFixed(1) + '%' })
	]);
}

function kvRows(pairs) {
	return E('div', { class: 'ft-kv' }, (pairs || []).filter(Boolean).map(function(pair) {
		return E('div', { class: 'ft-kv-row' }, [
			E('span', { class: 'ft-kv-k' }, [pair[0]]),
			E('span', { class: 'ft-kv-v' }, [pair[1] instanceof Node ? pair[1] : text(pair[1])])
		]);
	}));
}

function text(v) {
	if (v === null || v === undefined || v === '')
		return '—';
	return String(v);
}

function formatBytes(v) {
	if (v == null || !isFinite(Number(v)))
		return '—';
	var n = Number(v);
	var units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
	var i = 0;
	while (n >= 1024 && i < units.length - 1) {
		n /= 1024;
		i++;
	}
	return n.toFixed(i ? 2 : 0) + ' ' + units[i];
}

function formatBps(bps) {
	if (bps == null || !isFinite(Number(bps)) || Number(bps) < 0)
		return '—';
	var n = Number(bps);
	if (n === 0)
		return '0 bps';
	var units = ['bps', 'Kbps', 'Mbps', 'Gbps'];
	var i = 0;
	while (n >= 1000 && i < units.length - 1) {
		n /= 1000;
		i++;
	}
	return n.toFixed(i ? 2 : 0) + ' ' + units[i];
}

function parseOpticalPower(dbm) {
	if (dbm == null || dbm === '')
		return null;
	var v = Number(dbm);
	/* Reject non-finite values and ITU-T G.988 ANI-G 0x8000 (-65.536 dBm)
	 * unsupported sentinels (including 2-decimal rounded -65.54 dBm). */
	if (!isFinite(v) || v <= -60)
		return null;
	return v;
}

function formatPower(dbm) {
	var v = parseOpticalPower(dbm);
	if (v == null)
		return '—';
	return v.toFixed(2) + ' dBm';
}

function formatUptime(sec) {
	if (sec == null || !isFinite(Number(sec)) || Number(sec) < 0)
		return '—';
	var s = Math.floor(Number(sec));
	var d = Math.floor(s / 86400);
	var h = Math.floor((s % 86400) / 3600);
	var m = Math.floor((s % 3600) / 60);
	var r = s % 60;
	var parts = [];
	if (d) parts.push(d + 'd');
	if (h || d) parts.push(h + 'h');
	if (m || h || d) parts.push(m + 'm');
	parts.push(r + 's');
	return parts.join(' ');
}

function formatDate(unix) {
	if (unix == null || !isFinite(Number(unix)) || Number(unix) <= 0)
		return '—';
	return new Date(Number(unix) * 1000).toLocaleString();
}

function formatAge(sec) {
	if (sec == null || !isFinite(Number(sec)))
		return '—';
	var s = Math.max(0, Math.floor(Number(sec)));
	if (s < 60) return _('%ds ago').format(s);
	if (s < 3600) return _('%dm %ds ago').format(Math.floor(s / 60), s % 60);
	return _('%dh %dm ago').format(Math.floor(s / 3600), Math.floor((s % 3600) / 60));
}

function isSubGatewayRxHigh(dbm) {
	var v = parseOpticalPower(dbm);
	return v != null && v > -3;
}

function opticalZone(dbm) {
	var v = parseOpticalPower(dbm);
	if (v == null)
		return { tone: '', label: _('Unavailable') };
	if (v > -3) return { tone: 'danger', label: _('Overload (> -3 dBm)') };
	if (v > -8) return { tone: 'warn', label: _('Strong (-8 to -3 dBm)') };
	if (v >= -25) return { tone: 'good', label: _('Optimal (-25 to -8 dBm)') };
	if (v >= -27) return { tone: 'warn', label: _('Low margin (-27 to -25 dBm)') };
	return { tone: 'danger', label: _('Weak (< -27 dBm)') };
}

function npuEnginePathLabel(path) {
	return path === 'cpu_direct' ? _('CPU direct (PPE)') : _('NPU attached');
}

function hasOffloadData(offload) {
	if (!offload) return false;
	return Boolean(offload.enabled || offload.engine_attached || offload.engine_path || offload.routed_enabled || offload.bridge_enabled || offload.forwarding_verified);
}

function formatOffload(offload) {
	if (!offload) return '—';
	var parts = [];
	if (offload.engine_attached) {
		parts.push(offload.engine_path === 'cpu_direct' ? _('NPU initialized') : _('Engine attached'));
	}
	if (offload.engine_path) {
		parts.push(npuEnginePathLabel(offload.engine_path));
	}
	if (offload.routed_enabled) parts.push(_('Routed'));
	if (offload.bridge_enabled) parts.push(_('Bridge'));
	if (offload.forwarding_verified) parts.push(_('HW forwarding verified'));
	if (!parts.length) return offload.enabled ? _('Enabled') : _('Disabled');
	return parts.join(' · ');
}

var OMCI_AUTH_MODE_LABELS = {
	disabled: _('Disabled'),
	sn: _('Optical SN allowlist'),
	loid: _('LOID only'),
	loid_password: _('LOID and password'),
	ploam_password: _('GPON PLOAM password'),
	sn_ploam_password: _('Optical SN and GPON PLOAM password')
};

function omciAuthModeLabel(mode) {
	return OMCI_AUTH_MODE_LABELS[mode] || text(mode);
}

function tyfza1ChipLabel(chipId) {
	if (chipId == null) return '—';
	var hex = '0x' + Number(chipId).toString(16).padStart(2, '0');
	if (chipId === 0x0a) return 'GN25L99 (' + hex + ')';
	if (chipId === 0x01) return 'UX3326S (' + hex + ')';
	if (chipId === 0x14) return 'TSO40201 (' + hex + ')';
	return hex;
}

function oltHardwareMeta(platform, status) {
	var type = (status && status.olt_hardware_type) || (platform && platform.olt_hardware_type) || '';
	var label = (status && status.olt_hardware_label) || (platform && platform.olt_hardware_label) || '';
	var boardName = (platform && platform.board_name) || '';
	var fpgaStatus = String((status && status.fpga_status) || '');
	var isTyfza1 = Boolean(platform && platform.platform_id === 'tianyi-tyfza1');
	var isAsic = Boolean(
		(platform && platform.is_asic === true) ||
		type === 'umm1001m_asic' ||
		boardName.indexOf('-asic') >= 0 ||
		fpgaStatus.indexOf('asic') >= 0
	);
	if (isAsic) {
		return {
			isAsic: true,
			type: type || 'umm1001m_asic',
			coreShort: 'ASIC',
			label: label || 'UMM1001M 2.5G ASIC',
			oltDesc: _('UMM1001M 2.5G ASIC OLT (fttr1–fttr16)'),
			diagTab: _('ASIC Diagnostics')
		};
	}
	if (type === 'pango_gen1_fpga') {
		return {
			isAsic: false,
			type: type,
			coreShort: 'FPGA',
			label: label || 'Pango P2GL 2.5G FPGA',
			oltDesc: _('Pango P2GL 2.5G FPGA OLT (fttr1–fttr16)'),
			diagTab: _('FPGA Diagnostics')
		};
	}
	if (type === 'cane_gen2_fpga') {
		return {
			isAsic: false,
			type: type,
			coreShort: 'FPGA',
			label: label || 'Cane 2.5G FPGA',
			oltDesc: _('Cane 2.5G FPGA OLT (fttr1–fttr16)'),
			diagTab: _('FPGA Diagnostics')
		};
	}
	return {
		isAsic: false,
		type: type || '',
		coreShort: 'FPGA',
		label: label || (isTyfza1 ? 'TYFZA1 2.5G FPGA' : 'FPGA'),
		oltDesc: isTyfza1 ? _('TYFZA1 2.5G FPGA OLT (fttr1–fttr16)') : _('Logical FTTR ONU ports'),
		diagTab: _('FPGA Diagnostics')
	};
}

function isTxPowerAbnormal(tr) {
	if (!tr || tr.tx_enabled !== true)
		return false;
	var tx = tr.tx_power_dbm != null && isFinite(Number(tr.tx_power_dbm)) ? Number(tr.tx_power_dbm) : null;
	var bias = tr.laser_bias_current_ma != null && isFinite(Number(tr.laser_bias_current_ma)) ? Number(tr.laser_bias_current_ma) : null;
	return (tx != null && tx <= -15) || (bias != null && bias < 1);
}

function stateMeta(value) {
	var map = {
		o5_operation: { label: _('O5 Operational'), tone: 'good' },
		o4_ranging: { label: _('O4 Ranging'), tone: 'info' },
		o3_serial_number: { label: _('O3 Serial'), tone: 'info' },
		o2_standby: { label: _('O2 Standby'), tone: 'warn' },
		o1_initial: { label: _('O1 Initial'), tone: '' },
		ready: { label: _('Ready'), tone: 'good' },
		verified: { label: _('Verified'), tone: 'good' },
		online: { label: _('Online'), tone: 'good' },
		completed: { label: _('Completed'), tone: 'good' },
		applied: { label: _('Applied'), tone: 'good' },
		enabled: { label: _('Enabled'), tone: 'good' },
		active: { label: _('Active'), tone: 'good' },
		waiting_inform: { label: _('Waiting Inform'), tone: 'warn' },
		waiting_transport: { label: _('Waiting transport'), tone: 'warn' },
		waiting_identity: { label: _('Waiting identity'), tone: 'warn' },
		offline_or_stale: { label: _('Offline or stale'), tone: 'warn' },
		manual_required: { label: _('Manual setup required'), tone: 'warn' },
		not_configured: { label: _('Not configured'), tone: 'warn' },
		not_required: { label: _('Not required'), tone: '' },
		waiting_acs: { label: _('Waiting ACS listener'), tone: 'warn' },
		reading: { label: _('Reading settings'), tone: 'info' },
		configuring: { label: _('Configuring settings'), tone: 'info' },
		verifying: { label: _('Verifying settings'), tone: 'info' },
		retry_wait: { label: _('Waiting to retry'), tone: 'warn' },
		pending: { label: _('Pending'), tone: 'warn' },
		awaiting_apply: { label: _('Awaiting Apply'), tone: 'warn' },
		syncing: { label: _('Syncing'), tone: 'info' },
		discovering: { label: _('Discovering'), tone: 'info' },
		recovering: { label: _('Recovering'), tone: 'info' },
		waiting_management: { label: _('Waiting Management'), tone: 'warn' },
		waiting_task: { label: _('Waiting Task'), tone: 'info' },
		reconcile_required: { label: _('Reconcile Required'), tone: 'warn' },
		not_started: { label: _('Not Started'), tone: '' },
		disabled: { label: _('Disabled'), tone: '' },
		skipped: { label: _('Skipped'), tone: '' },
		interrupted: { label: _('Interrupted'), tone: 'danger' },
		failed: { label: _('Failed'), tone: 'danger' },
		stale: { label: _('Stale'), tone: 'warn' },
		error: { label: _('Error'), tone: 'danger' },
		deleted: { label: _('Deleted'), tone: '' },
		waiting: { label: _('Waiting'), tone: 'warn' },
		waiting_optical: { label: _('Waiting optical'), tone: 'warn' },
		waiting_evidence: { label: _('Waiting evidence'), tone: 'warn' },
		waiting_broker: { label: _('Waiting broker'), tone: 'warn' },
		local_nat: { label: _('Local NAT (direct)'), tone: '' },
		direct: { label: _('Direct'), tone: 'info' },
		direct_verified: { label: _('Direct (verified)'), tone: 'good' },
		trial: { label: _('Trial redirect (15s)'), tone: 'info' },
		trial_cooldown: { label: _('Trial cooldown'), tone: 'warn' },
		redirected: { label: _('Redirect installed'), tone: 'info' },
		cleanup_failed: { label: _('Cleanup failed'), tone: 'danger' },
		not_applicable: { label: _('Not applicable'), tone: '' },
		unavailable: { label: _('Unavailable'), tone: '' },
		association_verified: { label: _('Association verified'), tone: 'good' },
		not_verified: { label: _('Not verified'), tone: 'warn' },
		passed: { label: _('Passed'), tone: 'good' },
		rejected: { label: _('Rejected'), tone: 'danger' },
		checking: { label: _('Checking'), tone: 'info' },
		denied: { label: _('Denied'), tone: 'danger' },
		blocked: { label: _('Blocked'), tone: 'danger' },
		wan_reconciling: { label: _('Reconciling WAN'), tone: 'info' },
		wan_verifying: { label: _('Verifying WAN'), tone: 'info' },
		wifi_reconciling: { label: _('Reconciling Wi-Fi'), tone: 'info' },
		disabling: { label: _('Disabling'), tone: 'info' },
		disabling_read: { label: _('Reading before disable'), tone: 'info' },
		writing: { label: _('Writing settings'), tone: 'info' },
		settling: { label: _('Settling'), tone: 'info' },
		comparing: { label: _('Comparing'), tone: 'info' },
		planning: { label: _('Planning'), tone: 'info' },
		applying: { label: _('Applying'), tone: 'info' },
		configuring_listener: { label: _('Configuring listener'), tone: 'info' },
		cleaning_previous: { label: _('Cleaning previous'), tone: 'info' },
		waiting_devices: { label: _('Waiting devices'), tone: 'warn' },
		partial: { label: _('Partial'), tone: 'warn' }
	};
	return map[value] || { label: text(value), tone: '' };
}

function stateBadge(value, title) {
	var m = stateMeta(value);
	return badge(m.label, m.tone, title || value);
}

function sleep(ms) {
	return new Promise(function(resolve) { window.setTimeout(resolve, ms); });
}

function waitForJob(startReply, opts) {
	opts = opts || {};
	var pollFn = opts.pollFn || api.jobResult;
	var onProgress = opts.onProgress;
	var isActive = opts.isActive || function() { return true; };
	var timeoutMs = opts.timeoutMs || 120000;
	var jobId = startReply && startReply.job;
	if (!jobId) {
		if (startReply && startReply.error)
			return Promise.reject(new Error(startReply.error.message || String(startReply.error)));
		return Promise.resolve(startReply);
	}
	var deadline = Date.now() + timeoutMs;
	var released = false;
	function release() {
		if (released) return Promise.resolve();
		released = true;
		return api.jobRelease(jobId).catch(function() {});
	}
	function assemble(first) {
		var chunks = Number(first.chunks || 0);
		var totalBytes = Number(first.bytes || 0);
		if (!chunks || chunks > 1024 || !totalBytes || totalBytes > 32 * 1024 * 1024 || first.chunk !== 0 || !first.data)
			return Promise.reject(new Error(_('Invalid job payload metadata')));
		var buf = new Uint8Array(totalBytes);
		var offset = 0;
		var chain = Promise.resolve();
		for (var i = 0; i < chunks; i++) {
			(function(idx) {
				chain = chain.then(function() {
					if (!isActive()) throw new Error('CANCELLED');
					var p = idx === 0 ? Promise.resolve(first) : pollFn(jobId, idx);
					return p.then(function(part) {
						if (!part || part.status !== 'ready' || part.chunk !== idx || !part.data)
							throw new Error(_('Invalid job chunk %d').format(idx));
						var bin = atob(part.data);
						if (offset + bin.length > buf.length)
							throw new Error(_('Job payload size overflow'));
						for (var k = 0; k < bin.length; k++)
							buf[offset++] = bin.charCodeAt(k);
						if (onProgress)
							onProgress({ phase: 'downloading', received: idx + 1, expected: chunks });
					});
				});
			})(i);
		}
		return chain.then(function() {
			if (offset !== buf.length)
				throw new Error(_('Incomplete job payload'));
			return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buf));
		});
	}
	function loop() {
		if (!isActive())
			return release().then(function() { return null; });
		if (document.hidden) {
			var t0 = Date.now();
			return sleep(800).then(function() {
				deadline += Date.now() - t0;
				return loop();
			});
		}
		if (Date.now() > deadline)
			return release().then(function() { throw new Error(_('Async job timed out')); });
		return pollFn(jobId, 0).then(function(res) {
			if (!res) throw new Error(_('Empty job response'));
			if (res.status === 'ready') {
				return assemble(res).then(function(data) {
					return release().then(function() { return data; });
				});
			}
			if (res.status === 'failed' || res.status === 'error') {
				return release().then(function() {
					throw new Error((res.error && res.error.message) || res.error || _('Job failed'));
				});
			}
			if (res.progress && onProgress)
				onProgress(res.progress);
			return sleep(450).then(loop);
		});
	}
	return loop().catch(function(err) {
		return release().then(function() {
			if (err && err.message === 'CANCELLED') return null;
			throw err;
		});
	});
}

function setupLivePage(title, subtitle, liveMount, onData, formNode, opts) {
	ensureCss();
	opts = opts || {};
	var interval = opts.interval || 3;
	var fetcher = opts.fetcher;
	var updatedEl = E('span', { class: 'ft-updated' }, [_('Loading…')]);
	var paused = false;
	var prevState = null;
	var inFlight = false;
	var root = null;

	function refresh(force) {
		if (!fetcher) return Promise.resolve();
		if (inFlight || (!force && paused)) return Promise.resolve();
		if (root && !root.isConnected) return Promise.resolve();
		if (!force && document.hidden) return Promise.resolve();
		inFlight = true;
		return fetcher().then(function(next) {
			var t = new Date();
			updatedEl.textContent = _('Updated at %s').format(t.toTimeString().slice(0, 8));
			onData(next, prevState);
			prevState = next;
		}).catch(function(err) {
			updatedEl.textContent = _('Read failed: %s').format(err && err.message ? err.message : String(err));
		}).finally(function() {
			inFlight = false;
		});
	}

	var toggleBtn = fetcher ? E('button', {
		type: 'button',
		class: 'btn cbi-button',
		click: function() {
			paused = !paused;
			toggleBtn.textContent = paused ? _('Resume refresh') : _('Pause refresh');
			if (!paused) refresh(true);
		}
	}, [_('Pause refresh')]) : null;

	var extraBtns = (opts.extraControls || []).map(function(fn) { return fn(function() { return refresh(true); }); });

	if (fetcher) {
		poll.add(function() { return refresh(false); }, interval);
	}

	root = E('div', { class: 'fttr-app' + (opts.rootClass ? ' ' + opts.rootClass : '') }, [
		E('div', { class: 'ft-header' }, [
			E('div', {}, [
				E('p', { class: 'ft-eyebrow' }, [opts.eyebrow || _('FTTR · Visual Optical Cockpit')]),
				E('h2', {}, [title]),
				subtitle ? E('p', { class: 'ft-note' }, [subtitle]) : null
			]),
			E('div', { class: 'ft-controls' }, [
				fetcher ? updatedEl : null,
				toggleBtn
			].concat(extraBtns))
		]),
		liveMount,
		formNode ? E('div', { class: 'ft-form' }, [formNode]) : null
	]);

	if (fetcher) {
		if (opts.initialData !== undefined) {
			var t0 = new Date();
			updatedEl.textContent = _('Updated at %s').format(t0.toTimeString().slice(0, 8));
			onData(opts.initialData, null);
			prevState = opts.initialData;
		} else {
			refresh(true);
		}
	}

	return root;
}

function setChildren(el, nodes) {
	if (!el) return;
	var list = [];
	(nodes || []).forEach(function(n) {
		if (n != null && n !== false) list.push(n);
	});
	el.replaceChildren.apply(el, list);
}

return baseclass.extend({
	VIZ_COLORS: VIZ_COLORS,
	api: api,
	ensureCss: ensureCss,
	setChildren: setChildren,
	renderHash: renderHash,
	initialTabFromHash: initialTabFromHash,
	setTabHash: setTabHash,
	svgEl: svgEl,
	createTooltip: createTooltip,
	badge: badge,
	stateBadge: stateBadge,
	stateMeta: stateMeta,
	card: card,
	meterBar: meterBar,
	kvRows: kvRows,
	text: text,
	formatBytes: formatBytes,
	formatBps: formatBps,
	parseOpticalPower: parseOpticalPower,
	formatPower: formatPower,
	formatUptime: formatUptime,
	formatDate: formatDate,
	formatAge: formatAge,
	isSubGatewayRxHigh: isSubGatewayRxHigh,
	opticalZone: opticalZone,
	npuEnginePathLabel: npuEnginePathLabel,
	hasOffloadData: hasOffloadData,
	formatOffload: formatOffload,
	OMCI_AUTH_MODE_LABELS: OMCI_AUTH_MODE_LABELS,
	omciAuthModeLabel: omciAuthModeLabel,
	tyfza1ChipLabel: tyfza1ChipLabel,
	oltHardwareMeta: oltHardwareMeta,
	isTxPowerAbnormal: isTxPowerAbnormal,
	checkMissingDeviceTree: checkMissingDeviceTree,
	renderMissingNodePanel: renderMissingNodePanel,
	getServiceState: getServiceState,
	setSubsystemEnabled: setSubsystemEnabled,
	confirmToggleSubsystem: confirmToggleSubsystem,
	createMasterSwitch: createMasterSwitch,
	renderStoppedPanel: renderStoppedPanel,
	waitForJob: waitForJob,
	setupLivePage: setupLivePage
});
