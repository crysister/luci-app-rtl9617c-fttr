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
	var platform = opts.platform || null;
	var showReboot = Boolean(platform && String(platform.vendor || '').toLowerCase() === 'fiberhome');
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
				return E('tr', {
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
						E('div', { style: 'display:inline-flex;gap:6px;flex-wrap:wrap' }, [
							showReboot ? mib.createOnuRebootButton(o, platform, 'ft-btn-sm') : null,
							E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-action ft-btn-sm',
								click: function(ev) {
									ev.stopPropagation();
									mib.showOnuDetails(o, 'basic', platform);
								}
							}, [_('Details / MIB')])
						])
					])
				]);
			}))
		])
	]);
}

function renderPortMatrix(switchPorts, downstream, onus, tip, platform) {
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
				if (onu) mib.showOnuDetails(onu, 'basic', platform);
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

function renderRtl9617cOffload(ponStatus, peStatus) {
	var fe = (ponStatus && ponStatus.fe) || null;
	var res = (ponStatus && ponStatus.fe_resources) || null;
	var paths = (ponStatus && ponStatus.fe_paths) || null;
	var cores = (peStatus && peStatus.cores) || [];
	var features = (peStatus && peStatus.features) || [];

	if (!fe && !peStatus) {
		return fttr.card(_('Hardware Offload & Coprocessors'), fttr.badge(_('Unavailable'), 'warn'), [
			E('p', { class: 'ft-note' }, [_('PON/PE RPC backends (luci.rtl9617c-pon / luci.rtl9617c-pe) are not installed or unavailable.')])
		]);
	}
	var socName = (ponStatus && ponStatus.soc && ponStatus.soc.machine) || (peStatus && peStatus.soc) || 'RTL9617C';

	var cards = [];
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

		cards.push(fttr.card(_('%s L3FE / L2FE ASIC Flow Engine').format(socName), fttr.badge(feEnabled ? _('Prepared & Attached') : _('Inactive'), feEnabled ? 'good' : 'warn'), [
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

		cards.push(fttr.card(_('Taroko MIPS PE0/PE1 Coprocessors'), fttr.badge(modeLabel, 'info'), [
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

	return E('div', { class: 'ft-grid-2' }, cards);
}

function createNpuPanel() {
	var latest = null;
	var busy = false;
	var dirty = false;

	var enabledChk = E('input', { type: 'checkbox', id: 'ft-npu-en', change: function() { dirty = true; } });
	var bridgeInp = E('input', { type: 'text', class: 'cbi-input-text', maxlength: 15, placeholder: 'br-lan', input: function() { dirty = true; } });
	var wanUpChk = E('input', { type: 'checkbox', id: 'ft-npu-up', change: function() { dirty = true; } });
	var wanDnChk = E('input', { type: 'checkbox', id: 'ft-npu-dn', change: function() { dirty = true; } });
	var onuBrChk = E('input', { type: 'checkbox', id: 'ft-npu-br', change: function() { dirty = true; } });
	var upLbl = E('span', {}, [_('Enable WAN upstream offload (experimental)')]);
	var dnLbl = E('span', {}, [_('Enable WAN downstream offload (experimental)')]);
	var feedback = E('span', { class: 'ft-note' });
	var statusMount = E('div', {});
	var saveBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply ft-btn-sm', disabled: true }, [_('Save NPU Configuration')]);

	function syncControls() {
		var dis = busy || !L.hasViewPermission() || !latest || !latest.supported || latest.config_valid !== true;
		enabledChk.disabled = bridgeInp.disabled = wanUpChk.disabled = wanDnChk.disabled = onuBrChk.disabled = saveBtn.disabled = dis;
	}

	function flagBadge(val, valid, yes, no) {
		if (valid !== true) return fttr.badge(_('Unknown'), '');
		return fttr.badge(val ? yes : no, val ? 'good' : 'warn');
	}

	var PPE_COUNTERS_DISABLED_ERROR = 'PPE counters: disabled in kernel';

	function renderNpu(npu) {
		latest = npu;
		syncControls();
		if (!npu || !npu.supported) {
			statusMount.replaceChildren(fttr.card(_('NPU Hardware Acceleration'), fttr.badge(_('Unsupported'), ''), [
				E('p', { class: 'ft-note' }, [_('NPU hardware acceleration is not compiled or unsupported on this target.')])
			]));
			return;
		}
		var dirOnly = npu.admission_model === 'direction_only';
		upLbl.textContent = dirOnly ? _('Enable ONU to external offload') : _('Enable WAN upstream offload (experimental)');
		dnLbl.textContent = dirOnly ? _('Enable external to ONU offload') : _('Enable WAN downstream offload (experimental)');
		if (!dirty && npu.config_valid) {
			enabledChk.checked = Boolean(npu.bridge_offload_enabled);
			bridgeInp.value = npu.bridge || 'br-lan';
			wanUpChk.checked = Boolean(npu.wan_upstream);
			wanDnChk.checked = Boolean(npu.wan_downstream);
			onuBrChk.checked = Boolean(npu.onu_bridge);
		}
		var allErrors = npu.errors || [];
		var cpuDirectCountersDisabled = npu.engine_path === 'cpu_direct' &&
			!npu.counters_valid &&
			(allErrors.length === 0 || allErrors.indexOf(PPE_COUNTERS_DISABLED_ERROR) >= 0);
		var warnings = cpuDirectCountersDisabled
			? allErrors.filter(function(err) { return err !== PPE_COUNTERS_DISABLED_ERROR; })
			: allErrors;
		var resolvedEnginePath = (npu.engine_valid && npu.engine_attached)
			? (npu.engine_path || 'npu_attached')
			: null;
		var flows = npu.bound_flows || [];
		fttr.setChildren(statusMount, [
			warnings.length ? E('div', { class: 'ft-alert is-warn' }, [warnings.join('; ')]) : null,
			cpuDirectCountersDisabled ? E('div', { class: 'ft-alert is-info' }, [
				_('CPU direct (PPE) mode is active: hardware flow binding and packet forwarding operate directly through the PPE, while per-flow packet and byte counters are disabled in this kernel mode.')
			]) : null,
			E('div', { class: 'ft-grid-2' }, [
				fttr.card(
					_('Engine & Admission Status'),
					flagBadge(
						npu.engine_attached,
						npu.engine_valid,
						npu.engine_path === 'cpu_direct' ? _('Initialized') : _('Attached'),
						_('Detached')
					),
					[
						fttr.kvRows([
							[_('Saved configuration'), flagBadge(npu.bridge_offload_enabled, npu.config_valid, _('Enabled'), _('Disabled'))],
							[_('Engine path'), resolvedEnginePath ? fttr.badge(fttr.npuEnginePathLabel(resolvedEnginePath), 'info') : '—'],
							[_('Managed bridge'), E('code', { class: 'ft-mono' }, [npu.config_valid ? fttr.text(npu.bridge) : '—'])],
							[_('Eligible / Admitted ports'), (npu.active_ports || []).join(', ') || _('None')],
							[_('Firewall hooks'), flagBadge(npu.fw4_hooks_ready, npu.hooks_valid, _('Ready'), _('Not ready'))]
						])
					]
				),
				fttr.card(_('PPE Flow Snapshot'), fttr.badge(npu.flows_valid ? _('%d bound').format(npu.bound_entries || 0) : _('Unavailable'), npu.flows_valid ? 'info' : 'warn'), [
					fttr.kvRows([
						[_('Bound hardware flows'), npu.flows_valid ? String(npu.bound_entries || 0) : '—'],
						[_('Non-empty FOE entries'), npu.entries_valid ? String(npu.total_entries || 0) : '—'],
						[_('Bound-flow packets'), npu.counters_valid ? fttr.text(npu.total_packets_exact) : '—'],
						[_('Bound-flow bytes'), npu.counters_valid ? fttr.text(npu.total_bytes_exact) : '—']
					])
				])
			]),
			fttr.card(_('Active Hardware Offload Flows (PPE FOE Bound)'), fttr.badge(_('%d entries').format(flows.length), 'info'), [
				flows.length ? E('div', { class: 'ft-table-wrap' }, [
					E('table', { class: 'ft-table' }, [
						E('thead', {}, [E('tr', {}, [
							E('th', {}, [_('Index')]), E('th', {}, [_('Type')]),
							E('th', {}, [_('Original endpoints')]), E('th', {}, [_('Translated endpoints')]),
							E('th', {}, [_('VLAN')]), E('th', {}, [_('Packets')]), E('th', {}, [_('Bytes')])
						])]),
						E('tbody', {}, flows.slice(0, 120).map(function(f) {
							return E('tr', {}, [
								E('td', { class: 'ft-mono' }, [String(f.index)]),
								E('td', {}, [fttr.text(f.pkt_type)]),
								E('td', { class: 'ft-mono' }, [fttr.text(f.orig_tuple)]),
								E('td', { class: 'ft-mono' }, [fttr.text(f.new_tuple)]),
								E('td', { class: 'ft-mono' }, [fttr.text(f.vlan)]),
								E('td', { class: 'ft-mono' }, [f.counters_valid ? fttr.text(f.packets_exact) : '—']),
								E('td', { class: 'ft-mono' }, [f.counters_valid ? fttr.text(f.bytes_exact) : '—'])
							]);
						}))
					])
				]) : E('p', { class: 'ft-note' }, [_('No bound hardware flows in this snapshot.')])
			])
		]);
	}

	saveBtn.addEventListener('click', function() {
		var name = (bridgeInp.value || '').trim();
		if (!/^[a-zA-Z0-9_.-]{1,15}$/.test(name)) {
			feedback.textContent = _('Enter a valid Linux bridge name (1–15 characters).');
			return;
		}
		busy = true;
		feedback.textContent = _('Saving NPU configuration…');
		syncControls();
		fttr.api.npuSet(enabledChk.checked, name, wanUpChk.checked, wanDnChk.checked, onuBrChk.checked).then(function(res) {
			if (!res || res.status !== 'success')
				throw new Error((res && res.error) || _('Failed to save NPU configuration'));
			dirty = false;
			feedback.textContent = _('Saved. Refreshing driver readback…');
			return fttr.api.npuStatus().then(renderNpu);
		}).catch(function(err) {
			feedback.textContent = err && err.message ? err.message : String(err);
		}).finally(function() {
			busy = false;
			syncControls();
		});
	});

	var cfgCard = fttr.card(_('NPU Hardware Offload Configuration'), fttr.badge('PPE / NPU', 'info'), [
		E('div', { class: 'ft-opt-grid' }, [
			E('div', { class: 'ft-opt-tile' }, [
				E('div', { class: 'ft-opt-head' }, [E('label', { for: 'ft-npu-en' }, [_('Enable FTTR hardware offload')]), enabledChk]),
				E('div', { class: 'ft-note' }, [_('Managed bridge interface:')]),
				bridgeInp
			]),
			E('div', { class: 'ft-opt-tile' }, [
				E('div', { class: 'ft-opt-head' }, [E('label', { for: 'ft-npu-up' }, [upLbl]), wanUpChk]),
				E('div', { class: 'ft-opt-head', style: 'margin-top:6px' }, [E('label', { for: 'ft-npu-dn' }, [dnLbl]), wanDnChk]),
				E('div', { class: 'ft-opt-head', style: 'margin-top:6px' }, [E('label', { for: 'ft-npu-br' }, [_('Enable ONU bridge offload')]), onuBrChk])
			])
		]),
		E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [saveBtn, feedback])
	]);

	var root = E('div', {}, [cfgCard, statusMount]);
	return { element: root, update: renderNpu };
}

function createFpgaSampler(platform, initialStatus) {
	var samples = [];
	var timer = null;
	var busy = false;
	var hwMeta = fttr.oltHardwareMeta(platform, initialStatus);
	var mount = E('div', {});
	var statusEl = E('span', { class: 'ft-note' }, [
		hwMeta.isAsic
			? _('Click Sample Once or Start Sampling to read live UMM1001M ASIC registers and GEM slot counters.')
			: _('Click Sample Once or Start Sampling to read live FPGA registers and GEM slot counters.')
	]);

	var targetSel = E('select', { class: 'cbi-input-select', 'aria-label': _('Target ONU') }, [
		E('option', { value: 'all' }, [_('All ONU slots')])
	].concat(((platform && platform.onus) || []).map(function(o) {
		return E('option', { value: String(o.onu_id) }, ['ONU ' + o.onu_id + (o.interface ? (' (' + o.interface + ')') : '')]);
	})));
	var countInp = E('input', { type: 'number', min: 2, max: 120, value: 20, style: 'width:76px', title: _('Max samples') });
	var intervalInp = E('input', { type: 'number', min: 500, max: 30000, step: 500, value: 2000, style: 'width:88px', title: _('Interval (ms)') });

	var sampleBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply ft-btn-sm' }, [_('Sample Once')]);
	var streamBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action ft-btn-sm' }, [_('Start Sampling')]);
	var clearBtn = E('button', { type: 'button', class: 'btn cbi-button ft-btn-sm', disabled: true }, [_('Clear')]);
	var jsonBtn = E('button', { type: 'button', class: 'btn cbi-button ft-btn-sm', disabled: true }, [_('Export JSON')]);
	var ndjsonBtn = E('button', { type: 'button', class: 'btn cbi-button ft-btn-sm', disabled: true }, [_('Export NDJSON')]);

	function modDelta(cur, prev, bits) {
		if (cur == null || prev == null) return null;
		var mod = Math.pow(2, bits || 32);
		return (Number(cur) - Number(prev) + mod) % mod;
	}

	function renderSamples() {
		clearBtn.disabled = jsonBtn.disabled = ndjsonBtn.disabled = samples.length === 0;
		if (!samples.length) {
			mount.replaceChildren(E('p', { class: 'ft-note' }, [
				hwMeta.isAsic ? _('No ASIC samples captured yet.') : _('No FPGA samples captured yet.')
			]));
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
		var prevOnus = (prevSnap && prevSnap.onus) || [];
		var isPango = Boolean(snap.limitations && String(snap.limitations).indexOf('Pango') >= 0);
		var isAsic = Boolean(hwMeta.isAsic || (snap.limitations && String(snap.limitations).indexOf('UMM1001M') >= 0) || (snap.raw_registers && ((Number(snap.raw_registers.asic_chip_id) & 0xffff) === 0x9690)));
		var isHexStatus = isPango || isAsic;

		var slotRows = [];
		onus.forEach(function(o) {
			var pO = prevOnus.find(function(x) { return x.slot === o.slot; });
			var k = String(o.slot).padStart(2, '0');
			var ds = counters['slot_' + k + '_ds_gem'];
			var us = counters['slot_' + k + '_us_gem'];
			var active = Boolean(o.generation || o.lob || o.bip || (o.business && o.business.enabled_bit28) || ds > 0 || us > 0 || o.slot === 0);
			if (!active && targetSel.value === 'all') return;
			var dLob = pO ? modDelta(o.lob, pO.lob, 16) : null;
			var dBip = pO ? modDelta(o.bip, pO.bip, 16) : null;
			var dDs = (prevSnap && ds != null) ? modDelta(ds, prevCounters['slot_' + k + '_ds_gem'], 32) : null;
			var dUs = (prevSnap && us != null) ? modDelta(us, prevCounters['slot_' + k + '_us_gem'], 32) : null;
			var biz = o.business || {};
			slotRows.push(E('tr', {}, [
				E('td', { class: 'ft-mono' }, ['fttr' + (o.slot + 1) + ' (slot ' + o.slot + ')']),
				E('td', { class: 'ft-mono' }, [fttr.text(o.generation)]),
				E('td', { class: 'ft-mono' }, [
					(isHexStatus ? ('0x' + Number(o.lob || 0).toString(16).padStart(4, '0')) : String(o.lob || 0)) +
					(dLob != null ? (' (Δ' + dLob + ')') : '')
				]),
				E('td', { class: 'ft-mono' }, [String(o.bip || 0) + (dBip != null ? (' (Δ' + dBip + ')') : '')]),
				E('td', {}, [biz.enabled_bit28 ? fttr.badge(String(biz.bandwidth || 0), 'good') : fttr.badge(_('Off'), '')]),
				E('td', { class: 'ft-mono' }, [ds != null ? (String(ds) + (dDs != null ? (' (+' + dDs + ')') : '')) : '—']),
				E('td', { class: 'ft-mono' }, [us != null ? (String(us) + (dUs != null ? (' (+' + dUs + ')') : '')) : '—'])
			]));
		});

		var counterRows = descs.filter(function(d) {
			var v = counters[d.key];
			var dv = prevSnap ? modDelta(v, prevCounters[d.key], d.width_bits || 32) : null;
			return (v != null && Number(v) > 0) || (dv != null && dv > 0);
		}).map(function(d) {
			var v = counters[d.key];
			var dv = prevSnap ? modDelta(v, prevCounters[d.key], d.width_bits || 32) : null;
			return E('tr', {}, [
				E('td', {}, [d.label || d.key]),
				E('td', { class: 'ft-mono' }, [fttr.text(d.address)]),
				E('td', { class: 'ft-mono' }, [fttr.text(d.scope)]),
				E('td', { class: 'ft-mono' }, [fttr.text(v)]),
				E('td', { class: 'ft-mono' }, [dv != null ? ('+' + dv) : '—'])
			]);
		});

		mount.replaceChildren(
			fttr.card(isAsic ? _('UMM1001M ASIC Hardware Snapshot') : _('FPGA Hardware Snapshot'), fttr.badge(snap.main_bandwidth_enabled ? _('Bandwidth Enabled') : _('Bandwidth Disabled'), snap.main_bandwidth_enabled ? 'good' : 'warn'), [
				fttr.kvRows([
					[isAsic ? _('ASIC chip ID') : _('Hardware epoch'), E('code', { class: 'ft-mono' }, [fttr.text(snap.hardware_epoch)])],
					[_('Daemon instance'), E('code', { class: 'ft-mono' }, [fttr.text(snap.daemon_instance)])],
					[_('Main bandwidth raw'), E('code', { class: 'ft-mono' }, [snap.main_bandwidth_raw != null ? ('0x' + Number(snap.main_bandwidth_raw).toString(16)) : '—'])],
					[_('Samples captured'), String(samples.length)],
					[_('Notes / architecture'), snap.limitations || '—']
				])
			]),
			fttr.card(isAsic ? _('ONU ASIC Slots & Modulo Deltas') : _('ONU FPGA Slots & Modulo Deltas'), fttr.badge(_('%d slots shown').format(slotRows.length), 'info'), [
				E('div', { class: 'ft-table-wrap' }, [
					E('table', { class: 'ft-table' }, [
						E('thead', {}, [E('tr', {}, [
							E('th', {}, [_('Slot')]), E('th', {}, [_('Gen')]),
							E('th', {}, [_('Status / LOB (Δ mod 65536)')]), E('th', {}, [_('EqD / BIP (Δ mod 65536)')]),
							E('th', {}, [_('Business BW')]), E('th', {}, [_('DS GEM (Δ)')]), E('th', {}, [_('US GEM (Δ)')])
						])]),
						E('tbody', {}, slotRows)
					])
				]),
				counterRows.length ? E('div', { style: 'margin-top:12px' }, [
					E('h4', { class: 'ft-note', style: 'font-weight:700' }, [_('Non-zero Hardware Counters')]),
					E('div', { class: 'ft-table-wrap' }, [
						E('table', { class: 'ft-table' }, [
							E('thead', {}, [E('tr', {}, [
								E('th', {}, [_('Counter')]), E('th', {}, [_('Address')]), E('th', {}, [_('Scope')]), E('th', {}, [_('Value')]), E('th', {}, [_('Delta')])
							])]),
							E('tbody', {}, counterRows)
						])
					])
				]) : null,
				E('details', { style: 'margin-top:10px' }, [
					E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('All counter descriptors & raw registers (%d)').format(descs.length)]),
					E('pre', { class: 'ft-pre' }, [JSON.stringify({ counter_descriptors: descs, raw_registers: snap.raw_registers || null }, null, 2)])
				])
			])
		);
	}

	function stopStream() {
		if (timer) {
			window.clearInterval(timer);
			timer = null;
		}
		streamBtn.textContent = _('Start Sampling');
		streamBtn.classList.remove('cbi-button-negative');
		streamBtn.classList.add('cbi-button-action');
		targetSel.disabled = countInp.disabled = intervalInp.disabled = false;
	}

	function takeSample() {
		if (busy) return Promise.resolve();
		busy = true;
		sampleBtn.disabled = true;
		var onuId = targetSel.value === 'all' ? null : Number(targetSel.value);
		statusEl.textContent = hwMeta.isAsic ? _('Reading ASIC diagnostic registers…') : _('Reading FPGA diagnostic registers…');
		return fttr.api.fpgaDiagnostic(onuId).then(function(res) {
			var maxKeep = Math.max(2, Math.min(200, Number(countInp.value || 20)));
			samples.push({ ts: new Date().toISOString(), request: onuId == null ? {} : { onu_id: onuId }, snapshot: res.snapshot || res });
			if (samples.length > maxKeep) samples.shift();
			statusEl.textContent = _('Last sample at %s (%d captured)').format(new Date().toTimeString().slice(0, 8), samples.length);
			renderSamples();
		}).catch(function(err) {
			statusEl.textContent = (hwMeta.isAsic ? _('ASIC sample failed: %s') : _('FPGA sample failed: %s')).format(err && err.message ? err.message : String(err));
			stopStream();
		}).finally(function() {
			busy = false;
			sampleBtn.disabled = false;
		});
	}

	function downloadSamples(asNdjson) {
		if (!samples.length) return;
		var payload = asNdjson
			? samples.map(function(s) { return JSON.stringify(s); }).join('\n') + '\n'
			: JSON.stringify(samples, null, 2);
		var blob = new Blob([payload], { type: asNdjson ? 'application/x-ndjson' : 'application/json' });
		var url = URL.createObjectURL(blob);
		var a = document.createElement('a');
		a.href = url;
		a.download = (hwMeta.isAsic ? 'fttr-asic-diagnostics.' : 'fttr-fpga-diagnostics.') + (asNdjson ? 'ndjson' : 'json');
		a.click();
		window.setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
	}

	sampleBtn.addEventListener('click', takeSample);
	streamBtn.addEventListener('click', function() {
		if (timer) { stopStream(); return; }
		var ms = Math.max(500, Math.min(30000, Number(intervalInp.value || 2000)));
		var targetCount = Math.max(2, Math.min(200, Number(countInp.value || 20)));
		var remaining = targetCount - 1;
		streamBtn.textContent = _('Stop Sampling');
		streamBtn.classList.remove('cbi-button-action');
		streamBtn.classList.add('cbi-button-negative');
		targetSel.disabled = countInp.disabled = intervalInp.disabled = true;
		takeSample();
		timer = window.setInterval(function() {
			if (!wrapper.isConnected || remaining <= 0) { stopStream(); return; }
			if (!document.hidden) { remaining--; takeSample(); }
		}, ms);
	});
	clearBtn.addEventListener('click', function() {
		samples = [];
		renderSamples();
		statusEl.textContent = _('Samples cleared.');
	});
	jsonBtn.addEventListener('click', function() { downloadSamples(false); });
	ndjsonBtn.addEventListener('click', function() { downloadSamples(true); });

	var wrapper = E('div', {}, [
		E('div', { class: 'ft-toolbar' }, [
			targetSel,
			E('label', { class: 'ft-note', style: 'display:inline-flex;align-items:center;gap:5px;margin:0' }, [_('Count'), countInp]),
			E('label', { class: 'ft-note', style: 'display:inline-flex;align-items:center;gap:5px;margin:0' }, [_('Interval (ms)'), intervalInp]),
			sampleBtn, streamBtn, clearBtn, jsonBtn, ndjsonBtn
		]),
		E('div', { style: 'margin-bottom:10px' }, [statusEl]),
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
	createNpuPanel: createNpuPanel,
	createFpgaSampler: createFpgaSampler
});
