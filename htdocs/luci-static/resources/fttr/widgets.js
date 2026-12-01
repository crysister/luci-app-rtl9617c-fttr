'use strict';
'require baseclass';
'require ui';
'require fttr.common as fttr';
'require fttr.mib as mib';

function createOpticalControl(platform) {
	var platformId = platform && platform.platform_id ? platform.platform_id : '';
	var isTyfza1 = platformId === 'tianyi-tyfza1';
	var isFsl = platformId === 'fiberhome-an4475-g2';
	var supportsFec = platform && platform.operations ? Boolean(platform.operations.downstream_fec) : !isTyfza1;

	var defs = [
		{
			key: 'enabled',
			label: (isTyfza1 || isFsl) ? _('Optical controller master switch') : _('FPGA master switch'),
			desc: isTyfza1
				? _('Controls the TYFZA1 optical controller and ONU discovery. Turning it off disables GPON downstream transmission and disconnects all ONUs.')
				: _('Controls the optical hardware owner and ONU discovery. Turning it off disconnects all ONUs.')
		},
		{
			key: 'downstream_tx_enabled',
			label: isFsl ? _('GPON downstream transmission') : _('GPON downstream optical emission (1490 nm)'),
			desc: isTyfza1
				? _('Controls the 1490 nm downstream optical transmitter gate. Turning it off disables downstream optical emission and disconnects ONUs.')
				: _('Controls GPON downstream optical emission.')
		}
	];
	if (supportsFec) {
		defs.push({
			key: 'fec_enabled',
			label: _('GPON downstream FEC encoding'),
			desc: _('Controls GPON downstream FEC encoding and ONU-side OMCI FEC performance monitoring.')
		});
	}

	var saved = null;
	var reply = null;
	var busy = false;
	var dirty = false;
	var stale = true;
	var inputs = {};
	var stateNodes = {};
	var msgEl = E('span', { class: 'ft-note' });
	var saveBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply', disabled: true }, [_('Save & Apply')]);

	function valText(b) {
		return b == null ? _('Unknown') : (b ? _('Enabled') : _('Disabled'));
	}

	function isApplied() {
		if (!saved || !reply || reply.status !== 'success' || !reply.hardware_ready)
			return false;
		var wantMaster = saved.enabled ? 'enabled' : 'disabled';
		var wantTx = isTyfza1 ? Boolean(saved.enabled && saved.downstream_tx_enabled) : Boolean(saved.enabled);
		var wantMacTx = Boolean(saved.enabled && saved.downstream_tx_enabled);
		var wantFec = Boolean(saved.enabled && saved.fec_enabled);
		return reply.actor_state === wantMaster &&
			reply.tx_enabled === wantTx &&
			reply.pon_mac && reply.pon_mac.tx_enabled === wantMacTx &&
			(!supportsFec || reply.pon_mac.fec_enabled === wantFec) &&
			!reply.error && !reply.pon_mac.error && !reply.cleanup_pending;
	}

	function syncDom() {
		var canWrite = L.hasViewPermission();
		defs.forEach(function(d) {
			var inp = inputs[d.key];
			inp.disabled = busy || stale || !saved || !canWrite;
			if (!dirty && saved)
				inp.checked = Boolean(saved[d.key]);
			var actual = d.key === 'enabled'
				? (isTyfza1 ? (reply && reply.actor_state === 'enabled') : (reply && reply.tx_enabled))
				: d.key === 'downstream_tx_enabled'
					? (reply && reply.pon_mac && reply.pon_mac.tx_enabled)
					: (reply && reply.pon_mac && reply.pon_mac.fec_enabled);
			stateNodes[d.key].textContent = _('Saved: %s · Hardware: %s').format(
				valText(saved ? saved[d.key] : null),
				valText(actual)
			);
		});
		saveBtn.disabled = busy || stale || !saved || !canWrite || (!dirty && isApplied());
	}

	function accept(next) {
		stale = false;
		reply = next;
		saved = (next && next.settings) || null;
		var errMsg = (next && next.error && (next.error.message || next.error)) || (next && next.pon_mac && next.pon_mac.error);
		msgEl.textContent = errMsg ? String(errMsg) : (isApplied() ? _('Hardware matches saved settings') : _('Saved; applying hardware configuration…'));
		syncDom();
	}

	function applySettings(settings) {
		if (busy || stale || !saved || !L.hasViewPermission()) return;
		busy = true;
		msgEl.textContent = _('Applying optical control settings…');
		syncDom();
		fttr.api.opticalSet(settings.enabled, settings.downstream_tx_enabled, settings.fec_enabled).then(function(next) {
			if (next && next.status === 'success')
				dirty = false;
			accept(next);
		}).catch(function(err) {
			stale = true;
			msgEl.textContent = err && err.message ? err.message : String(err);
		}).finally(function() {
			busy = false;
			syncDom();
		});
	}

	saveBtn.addEventListener('click', function() {
		if (busy || stale || !saved) return;
		var nextSet = {
			enabled: inputs.enabled.checked,
			downstream_tx_enabled: inputs.downstream_tx_enabled.checked,
			fec_enabled: inputs.fec_enabled ? inputs.fec_enabled.checked : Boolean(saved.fec_enabled)
		};
		if ((!nextSet.enabled && saved.enabled) || (!nextSet.downstream_tx_enabled && saved.downstream_tx_enabled)) {
			ui.showModal(_('Optical Transceiver Control'), [
				E('p', {}, [_('Disabling the optical controller or 1490 nm downstream laser disconnects all ONUs on this PON. Continue?')]),
				E('div', { class: 'right' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Cancel')]),
					' ',
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-negative',
						click: function() {
							ui.hideModal();
							applySettings(nextSet);
						}
					}, [_('Confirm')])
				])
			]);
			return;
		}
		applySettings(nextSet);
	});

	var tiles = defs.map(function(d) {
		var inp = E('input', {
			type: 'checkbox',
			id: 'ft-opt-' + d.key,
			disabled: true,
			change: function() {
				dirty = true;
				syncDom();
			}
		});
		var st = E('div', { class: 'ft-opt-state' }, [_('Loading…')]);
		inputs[d.key] = inp;
		stateNodes[d.key] = st;
		return E('div', { class: 'ft-opt-tile' }, [
			E('div', { class: 'ft-opt-head' }, [
				E('label', { for: 'ft-opt-' + d.key }, [d.label]),
				inp
			]),
			E('div', { class: 'ft-note' }, [d.desc]),
			st
		]);
	});

	var statusBadgeEl = fttr.badge(_('Loading…'), '');
	var cardEl = fttr.card(_('Optical Transceiver Control'), statusBadgeEl, [
		E('div', { class: 'ft-opt-grid' }, tiles),
		E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [saveBtn, msgEl])
	]);

	return {
		element: cardEl,
		update: function(next) {
			if (!busy && next) {
				accept(next);
				var on = Boolean(next.tx_enabled && next.hardware_ready);
				statusBadgeEl.className = 'ft-badge ' + (on ? 'ft-good' : 'ft-warn');
				statusBadgeEl.textContent = on ? _('Laser Active (1490 nm)') : _('Transmitter Off');
			}
		}
	};
}

function renderOnuTable(onus, opts) {
	opts = opts || {};
	var filterSn = opts.filterSn || null;
	var onFilter = opts.onFilter || null;
	var list = onus || [];
	if (!list.length) {
		return E('p', { class: 'ft-note' }, [_('No optical sub-gateways registered yet. Connect an FTTR sub-gateway to the downstream optical splitter.')]);
	}
	return E('div', { class: 'ft-table-wrap' }, [
		E('table', { class: 'ft-table' }, [
			E('thead', {}, [E('tr', {}, [
				E('th', {}, [_('Sub-Gateway / SN')]),
				E('th', {}, [_('Slot / Port')]),
				E('th', {}, [_('State')]),
				E('th', {}, [_('RX / TX Power')]),
				E('th', {}, [_('EqD')]),
				E('th', {}, [_('Traffic (RX / TX)')]),
				E('th', {}, [_('Live Rate')]),
				E('th', {}, [_('CWMP / Offload')]),
				E('th', {}, [_('Actions')])
			])]),
			E('tbody', {}, list.map(function(o) {
				var dp = o.data_path || {};
				var model = (o.identity && o.identity.equipment_id) || o.model || _('ONU');
				var zone = fttr.opticalZone(o.optical_rx_power_dbm);
				var isSel = filterSn && filterSn === o.serial_number;
				var rxBps = dp.current_rx_kbps != null ? Number(dp.current_rx_kbps) * 1000 : null;
				var txBps = dp.current_tx_kbps != null ? Number(dp.current_tx_kbps) * 1000 : null;
				var tr = E('tr', {
					class: 'ft-row-click' + (isSel ? ' ft-row-hi' : ''),
					click: function() {
						if (onFilter) onFilter(o.serial_number);
					}
				}, [
					E('td', {}, [
						E('strong', {}, [model]),
						E('div', { class: 'ft-note ft-mono', style: 'margin:0' }, [fttr.text(o.serial_number)])
					]),
					E('td', {}, [
						E('code', { class: 'ft-mono' }, [dp.interface || ('ONU ' + o.onu_id)]),
						E('div', { class: 'ft-note', style: 'margin:0' }, ['ONU-ID ' + o.onu_id + (dp.vlan_id != null ? (' · VLAN ' + dp.vlan_id) : '')])
					]),
					E('td', {}, [
						fttr.stateBadge(o.state),
						o.business_status ? E('div', { style: 'margin-top:4px' }, [fttr.stateBadge(o.business_status.phase)]) : null
					]),
					E('td', {}, [
						E('div', {}, [
							E('span', { class: 'ft-mono' }, [fttr.formatPower(o.optical_rx_power_dbm)]),
							' ',
							fttr.badge(zone.label, zone.tone)
						]),
						E('div', { class: 'ft-note ft-mono', style: 'margin:2px 0 0' }, ['TX: ' + fttr.formatPower(o.optical_tx_power_dbm)])
					]),
					E('td', { class: 'ft-mono' }, [o.equalization_delay_bits != null ? (o.equalization_delay_bits + ' bits') : '—']),
					E('td', { class: 'ft-mono' }, [
						'↑ ' + fttr.formatBytes(dp.rx_bytes),
						E('div', { class: 'ft-note ft-mono', style: 'margin:0' }, ['↓ ' + fttr.formatBytes(dp.tx_bytes)])
					]),
					E('td', { class: 'ft-mono' }, [
						'↑ ' + fttr.formatBps(rxBps),
						E('div', { class: 'ft-note ft-mono', style: 'margin:0' }, ['↓ ' + fttr.formatBps(txBps)])
					]),
					E('td', {}, [
						o.management ? fttr.stateBadge(o.management.state) : fttr.badge(_('Disabled'), ''),
						fttr.hasOffloadData(dp.offload) ? E('div', { class: 'ft-note', style: 'margin:3px 0 0' }, [fttr.formatOffload(dp.offload)]) : null
					]),
					E('td', {}, [
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-action ft-btn-sm',
							click: function(ev) {
								ev.stopPropagation();
								mib.showOnuDetails(o, 'basic');
							}
						}, [_('Details / MIB')])
					])
				]);
				return tr;
			}))
		])
	]);
}

function renderPortMatrix(switchPorts, downstream, onus, tip) {
	var byIf = {};
	(onus || []).forEach(function(o) {
		if (o.data_path && o.data_path.interface)
			byIf[o.data_path.interface] = o;
	});
	var dsByIf = {};
	((downstream && downstream.ports) || []).forEach(function(p) {
		dsByIf[p.interface] = p;
	});
	var list = switchPorts || [];
	if (!list.length)
		return E('p', { class: 'ft-note' }, [_('No logical FTTR switch ports exposed.')]);

	return E('div', { class: 'ft-port-grid' }, list.map(function(sp) {
		var up = Boolean(sp.carrier || sp.status === 'UP');
		var onu = byIf[sp.interface] || null;
		var ds = dsByIf[sp.interface] || null;
		var model = onu ? ((onu.identity && onu.identity.equipment_id) || onu.model || onu.serial_number) : (sp.onu_sn || _('Offline'));
		var tile = E('div', {
			class: 'ft-port-tile' + (up ? ' is-up' : ''),
			click: function() {
				if (onu) mib.showOnuDetails(onu, 'basic');
			}
		}, [
			E('div', { class: 'ft-port-head' }, [
				E('strong', { class: 'ft-mono' }, [sp.interface]),
				E('span', { class: 'ft-port-dot' })
			]),
			E('div', { style: 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, [model]),
			E('div', { class: 'ft-note ft-mono', style: 'margin:0' }, [
				onu ? fttr.formatPower(onu.optical_rx_power_dbm) : (ds && ds.master ? ds.master : _('Idle'))
			])
		]);
		if (tip) {
			tile.addEventListener('mousemove', function(ev) {
				var lines = [
					_('Link: %s').format(sp.link_state || sp.status || '—'),
					_('Bridge: %s').format(ds && ds.master ? ds.master : _('Unbridged'))
				];
				if (onu) {
					lines.push(_('SN: %s · ONU %d').format(onu.serial_number, onu.onu_id));
					lines.push(_('RX: %s · TX: %s').format(fttr.formatPower(onu.optical_rx_power_dbm), fttr.formatPower(onu.optical_tx_power_dbm)));
					lines.push(_('Click to inspect ONU / OMCI MIB'));
				}
				tip.show(ev, sp.interface + (onu ? (' · ' + model) : ''), lines);
			});
			tile.addEventListener('mouseleave', tip.hide);
		}
		return tile;
	}));
}

function renderRtl9617cOffload(ponStatus, peStatus, tip) {
	var fe = (ponStatus && ponStatus.fe) || null;
	var res = (ponStatus && ponStatus.fe_resources) || null;
	var paths = (ponStatus && ponStatus.fe_paths) || null;
	var cores = (peStatus && peStatus.cores) || [];
	var features = (peStatus && peStatus.features) || [];

	if (!fe && !peStatus) {
		return fttr.card(_('RTL9617C Hardware Offload & Coprocessors'), fttr.badge(_('Unavailable'), 'warn'), [
			E('p', { class: 'ft-note' }, [_('RTL9617C PON/PE RPC backends (luci.rtl9617c-pon / luci.rtl9617c-pe) are not installed or unavailable.')])
		]);
	}

	var l3feNodes = [];
	if (fe) {
		var feEnabled = String(fe.enabled) === '1' && String(fe.prepared) === '1';
		var flows = Number(fe.flows || 0);
		var hashMax = Number(fe.hash_entries || 65536);
		var resRows = [];
		if (res) {
			[
				[_('L3FE Hash Flows'), res.hash],
				[_('Source MAC'), res.source_mac],
				[_('L3 Interfaces'), res.interface],
				[_('MTU Profiles'), res.mtu],
				[_('HW Counter Slots'), res.counted]
			].forEach(function(item) {
				if (!item[1]) return;
				var u = Number(item[1].used || 0);
				var t = Number(item[1].total || 1);
				resRows.push(E('div', { class: 'ft-res-row' }, [
					E('span', { class: 'ft-note', style: 'margin:0' }, [item[0]]),
					fttr.meterBar(u, t, 'auto', u + ' / ' + t),
					E('span', { class: 'ft-mono', style: 'text-align:right' }, [u + ' / ' + t])
				]));
			});
		}

		var upFlows = paths && paths.upstream ? Number(paths.upstream.flows || 0) : 0;
		var dnFlows = paths && paths.downstream ? Number(paths.downstream.flows || 0) : 0;
		var brFlows = paths && paths.bridge ? Number(paths.bridge.flows || 0) : Number(fe.bridge_flows || 0);
		var totPath = Math.max(1, upFlows + dnFlows + brFlows);
		var stackBar = E('div', { class: 'ft-stack-bar' }, [
			upFlows > 0 ? E('div', { class: 'ft-stack-seg', style: 'width:' + (upFlows / totPath * 100).toFixed(1) + '%;background:#5e72e4', title: _('Upstream: %d').format(upFlows) }) : null,
			dnFlows > 0 ? E('div', { class: 'ft-stack-seg', style: 'width:' + (dnFlows / totPath * 100).toFixed(1) + '%;background:#2dce89', title: _('Downstream: %d').format(dnFlows) }) : null,
			brFlows > 0 ? E('div', { class: 'ft-stack-seg', style: 'width:' + (brFlows / totPath * 100).toFixed(1) + '%;background:#11cdef', title: _('Bridge: %d').format(brFlows) }) : null
		]);

		l3feNodes.push(fttr.card(_('RTL9617C L3FE / L2FE ASIC Flow Engine'), fttr.badge(feEnabled ? _('Prepared & Attached') : _('Inactive'), feEnabled ? 'good' : 'warn'), [
			E('div', { class: 'ft-kpi' }, [_('%d active flows').format(flows)]),
			E('p', { class: 'ft-note' }, [
				_('Bindings: %s · Installs: %s · Deletes: %s · Rejected: %s · Capacity: %s').format(
					fttr.text(fe.bindings), fttr.text(fe.installs), fttr.text(fe.deletes), fttr.text(fe.rejected), String(hashMax)
				)
			]),
			E('div', { class: 'ft-res-list' }, resRows),
			E('div', { style: 'margin-top:10px' }, [
				E('div', { class: 'ft-note' }, [_('Path distribution — Upstream: %d · Downstream: %d · Bridge: %d').format(upFlows, dnFlows, brFlows)]),
				stackBar
			]),
			E('div', { class: 'ft-actions-row' }, [
				E('a', { class: 'btn cbi-button ft-btn-sm', href: L.url('admin', 'network', 'rtl9617c_offload') }, [_('Open Hardware Offload') + ' →'])
			])
		]));
	}

	if (peStatus) {
		var modeLabel = peStatus.mode === 'wifi_wfo' ? _('Wi-Fi WFO (RTL8192XB/RTL8832CR)') : fttr.text(peStatus.mode);
		var coreRows = cores.map(function(c) {
			var utilPct = ((Number(c.util_permille || 0)) / 10).toFixed(1);
			var role = (c.wfo && c.wfo.role) ? c.wfo.role : (c.owner || c.mode || '—');
			var mhz = c.pe_clk_hz ? Math.round(Number(c.pe_clk_hz) / 1e6) + ' MHz' : '—';
			var events = c.wfo ? (c.wfo.events || 0) : (c.dp_enq || 0);
			var faults = c.wfo ? (c.wfo.faults || 0) : 0;
			return E('tr', {}, [
				E('td', { class: 'ft-mono' }, [E('strong', {}, ['PE' + c.core])]),
				E('td', {}, [fttr.badge(c.state === 'running' ? _('Running') : fttr.text(c.state), c.state === 'running' ? 'good' : 'warn')]),
				E('td', { class: 'ft-mono' }, [role]),
				E('td', { class: 'ft-mono' }, [mhz]),
				E('td', { style: 'min-width:110px' }, [
					E('div', { style: 'display:flex;align-items:center;gap:6px' }, [
						E('div', { style: 'flex:1' }, [fttr.meterBar(Number(c.util_permille || 0), 1000, 'auto')]),
						E('span', { class: 'ft-mono' }, [utilPct + '%'])
					])
				]),
				E('td', { class: 'ft-mono' }, [String(events)]),
				E('td', { class: 'ft-mono' }, [faults > 0 ? fttr.badge(String(faults), 'danger') : '0'])
			]);
		});

		var featPills = features.map(function(f) {
			return E('span', {
				class: 'ft-pill' + (f.active ? ' is-good' : (f.hw_capable ? ' is-info' : '')),
				title: f.desc || ''
			}, [
				E('strong', {}, [f.id]),
				E('span', { class: 'ft-note', style: 'margin:0' }, [f.active ? _('Active') : (f.hw_bound ? _('Bound') : _('Standby'))])
			]);
		});

		l3feNodes.push(fttr.card(_('Taroko MIPS PE0/PE1 Coprocessors'), fttr.badge(modeLabel, 'info'), [
			E('div', { class: 'ft-table-wrap' }, [
				E('table', { class: 'ft-table' }, [
					E('thead', {}, [E('tr', {}, [
						E('th', {}, [_('Core')]),
						E('th', {}, [_('State')]),
						E('th', {}, [_('Role / Owner')]),
						E('th', {}, [_('Clock')]),
						E('th', {}, [_('Utilization')]),
						E('th', {}, [_('Events')]),
						E('th', {}, [_('Faults')])
					])]),
					E('tbody', {}, coreRows.length ? coreRows : [E('tr', {}, [E('td', { colspan: 7, class: 'ft-note' }, [_('No PE cores reported.')])])])
				])
			]),
			featPills.length ? E('div', { style: 'margin-top:10px' }, [
				E('div', { class: 'ft-note' }, [_('Wired PE offload engines:')]),
				E('div', { class: 'ft-pill-cloud' }, featPills)
			]) : null,
			E('div', { class: 'ft-actions-row' }, [
				E('a', { class: 'btn cbi-button ft-btn-sm', href: L.url('admin', 'network', 'rtl9617c_pe') }, [_('Open PE Coprocessor Dashboard') + ' →'])
			])
		]));
	}

	return E('div', { class: 'ft-grid-2' }, l3feNodes);
}

function createFpgaSampler(platform) {
	var samples = [];
	var timer = null;
	var busy = false;
	var maxSamples = 60;
	var mount = E('div', {});
	var statusEl = E('span', { class: 'ft-note' }, [_('Click Sample Once or Start Sampling to read live FPGA registers and GEM slot counters.')]);
	var sampleBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply ft-btn-sm' }, [_('Sample Once')]);
	var streamBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action ft-btn-sm' }, [_('Start Sampling (2s)')]);
	var clearBtn = E('button', { type: 'button', class: 'btn cbi-button ft-btn-sm', disabled: true }, [_('Clear')]);
	var exportBtn = E('button', { type: 'button', class: 'btn cbi-button ft-btn-sm', disabled: true }, [_('Export NDJSON')]);

	function modDelta(cur, prev, bits) {
		if (cur == null || prev == null) return null;
		var mod = Math.pow(2, bits || 32);
		return (Number(cur) - Number(prev) + mod) % mod;
	}

	function renderSamples() {
		clearBtn.disabled = samples.length === 0;
		exportBtn.disabled = samples.length === 0;
		if (!samples.length) {
			mount.replaceChildren(E('p', { class: 'ft-note' }, [_('No FPGA samples captured yet.')]));
			return;
		}
		var latest = samples[samples.length - 1];
		var prev = samples.length > 1 ? samples[samples.length - 2] : null;
		var snap = latest.snapshot || latest;
		var prevSnap = prev ? (prev.snapshot || prev) : null;
		var descs = snap.counter_descriptors || [];
		var counters = snap.counters || {};
		var prevCounters = (prevSnap && prevSnap.counters) || {};
		var onus = snap.onus || [];

		var maxGem = 1;
		var slotSummary = [];
		for (var i = 0; i < 16; i++) {
			var k = String(i).padStart(2, '0');
			var ds = Number(counters['slot_' + k + '_ds_gem'] || 0);
			var us = Number(counters['slot_' + k + '_us_gem'] || 0);
			var dDs = prevSnap ? modDelta(ds, prevCounters['slot_' + k + '_ds_gem'], 32) : null;
			var dUs = prevSnap ? modDelta(us, prevCounters['slot_' + k + '_us_gem'], 32) : null;
			var o = onus.find(function(x) { return x.slot === i; });
			var active = Boolean(o && (o.generation || o.lob || o.bip || (o.business && o.business.enabled_bit28)));
			if (ds + us > maxGem) maxGem = ds + us;
			if (active || ds > 0 || us > 0 || i === 0)
				slotSummary.push({ slot: i, ds: ds, us: us, dDs: dDs, dUs: dUs, o: o, active: active });
		}

		var metaCard = fttr.card(_('FPGA Hardware Snapshot'), fttr.badge(snap.main_bandwidth_enabled ? _('Bandwidth Enabled') : _('Bandwidth Disabled'), snap.main_bandwidth_enabled ? 'good' : 'warn'), [
			fttr.kvRows([
				[_('Hardware epoch'), E('code', { class: 'ft-mono' }, [fttr.text(snap.hardware_epoch)])],
				[_('Daemon instance'), E('code', { class: 'ft-mono' }, [fttr.text(snap.daemon_instance)])],
				[_('Main bandwidth raw'), E('code', { class: 'ft-mono' }, [snap.main_bandwidth_raw != null ? ('0x' + Number(snap.main_bandwidth_raw).toString(16)) : '—'])],
				[_('Samples captured'), String(samples.length) + ' / ' + maxSamples],
				[_('Notes / architecture'), snap.limitations || '—']
			])
		]);

		var slotTable = fttr.card(_('Active ONU FPGA Slots & 32-bit GEM Counters'), fttr.badge(_('%d slots shown').format(slotSummary.length), 'info'), [
			E('div', { class: 'ft-table-wrap' }, [
				E('table', { class: 'ft-table' }, [
					E('thead', {}, [E('tr', {}, [
						E('th', {}, [_('Slot')]),
						E('th', {}, [_('Gen')]),
						E('th', {}, [_('Status / LOB')]),
						E('th', {}, [_('EqD / BIP')]),
						E('th', {}, [_('Business BW')]),
						E('th', {}, [_('DS GEM (Δ)')]),
						E('th', {}, [_('US GEM (Δ)')])
					])]),
					E('tbody', {}, slotSummary.map(function(s) {
						var o = s.o || {};
						var biz = o.business || {};
						return E('tr', {}, [
							E('td', { class: 'ft-mono' }, ['fttr' + (s.slot + 1) + ' (slot ' + s.slot + ')']),
							E('td', { class: 'ft-mono' }, [fttr.text(o.generation)]),
							E('td', { class: 'ft-mono' }, [o.lob ? ('0x' + Number(o.lob).toString(16).padStart(4, '0')) : '0x0000']),
							E('td', { class: 'ft-mono' }, [String(o.bip || 0)]),
							E('td', {}, [
								biz.enabled_bit28 ? fttr.badge(String(biz.bandwidth || 0), 'good') : fttr.badge(_('Off'), '')
							]),
							E('td', { class: 'ft-mono' }, [String(s.ds) + (s.dDs != null ? (' (+' + s.dDs + ')') : '')]),
							E('td', { class: 'ft-mono' }, [String(s.us) + (s.dUs != null ? (' (+' + s.dUs + ')') : '')])
						]);
					}))
				])
			]),
			E('details', { style: 'margin-top:10px' }, [
				E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('All counter descriptors & raw registers (%d)').format(descs.length)]),
				E('pre', { class: 'ft-pre' }, [JSON.stringify({ counter_descriptors: descs, raw_registers: snap.raw_registers || null }, null, 2)])
			])
		]);

		mount.replaceChildren(metaCard, slotTable);
	}

	function takeSample() {
		if (busy) return Promise.resolve();
		busy = true;
		sampleBtn.disabled = true;
		statusEl.textContent = _('Reading FPGA diagnostic registers…');
		return fttr.api.fpgaDiagnostic(null).then(function(res) {
			samples.push({ ts: new Date().toISOString(), snapshot: res.snapshot || res });
			if (samples.length > maxSamples) samples.shift();
			statusEl.textContent = _('Last sample at %s (%d captured)').format(new Date().toTimeString().slice(0, 8), samples.length);
			renderSamples();
		}).catch(function(err) {
			statusEl.textContent = _('FPGA sample failed: %s').format(err && err.message ? err.message : String(err));
			stopStream();
		}).finally(function() {
			busy = false;
			sampleBtn.disabled = false;
		});
	}

	function stopStream() {
		if (timer) {
			window.clearInterval(timer);
			timer = null;
		}
		streamBtn.textContent = _('Start Sampling (2s)');
		streamBtn.classList.remove('cbi-button-negative');
		streamBtn.classList.add('cbi-button-action');
	}

	sampleBtn.addEventListener('click', takeSample);
	streamBtn.addEventListener('click', function() {
		if (timer) {
			stopStream();
			return;
		}
		streamBtn.textContent = _('Stop Sampling');
		streamBtn.classList.remove('cbi-button-action');
		streamBtn.classList.add('cbi-button-negative');
		takeSample();
		timer = window.setInterval(function() {
			if (!wrapper.isConnected) {
				stopStream();
				return;
			}
			if (!document.hidden) takeSample();
		}, 2000);
	});
	clearBtn.addEventListener('click', function() {
		samples = [];
		renderSamples();
		statusEl.textContent = _('Samples cleared.');
	});
	exportBtn.addEventListener('click', function() {
		if (!samples.length) return;
		var ndjson = samples.map(function(s) { return JSON.stringify(s); }).join('\n') + '\n';
		var blob = new Blob([ndjson], { type: 'application/x-ndjson' });
		var url = URL.createObjectURL(blob);
		var a = document.createElement('a');
		a.href = url;
		a.download = 'fttr-fpga-' + (platform && platform.platform_id ? platform.platform_id : 'diag') + '.ndjson';
		a.click();
		window.setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
	});

	var wrapper = E('div', {}, [
		E('div', { class: 'ft-toolbar' }, [sampleBtn, streamBtn, clearBtn, exportBtn, statusEl]),
		mount
	]);
	renderSamples();
	return wrapper;
}

return baseclass.extend({
	createOpticalControl: createOpticalControl,
	renderOnuTable: renderOnuTable,
	renderPortMatrix: renderPortMatrix,
	renderRtl9617cOffload: renderRtl9617cOffload,
	createFpgaSampler: createFpgaSampler
});
