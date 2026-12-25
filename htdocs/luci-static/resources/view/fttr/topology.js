'use strict';
'require view';
'require fttr.common as fttr';
'require fttr.mib as mib';

function trunc(s, n) {
	s = String(s || '');
	return s.length > n ? (s.slice(0, n - 1) + '…') : s;
}

function fmtGbps(v) {
	if (v == null || !isFinite(Number(v))) return '—';
	return Number(v).toFixed(3);
}

function linkColorForRx(rxDbm, carrier) {
	if (carrier === false) return '#64748b';
	var rx = fttr.parseOpticalPower(rxDbm);
	if (rx == null) return '#5e72e4';
	var z = fttr.opticalZone(rx);
	if (z.tone === 'good') return '#2dce89';
	if (z.tone === 'warn') return '#fb6340';
	if (z.tone === 'danger') return '#f5365c';
	return '#5e72e4';
}

function primaryIpOfController(detail) {
	var ifaces = (detail && detail.interfaces) || [];
	var lan = ifaces.find(function(i) { return i.name === 'br-lan' && i.addresses && i.addresses.length; });
	if (lan) {
		var v4 = lan.addresses.find(function(a) { return String(a).indexOf(':') < 0; });
		return v4 || lan.addresses[0];
	}
	for (var k = 0; k < ifaces.length; k++) {
		var addrs = ifaces[k].addresses || [];
		var ip4 = addrs.find(function(a) { return String(a).indexOf(':') < 0 && a !== '127.0.0.1'; });
		if (ip4) return ip4;
	}
	return '—';
}

function allAddressesOfController(detail) {
	var out = [];
	((detail && detail.interfaces) || []).forEach(function(iface) {
		(iface.addresses || []).forEach(function(a) {
			if (a !== '127.0.0.1' && a !== '::1' && out.indexOf(a) < 0)
				out.push(a);
		});
	});
	return out;
}

return view.extend({
	load: function() {
		return fttr.checkMissingDeviceTree().then(function(missingNode) {
			if (missingNode)
				return { missingNode: true };
			return Promise.all([
				fttr.getServiceState(),
				fttr.api.getPlatformInfo().catch(function() { return null; }),
				fttr.api.getTopology().catch(function() { return null; }),
				fttr.api.getStatus().catch(function() { return null; })
			]);
		});
	},

	render: function(initial) {
		fttr.ensureCss();
		if (initial && initial.missingNode)
			return fttr.renderMissingNodePanel(_('Optical Topology'));
		var svcState = initial[0] || { known: false, enabled: true, running: true };
		var platform = initial[1];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';

		if (svcState.known && !svcState.running) {
			return fttr.setupLivePage(
				_('Optical Topology'),
				_('Interactive optical topology graph, sub-gateway links, and attached client explorer.'),
				fttr.renderStoppedPanel(svcState, function() { window.location.reload(); }),
				null,
				null,
				{
					eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Optical Topology') : _('FTTR · Optical Topology'),
					extraControls: [
						function() {
							return fttr.createMasterSwitch(svcState, { onDone: function() { window.location.reload(); } });
						}
					]
				}
			);
		}

		var tip = fttr.createTooltip();

		/* Interactive viewport & UI state */
		var state = {
			zoom: 1,
			panX: 36,
			panY: 36,
			hasAutoFit: false,
			showMinimap: true,
			showInspector: true,
			fullscreen: false,
			filterStatus: 'all',
			search: '',
			selectedKind: 'node',
			selectedId: 'controller',
			expandedOnus: {},
			clientsByParent: {},
			lastData: null
		};

		var kpiMount = E('div', { class: 'ft-grid' });
		var shellEl = E('div', { class: 'ft-topo-shell' });
		var bodyEl = E('div', { class: 'ft-topo-body' });
		var stageEl = E('div', { class: 'ft-topo-stage' });
		var inspectorEl = E('div', { class: 'ft-topo-inspector' });
		var minimapEl = E('div', { class: 'ft-topo-minimap' });
		var legendEl = E('div', { class: 'ft-topo-legend' }, [
			E('span', { style: 'display:inline-flex;align-items:center;gap:5px' }, [
				E('span', { style: 'width:16px;height:2.5px;background:#2dce89;display:inline-block;border-radius:2px' }),
				_('PON Optical Link')
			]),
			E('span', { style: 'display:inline-flex;align-items:center;gap:5px' }, [
				E('span', { style: 'width:16px;height:0;border-top:2px dashed #11cdef;display:inline-block' }),
				_('Learned Downstream Host')
			]),
			E('span', { style: 'display:inline-flex;align-items:center;gap:5px' }, [
				E('span', { style: 'width:16px;height:0;border-top:2px dotted #8965e0;display:inline-block' }),
				_('Wireless Client')
			]),
			E('span', {}, [_('Drag to pan · Wheel to zoom · Double-click ONU for OMCI/MIB')])
		]);

		var focusSel = E('select', { 'aria-label': _('Focus device') });
		var searchInp = E('input', {
			type: 'search',
			placeholder: _('Search model, SN, MAC, IP, port…')
		});
		var zoomLabel = E('span', { class: 'ft-mono', style: 'min-width:44px;text-align:center;font-size:12px' }, ['100%']);
		var filterBtns = {};
		var minimapBtn, inspBtn, fullBtn;

		var svgRoot = fttr.svgEl('svg', { class: 'ft-topo-svg' });
		var vpGroup = fttr.svgEl('g');
		svgRoot.appendChild(vpGroup);
		stageEl.appendChild(svgRoot);
		stageEl.appendChild(legendEl);
		stageEl.appendChild(minimapEl);

		var curLayoutBounds = { minX: 0, minY: 0, maxX: 920, maxY: 420, nodes: [] };

		function applyTransform() {
			vpGroup.setAttribute('transform', 'translate(' + state.panX.toFixed(1) + ',' + state.panY.toFixed(1) + ') scale(' + state.zoom.toFixed(3) + ')');
			zoomLabel.textContent = Math.round(state.zoom * 100) + '%';
			renderMinimap();
		}

		function fitView() {
			var rect = stageEl.getBoundingClientRect();
			var w = rect.width || 760;
			var h = rect.height || 480;
			var bw = Math.max(260, curLayoutBounds.maxX - curLayoutBounds.minX);
			var bh = Math.max(160, curLayoutBounds.maxY - curLayoutBounds.minY);
			var pad = 44;
			var z = Math.min(1.15, Math.max(0.5, Math.min((w - pad * 2) / bw, (h - pad * 2) / bh)));
			state.zoom = z;
			state.panX = (w - bw * z) / 2 - curLayoutBounds.minX * z;
			state.panY = (h - bh * z) / 2 - curLayoutBounds.minY * z;
			applyTransform();
		}

		function focusNodeById(id) {
			var n = curLayoutBounds.nodes.find(function(x) { return x.id === id; });
			if (!n) return;
			var rect = stageEl.getBoundingClientRect();
			var w = rect.width || 760;
			var h = rect.height || 480;
			state.panX = w / 2 - (n.x + n.w / 2) * state.zoom;
			state.panY = h / 2 - (n.y + n.h / 2) * state.zoom;
			state.selectedKind = 'node';
			state.selectedId = id;
			applyTransform();
			if (state.lastData) renderAll(state.lastData);
		}

		function renderMinimap() {
			minimapEl.style.display = state.showMinimap ? '' : 'none';
			if (!state.showMinimap) return;
			var b = curLayoutBounds;
			var pad = 24;
			var minX = b.minX - pad, minY = b.minY - pad;
			var bw = Math.max(300, (b.maxX - b.minX) + pad * 2);
			var bh = Math.max(180, (b.maxY - b.minY) + pad * 2);
			var mSvg = fttr.svgEl('svg', { viewBox: minX + ' ' + minY + ' ' + bw + ' ' + bh, style: 'width:100%;height:100%;display:block' });
			b.nodes.forEach(function(n) {
				mSvg.appendChild(fttr.svgEl('rect', {
					x: n.x, y: n.y, width: n.w, height: n.h, rx: 6,
					fill: n.accent, 'fill-opacity': n.id === state.selectedId ? 0.85 : 0.38,
					stroke: n.accent, 'stroke-width': 4
				}));
			});
			var rect = stageEl.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				var vx = -state.panX / state.zoom;
				var vy = -state.panY / state.zoom;
				var vw = rect.width / state.zoom;
				var vh = rect.height / state.zoom;
				mSvg.appendChild(fttr.svgEl('rect', {
					x: vx, y: vy, width: vw, height: vh,
					fill: 'rgba(94,114,228,0.10)', stroke: '#5e72e4', 'stroke-width': 4, rx: 4
				}));
			}
			minimapEl.replaceChildren(mSvg);
		}

		/* Mouse drag pan & wheel zoom */
		var dragging = false;
		var dragStartX = 0, dragStartY = 0, panStartX = 0, panStartY = 0;
		stageEl.addEventListener('pointerdown', function(ev) {
			if (ev.target && ev.target.closest && ev.target.closest('.ft-topo-node, .ft-topo-link, .ft-topo-minimap')) return;
			dragging = true;
			dragStartX = ev.clientX;
			dragStartY = ev.clientY;
			panStartX = state.panX;
			panStartY = state.panY;
			stageEl.classList.add('is-panning');
			if (stageEl.setPointerCapture) stageEl.setPointerCapture(ev.pointerId);
		});
		stageEl.addEventListener('pointermove', function(ev) {
			if (!dragging) return;
			state.panX = panStartX + (ev.clientX - dragStartX);
			state.panY = panStartY + (ev.clientY - dragStartY);
			applyTransform();
		});
		function stopDrag() {
			if (!dragging) return;
			dragging = false;
			stageEl.classList.remove('is-panning');
		}
		stageEl.addEventListener('pointerup', stopDrag);
		stageEl.addEventListener('pointercancel', stopDrag);
		stageEl.addEventListener('wheel', function(ev) {
			ev.preventDefault();
			var rect = stageEl.getBoundingClientRect();
			var mx = ev.clientX - rect.left;
			var my = ev.clientY - rect.top;
			var factor = ev.deltaY < 0 ? 1.12 : 0.89;
			var nextZ = Math.min(2.2, Math.max(0.42, state.zoom * factor));
			state.panX = mx - (mx - state.panX) * (nextZ / state.zoom);
			state.panY = my - (my - state.panY) * (nextZ / state.zoom);
			state.zoom = nextZ;
			applyTransform();
		}, { passive: false });

		function zoomBy(factor) {
			var rect = stageEl.getBoundingClientRect();
			var cx = (rect.width || 700) / 2;
			var cy = (rect.height || 460) / 2;
			var nextZ = Math.min(2.2, Math.max(0.42, state.zoom * factor));
			state.panX = cx - (cx - state.panX) * (nextZ / state.zoom);
			state.panY = cy - (cy - state.panY) * (nextZ / state.zoom);
			state.zoom = nextZ;
			applyTransform();
		}

		function fetchTopologyWithClients() {
			return Promise.all([
				fttr.api.getTopology(),
				fttr.api.getStatus().catch(function() { return null; })
			]).then(function(res) {
				var topo = res[0];
				var status = res[1];
				if (!topo || !topo.snapshot_id)
					return { topo: topo, status: status, clientsByParent: {} };
				var parents = (topo.nodes || []).map(function(n) { return n.id; });
				return Promise.all(parents.map(function(pid) {
					return fttr.api.getTopologyClients(pid, topo.snapshot_id, null, 32).then(function(c) {
						return { id: pid, res: c };
					}).catch(function() {
						return { id: pid, res: { clients: [] } };
					});
				})).then(function(rows) {
					var map = {};
					rows.forEach(function(r) { map[r.id] = r.res || { clients: [] }; });
					return { topo: topo, status: status, clientsByParent: map };
				});
			});
		}

		function nodeMatches(item) {
			var q = (state.search || '').trim().toLowerCase();
			if (state.filterStatus !== 'all') {
				if (state.filterStatus === 'online' && item.health !== 'online' && item.health !== 'warn') return false;
				if (state.filterStatus === 'attention' && item.health !== 'warn' && item.health !== 'danger') return false;
				if (state.filterStatus === 'offline' && item.health !== 'offline') return false;
			}
			if (!q) return true;
			return (item.searchText || '').toLowerCase().indexOf(q) >= 0;
		}

		function renderInspector(topo, status, clientsByParent) {
			bodyEl.classList.toggle('no-inspector', !state.showInspector);
			inspectorEl.style.display = state.showInspector ? '' : 'none';
			if (!state.showInspector) return;

			var nodes = (topo && topo.nodes) || [];
			var links = (topo && topo.links) || [];
			var ctrlNode = nodes.find(function(n) { return n.detail && n.detail.kind === 'controller'; }) || nodes[0];
			var ctrlOpt = (ctrlNode && ctrlNode.detail && ctrlNode.detail.optical) || {};

			/* Inspect Optical Link */
			if (state.selectedKind === 'link') {
				var lnk = links.find(function(l) { return l.id === state.selectedId; });
				if (lnk) {
					var dp = lnk.data_path || {};
					var meas = lnk.measurements || {};
					var rx = fttr.parseOpticalPower(lnk.onu_rx_power_dbm);
					var tx = fttr.parseOpticalPower(ctrlOpt.tx_power_dbm);
					var z = fttr.opticalZone(rx);
					var loss = (tx != null && rx != null)
						? (tx - rx).toFixed(2) + ' dB' : '—';
					inspectorEl.replaceChildren(
						E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
							E('strong', { style: 'font-size:15px' }, [_('PON Optical Link')]),
							fttr.badge(lnk.carrier ? _('Carrier UP') : _('Carrier DOWN'), lnk.carrier ? 'good' : 'danger')
						]),
						E('div', { class: 'ft-topo-insp-card' }, [
							E('h4', { class: 'ft-topo-insp-title' }, [_('Optical Budget & Ranging')]),
							fttr.kvRows([
								[_('Data interface'), E('code', { class: 'ft-mono' }, [fttr.text(lnk.data_interface)])],
								[_('Optical health'), fttr.badge(z.label, z.tone)],
								[_('Controller TX'), fttr.formatPower(ctrlOpt.tx_power_dbm)],
								[_('ONU Receive (RX)'), fttr.formatPower(lnk.onu_rx_power_dbm)],
								[_('Estimated loss'), E('code', { class: 'ft-mono' }, [loss])],
								[_('ONU Transmit (TX)'), fttr.formatPower(lnk.onu_tx_power_dbm)],
								[_('Equalization delay (EqD)'), lnk.equalization_delay_bits != null ? (lnk.equalization_delay_bits + ' bits') : '—'],
								[_('RX sample age'), meas.optical_rx_power_dbm ? fttr.formatAge(meas.optical_rx_power_dbm.age_seconds) : '—']
							])
						]),
						E('div', { class: 'ft-topo-insp-card' }, [
							E('h4', { class: 'ft-topo-insp-title' }, [_('Data Path & Hardware Offload')]),
							fttr.kvRows([
								[_('Live rate'), '↓ ' + fttr.formatBps((dp.current_tx_kbps || 0) * 1000) + ' · ↑ ' + fttr.formatBps((dp.current_rx_kbps || 0) * 1000)],
								[_('Cumulative bytes'), '↓ ' + fttr.formatBytes(dp.tx_bytes) + ' · ↑ ' + fttr.formatBytes(dp.rx_bytes)],
								[_('Hardware offload'), fttr.hasOffloadData(dp.offload) ? fttr.formatOffload(dp.offload) : '—'],
								[_('GEM ports'), (dp.onu_inventory && dp.onu_inventory.gem_ports && dp.onu_inventory.gem_ports.length)
									? E('code', { class: 'ft-mono' }, [dp.onu_inventory.gem_ports.map(function(g) { return '0x' + Number(g.port_id).toString(16).padStart(3, '0'); }).join(', ')]) : '—']
							])
						])
					);
					return;
				}
			}

			/* Inspect Learned / Wireless Client */
			if (state.selectedKind === 'client') {
				var foundClient = null, parentId = null;
				Object.keys(clientsByParent).forEach(function(pid) {
					var arr = (clientsByParent[pid] && clientsByParent[pid].clients) || [];
					arr.forEach(function(c) {
						if (c.id === state.selectedId) { foundClient = c; parentId = pid; }
					});
				});
				if (foundClient) {
					var addrs = foundClient.addresses || [];
					var bl = foundClient.bridge_learning || null;
					var wc = foundClient.wifi || null;
					fttr.setChildren(inspectorEl, [
						E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
							E('strong', { style: 'font-size:15px' }, [foundClient.hostname || foundClient.mac || _('Downstream Host')]),
							fttr.badge(foundClient.relation === 'wireless' ? _('Wireless') : _('Learned Host'), 'info')
						]),
						E('div', { class: 'ft-topo-insp-card' }, [
							E('h4', { class: 'ft-topo-insp-title' }, [_('Host Identity')]),
							fttr.kvRows([
								[_('Hostname'), fttr.text(foundClient.hostname)],
								[_('MAC address'), E('code', { class: 'ft-mono' }, [fttr.text(foundClient.mac)])],
								[_('Ingress interface'), E('code', { class: 'ft-mono' }, [fttr.text(foundClient.interface)])],
								[_('Discovery source'), E('code', { class: 'ft-mono' }, [fttr.text(foundClient.source)])],
								[_('Parent node'), E('code', { class: 'ft-mono' }, [fttr.text(parentId)])],
								bl ? [_('Bridge FDB'), E('code', { class: 'ft-mono' }, [
									fttr.text(bl.bridge) + ' · ' + (bl.age_seconds != null ? fttr.formatAge(bl.age_seconds) : _('Static / active'))
								])] : null
							])
						]),
						wc ? E('div', { class: 'ft-topo-insp-card' }, [
							E('h4', { class: 'ft-topo-insp-title' }, [_('Wireless Telemetry')]),
							fttr.kvRows([
								[_('SSID'), fttr.text(wc.ssid)],
								[_('Signal'), wc.signal_dbm != null ? (wc.signal_dbm + ' dBm') : '—'],
								[_('Frequency'), wc.frequency_mhz != null ? (wc.frequency_mhz + ' MHz') : '—'],
								[_('Link Rate (RX / TX)'), (wc.rx_kbps != null ? fttr.formatBps(wc.rx_kbps * 1000) : '—') + ' / ' + (wc.tx_kbps != null ? fttr.formatBps(wc.tx_kbps * 1000) : '—')]
							])
						]) : null,
						E('div', { class: 'ft-topo-insp-card' }, [
							E('h4', { class: 'ft-topo-insp-title' }, [_('Observed IP Addresses')]),
							addrs.length ? E('div', { class: 'ft-pill-cloud' }, addrs.map(function(a) {
								return E('span', { class: 'ft-pill ft-mono' }, [a]);
							})) : E('p', { class: 'ft-note' }, [_('No IP address observed in neighbor/DHCP cache (L2 FDB entry only).')])
						])
					]);
					return;
				}
			}

			/* Inspect Node (Controller or ONU) */
			var selNode = nodes.find(function(n) { return n.id === state.selectedId; }) || ctrlNode;
			if (!selNode || !selNode.detail) {
				inspectorEl.replaceChildren(E('p', { class: 'ft-note' }, [_('Select a node or optical link to inspect details.')]));
				return;
			}

			var det = selNode.detail;
			if (det.kind === 'controller') {
				var opt = det.optical || {};
				var m = opt.measurements || {};
				var addrsC = allAddressesOfController(det);
				var activeIfs = (det.interfaces || []).filter(function(i) {
					return i.carrier && i.name !== 'lo';
				});
				inspectorEl.replaceChildren(
					E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
						E('strong', { style: 'font-size:15px' }, [selNode.label || det.model || _('Primary Gateway')]),
						fttr.badge(_('Controller'), 'accent')
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('Device Identity')]),
						fttr.kvRows([
							[_('Model'), det.model],
							[_('Firmware'), E('code', { class: 'ft-mono' }, [fttr.text(det.firmware_version)])],
							[_('FPGA status'), fttr.stateBadge(det.fpga_status)],
							[_('Primary IP'), E('code', { class: 'ft-mono' }, [primaryIpOfController(det)])],
							[_('Uptime'), fttr.formatUptime(det.uptime_seconds)],
							[_('Extra addresses'), addrsC.length > 1 ? _('%d total').format(addrsC.length) : '—']
						])
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('BOSA Optical Diagnostics')]),
						fttr.kvRows([
							[_('Optical module'), E('strong', {}, [fttr.text(opt.model)])],
							[_('Transmit power'), E('span', {}, [
								E('strong', { class: 'ft-mono' }, [fttr.formatPower(opt.tx_power_dbm)]),
								m.tx_power_dbm ? E('div', { class: 'ft-note ft-mono', style: 'margin:0' }, [m.tx_power_dbm.source + ' · ' + fttr.formatAge(m.tx_power_dbm.age_seconds)]) : null
							])],
							[_('Laser bias current'), opt.laser_bias_current_ma != null ? (Number(opt.laser_bias_current_ma).toFixed(2) + ' mA') : '—'],
							[_('Temperature'), opt.temperature_celsius != null ? (Number(opt.temperature_celsius).toFixed(2) + ' °C') : '—'],
							[_('Supply voltage'), opt.vcc_voltage != null ? (Number(opt.vcc_voltage).toFixed(4) + ' V') : '—'],
							[_('Wavelength (TX / RX)'), (opt.wavelength_tx_nm || '—') + ' / ' + (opt.wavelength_rx_nm || '—') + ' nm'],
							[_('Nominal PON rate'), fmtGbps(opt.nominal_downlink_gbps) + ' / ' + fmtGbps(opt.nominal_uplink_gbps) + ' Gbps']
						])
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('Active Interfaces (%d)').format(activeIfs.length)]),
						E('div', { class: 'ft-pill-cloud' }, activeIfs.map(function(i) {
							return E('span', { class: 'ft-pill ft-mono is-good' }, [
								i.name + (i.speed_mbps ? (' ' + i.speed_mbps + 'M') : '')
							]);
						}))
					])
				);
			} else {
				/* ONU Node Inspector */
				var onuLink = links.find(function(l) { return l.target === selNode.id; }) || {};
				var dpO = onuLink.data_path || {};
				var liveSub = ((status && status.sub_gateways) || []).find(function(o) { return o.serial_number === det.serial_number; });
				var onuClients = (clientsByParent[selNode.id] && clientsByParent[selNode.id].clients) || [];
				var zO = fttr.opticalZone(onuLink.onu_rx_power_dbm);
				var lossO = (ctrlOpt.tx_power_dbm != null && onuLink.onu_rx_power_dbm != null)
					? (Number(ctrlOpt.tx_power_dbm) - Number(onuLink.onu_rx_power_dbm)).toFixed(2) + ' dB' : '—';

				fttr.setChildren(inspectorEl, [
					E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
						E('strong', { style: 'font-size:15px' }, [selNode.label || det.model || _('Sub-Gateway')]),
						fttr.stateBadge(det.registration)
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('ONU Identity')]),
						fttr.kvRows([
							[_('Vendor / Model'), fttr.text(det.vendor) + ' ' + fttr.text(det.model)],
							[_('Optical serial'), E('code', { class: 'ft-mono' }, [fttr.text(det.serial_number)])],
							[_('ONU-ID / Port'), 'ONU ' + det.onu_id + ' · ' + fttr.text(onuLink.data_interface)],
							[_('Hardware version'), fttr.text(det.hardware_version)],
							[_('Firmware'), E('span', { class: 'ft-mono', style: 'font-size:11px' }, [fttr.text(det.firmware_version)])],
							[_('Uptime'), fttr.formatUptime(det.uptime_seconds)]
						])
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('Optical & Data Path')]),
						fttr.kvRows([
							[_('Optical health'), fttr.badge(zO.label, zO.tone)],
							[_('ONU RX / TX'), fttr.formatPower(onuLink.onu_rx_power_dbm) + ' / ' + fttr.formatPower(onuLink.onu_tx_power_dbm)],
							[_('Estimated loss'), E('code', { class: 'ft-mono' }, [lossO])],
							[_('EqD'), onuLink.equalization_delay_bits != null ? (onuLink.equalization_delay_bits + ' bits') : '—'],
							[_('Traffic (↓ / ↑)'), fttr.formatBytes(dpO.tx_bytes) + ' / ' + fttr.formatBytes(dpO.rx_bytes)],
							[_('Live rate'), '↓ ' + fttr.formatBps((dpO.current_tx_kbps || 0) * 1000) + ' · ↑ ' + fttr.formatBps((dpO.current_rx_kbps || 0) * 1000)],
							[_('Hardware offload'), fttr.hasOffloadData(dpO.offload) ? fttr.formatOffload(dpO.offload) : '—'],
							[_('CWMP'), det.management ? fttr.stateBadge(det.management.state) : '—']
						])
					]),
					E('div', { class: 'ft-topo-insp-card' }, [
						E('h4', { class: 'ft-topo-insp-title' }, [_('Downstream Learned Hosts (%d)').format(onuClients.length)]),
						onuClients.length ? E('div', { class: 'ft-pill-cloud' }, onuClients.map(function(c) {
							var ip = (c.addresses && c.addresses[0]) || '';
							return E('button', {
								type: 'button',
								class: 'ft-btn-xs',
								click: function() {
									state.selectedKind = 'client';
									state.selectedId = c.id;
									if (state.lastData) renderAll(state.lastData);
								}
							}, [c.hostname || ip || c.mac]);
						})) : E('p', { class: 'ft-note' }, [_('No downstream hosts learned yet.')])
					]),
					liveSub ? E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-apply',
						style: 'width:100%',
						click: function() { mib.showOnuDetails(liveSub, 'basic', platform); }
					}, [_('Open Full Details / OMCI MIB')]) : null
				]);
			}
		}

		function renderAll(data) {
			state.lastData = data;
			var topo = data.topo || {};
			var status = data.status || {};
			var clientsByParent = data.clientsByParent || {};
			var nodes = topo.nodes || [];
			var links = topo.links || [];
			var ctrlNode = nodes.find(function(n) { return n.detail && n.detail.kind === 'controller'; }) || nodes[0];
			var onuNodes = nodes.filter(function(n) { return n.detail && n.detail.kind === 'onu'; });
			var ctrlDet = (ctrlNode && ctrlNode.detail) || {};
			var ctrlOpt = ctrlDet.optical || {};

			/* Update quick-focus select without losing selection */
			var prevSel = focusSel.value;
			focusSel.replaceChildren.apply(focusSel, [E('option', { value: '' }, [_('Jump to node…')])].concat(
				nodes.map(function(n) {
					return E('option', { value: n.id }, [
						(n.label || n.id) + (n.detail && n.detail.kind === 'onu' ? (' (' + n.detail.serial_number + ')') : '')
					]);
				})
			));
			if (nodes.some(function(n) { return n.id === prevSel; })) focusSel.value = prevSel;

			/* KPI computations */
			var onlineOnus = onuNodes.filter(function(n) { return n.detail.registration === 'o5_operation'; });
			var slotsTotal = (platform && platform.onus && platform.onus.length) || 16;
			var aggDsBps = 0, aggUsBps = 0, aggTxBytes = 0, aggRxBytes = 0, anyWarnRx = false;
			links.forEach(function(l) {
				var dp = l.data_path || {};
				aggDsBps += Number(dp.current_tx_kbps || 0) * 1000;
				aggUsBps += Number(dp.current_rx_kbps || 0) * 1000;
				aggTxBytes += Number(dp.tx_bytes || 0);
				aggRxBytes += Number(dp.rx_bytes || 0);
				if (fttr.isSubGatewayRxHigh(l.onu_rx_power_dbm) || (l.onu_rx_power_dbm != null && Number(l.onu_rx_power_dbm) < -25))
					anyWarnRx = true;
			});
			var totalClients = 0;
			Object.keys(clientsByParent).forEach(function(k) {
				totalClients += ((clientsByParent[k] && clientsByParent[k].clients) || []).length;
			});

			kpiMount.replaceChildren(
				fttr.card(_('Primary OLT Gateway'), fttr.stateBadge(ctrlDet.fpga_status || 'ready'), [
					E('div', { class: 'ft-kpi' }, [(ctrlOpt.model || 'BOSA') + ' · ' + fttr.formatPower(ctrlOpt.tx_power_dbm)]),
					E('p', { class: 'ft-note ft-mono' }, [
						primaryIpOfController(ctrlDet) + ' · ' + fmtGbps(ctrlOpt.nominal_downlink_gbps) + '/' + fmtGbps(ctrlOpt.nominal_uplink_gbps) + ' Gbps'
					])
				]),
				fttr.card(_('Optical Sub-Gateways'), fttr.badge(anyWarnRx ? _('Check Optical Power') : (onlineOnus.length ? _('O5 Healthy') : _('Standby')), anyWarnRx ? 'warn' : (onlineOnus.length ? 'good' : '')), [
					E('div', { class: 'ft-kpi' }, [onlineOnus.length + ' / ' + slotsTotal]),
					fttr.meterBar(onlineOnus.length, Math.max(1, slotsTotal), onlineOnus.length ? 'good' : 'info'),
					E('p', { class: 'ft-note' }, [_('%d PON logical link(s) active').format(links.filter(function(l) { return l.carrier; }).length)])
				]),
				fttr.card(_('Aggregate Optical Flow'), fttr.badge(links.length ? _('Live') : _('Idle'), links.length ? 'info' : ''), [
					E('div', { class: 'ft-kpi' }, [fttr.formatBps(aggDsBps + aggUsBps)]),
					E('p', { class: 'ft-note ft-mono' }, ['↓ ' + fttr.formatBytes(aggTxBytes) + ' · ↑ ' + fttr.formatBytes(aggRxBytes)])
				]),
				fttr.card(_('Observed Downstream Hosts'), fttr.badge(_('FDB / Wi-Fi'), 'accent'), [
					E('div', { class: 'ft-kpi' }, [String(totalClients)]),
					E('p', { class: 'ft-note' }, [_('Snapshot: %s').format(topo.generated_at ? fttr.formatDate(topo.generated_at) : _('Live'))])
				])
			);

			/* Build 3-column SVG Graph Layout */
			var colX = [32, 372, 720];
			var ctrlW = 248, ctrlH = 128;
			var onuW = 248, onuH = 114;
			var clW = 216, clH = 58;
			var onuGap = 24, clGap = 12;

			var layoutNodes = [];
			var layoutLinks = [];

			/* Compute ONU & Client Y positions */
			var curY = 24;
			var onuItems = onuNodes.map(function(n) {
				var det = n.detail || {};
				var lnk = links.find(function(l) { return l.target === n.id; }) || {};
				var cList = (clientsByParent[n.id] && clientsByParent[n.id].clients) || [];
				var isExp = state.expandedOnus[n.id] !== false; /* default expanded! */
				var shownClients = isExp ? cList.slice(0, 8) : [];
				var clientBlockH = shownClients.length ? (shownClients.length * clH + (shownClients.length - 1) * clGap) : 0;
				var groupH = Math.max(onuH, clientBlockH);
				var onuY = curY + (groupH - onuH) / 2;
				var rx = lnk.onu_rx_power_dbm;
				var zone = fttr.opticalZone(rx);
				var health = det.registration !== 'o5_operation' ? 'offline' : (zone.tone === 'danger' ? 'danger' : (zone.tone === 'warn' ? 'warn' : 'online'));
				var accent = linkColorForRx(rx, lnk.carrier);

				var item = {
					id: n.id, kind: 'onu', x: colX[1], y: onuY, w: onuW, h: onuH,
					accent: accent, health: health, node: n, link: lnk, clients: cList, shownClients: shownClients,
					expanded: isExp,
					searchText: [n.label, det.model, det.serial_number, lnk.data_interface, 'onu ' + det.onu_id].join(' ')
				};
				layoutNodes.push(item);

				var cy = curY + (groupH - clientBlockH) / 2;
				shownClients.forEach(function(c) {
					var ip = (c.addresses && c.addresses[0]) || '';
					var cNode = {
						id: c.id, kind: 'client', x: colX[2], y: cy, w: clW, h: clH,
						accent: c.relation === 'wireless' ? '#8965e0' : '#11cdef',
						health: 'online', client: c, parentOnu: item,
						searchText: [c.hostname, c.mac, ip, c.interface, c.source].join(' ')
					};
					layoutNodes.push(cNode);
					layoutLinks.push({
						id: 'edge:' + n.id + '->' + c.id,
						kind: c.relation === 'wireless' ? 'wireless' : 'learned',
						from: item, to: cNode, color: cNode.accent
					});
					cy += clH + clGap;
				});

				curY += groupH + onuGap;
				return item;
			});

			/* Also include direct controller clients if any */
			var ctrlClients = ctrlNode ? ((clientsByParent[ctrlNode.id] && clientsByParent[ctrlNode.id].clients) || []) : [];
			ctrlClients.slice(0, 6).forEach(function(c) {
				var ip = (c.addresses && c.addresses[0]) || '';
				var cNode = {
					id: c.id, kind: 'client', x: colX[1], y: curY, w: clW, h: clH,
					accent: '#8965e0', health: 'online', client: c,
					searchText: [c.hostname, c.mac, ip, c.interface].join(' ')
				};
				layoutNodes.push(cNode);
				curY += clH + clGap;
			});

			var totalH = Math.max(ctrlH + 48, curY);
			var ctrlItem = null;
			if (ctrlNode) {
				ctrlItem = {
					id: ctrlNode.id, kind: 'controller',
					x: colX[0], y: Math.max(24, (totalH - ctrlH) / 2 - 12), w: ctrlW, h: ctrlH,
					accent: '#5e72e4', health: ctrlDet.fpga_status === 'ready' ? 'online' : 'warn',
					node: ctrlNode,
					searchText: [ctrlNode.label, ctrlDet.model, ctrlOpt.model, primaryIpOfController(ctrlDet)].join(' ')
				};
				layoutNodes.unshift(ctrlItem);

				onuItems.forEach(function(oItem) {
					layoutLinks.push({
						id: oItem.link.id || ('pon:' + oItem.id),
						kind: 'pon', from: ctrlItem, to: oItem,
						link: oItem.link, color: oItem.accent
					});
				});
			}

			/* Record bounds for Fit & Minimap */
			var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			layoutNodes.forEach(function(n) {
				if (n.x < minX) minX = n.x;
				if (n.y < minY) minY = n.y;
				if (n.x + n.w > maxX) maxX = n.x + n.w;
				if (n.y + n.h > maxY) maxY = n.y + n.h;
			});
			if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 800; maxY = 300; }
			curLayoutBounds = { minX: minX, minY: minY, maxX: maxX, maxY: maxY, nodes: layoutNodes };

			/* Render SVG Links & Nodes */
			var edgesG = fttr.svgEl('g');
			var nodesG = fttr.svgEl('g');

			layoutLinks.forEach(function(lk) {
				var x1 = lk.from.x + lk.from.w;
				var y1 = lk.from.y + lk.from.h / 2;
				var x2 = lk.to.x;
				var y2 = lk.to.y + lk.to.h / 2;
				var dx = Math.max(40, (x2 - x1) * 0.48);
				var d = 'M ' + x1 + ' ' + y1 + ' C ' + (x1 + dx) + ' ' + y1 + ', ' + (x2 - dx) + ' ' + y2 + ', ' + x2 + ' ' + y2;
				var dim = !nodeMatches(lk.to);

				var g = fttr.svgEl('g', { class: 'ft-topo-link' + (dim ? ' is-dim' : '') });
				var isSel = state.selectedKind === 'link' && state.selectedId === lk.id;

				if (lk.kind === 'pon') {
					var rawL = lk.link || {};
					g.appendChild(fttr.svgEl('path', {
						d: d, fill: 'none', stroke: lk.color,
						'stroke-width': isSel ? 4.5 : 3, 'stroke-opacity': isSel ? 1 : 0.78
					}));
					if (rawL.carrier) {
						g.appendChild(fttr.svgEl('path', {
							class: 'ft-topo-flow', d: d, fill: 'none', stroke: '#ffffff',
							'stroke-width': 1.6, 'stroke-opacity': 0.85
						}));
					}
					/* Midpoint interactive link pill */
					var mx = (x1 + x2) / 2;
					var my = (y1 + y2) / 2;
					var pillTxt = (rawL.data_interface || 'PON') + ' · ' + (rawL.onu_rx_power_dbm != null ? Number(rawL.onu_rx_power_dbm).toFixed(2) + ' dBm' : '—');
					var pillW = Math.max(108, pillTxt.length * 6.8 + 16);
					g.appendChild(fttr.svgEl('rect', {
						x: mx - pillW / 2, y: my - 11, width: pillW, height: 22, rx: 11,
						fill: 'var(--ft-surface)', stroke: lk.color, 'stroke-width': isSel ? 2 : 1.3
					}));
					g.appendChild(fttr.svgEl('text', {
						x: mx, y: my + 3.5, 'text-anchor': 'middle',
						fill: 'var(--ft-text)', 'font-size': 10.5, 'font-weight': 600, 'font-family': 'var(--ft-mono)'
					}, [pillTxt]));

					g.addEventListener('click', function(ev) {
						ev.stopPropagation();
						state.selectedKind = 'link';
						state.selectedId = lk.id;
						renderAll(data);
					});
					g.addEventListener('mousemove', function(ev) {
						var dpL = rawL.data_path || {};
						tip.show(ev, _('PON Link · %s').format(rawL.data_interface || '—'), [
							_('ONU RX: %s · TX: %s').format(fttr.formatPower(rawL.onu_rx_power_dbm), fttr.formatPower(rawL.onu_tx_power_dbm)),
							_('Live: ↓ %s · ↑ %s').format(fttr.formatBps((dpL.current_tx_kbps || 0) * 1000), fttr.formatBps((dpL.current_rx_kbps || 0) * 1000)),
							_('Click to inspect optical link details')
						]);
					});
					g.addEventListener('mouseleave', tip.hide);
				} else {
					g.appendChild(fttr.svgEl('path', {
						d: d, fill: 'none', stroke: lk.color, 'stroke-width': 1.8,
						'stroke-dasharray': lk.kind === 'wireless' ? '2 5' : '5 4',
						'stroke-opacity': 0.72
					}));
				}
				edgesG.appendChild(g);
			});

			layoutNodes.forEach(function(item) {
				var matched = nodeMatches(item);
				var isSel = state.selectedKind === (item.kind === 'client' ? 'client' : 'node') && state.selectedId === item.id;
				var g = fttr.svgEl('g', { class: 'ft-topo-node' + (matched ? '' : ' is-dim') });

				/* Card shadow / body */
				g.appendChild(fttr.svgEl('rect', {
					x: item.x, y: item.y, width: item.w, height: item.h, rx: 12,
					fill: 'var(--ft-surface)',
					stroke: isSel ? item.accent : 'var(--ft-border-2)',
					'stroke-width': isSel ? 2.4 : 1.2
				}));
				/* Left accent strip */
				g.appendChild(fttr.svgEl('rect', {
					x: item.x, y: item.y + 10, width: 4, height: item.h - 20, rx: 2,
					fill: item.accent
				}));

				if (item.kind === 'controller') {
					var ip = primaryIpOfController(ctrlDet);
					g.appendChild(fttr.svgEl('circle', { cx: item.x + item.w - 16, cy: item.y + 20, r: 5, fill: '#2dce89' }));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 26, fill: 'var(--ft-text)', 'font-size': 13.5, 'font-weight': 700 }, [trunc(ctrlNode.label || ctrlDet.model, 24)]));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 43, fill: 'var(--ft-muted)', 'font-size': 11, 'font-family': 'var(--ft-mono)' }, [_('Primary OLT · %s').format(ip)]));
					g.appendChild(fttr.svgEl('line', { x1: item.x + 14, y1: item.y + 56, x2: item.x + item.w - 14, y2: item.y + 56, stroke: 'var(--ft-border)' }));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 76, fill: 'var(--ft-muted)', 'font-size': 11 }, [_('BOSA TX (%s)').format(ctrlOpt.model || 'BOSA')]));
					g.appendChild(fttr.svgEl('text', { x: item.x + item.w - 14, y: item.y + 76, 'text-anchor': 'end', fill: '#5e72e4', 'font-size': 11.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)' }, [fttr.formatPower(ctrlOpt.tx_power_dbm)]));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 96, fill: 'var(--ft-muted)', 'font-size': 11 }, [_('Nominal PON')]));
					g.appendChild(fttr.svgEl('text', { x: item.x + item.w - 14, y: item.y + 96, 'text-anchor': 'end', fill: 'var(--ft-text)', 'font-size': 11, 'font-family': 'var(--ft-mono)' }, [fmtGbps(ctrlOpt.nominal_downlink_gbps) + ' / ' + fmtGbps(ctrlOpt.nominal_uplink_gbps) + ' G']));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 114, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-family': 'var(--ft-mono)' }, [
						_('Temp %s °C · Bias %s mA').format(
							ctrlOpt.temperature_celsius != null ? Number(ctrlOpt.temperature_celsius).toFixed(1) : '—',
							ctrlOpt.laser_bias_current_ma != null ? Number(ctrlOpt.laser_bias_current_ma).toFixed(1) : '—'
						)
					]));
				} else if (item.kind === 'onu') {
					var detO = item.node.detail || {};
					var lnkO = item.link || {};
					var dpO = lnkO.data_path || {};
					var o5 = detO.registration === 'o5_operation';
					var rxStr = fttr.formatPower(lnkO.onu_rx_power_dbm);

					g.appendChild(fttr.svgEl('circle', { cx: item.x + item.w - 16, cy: item.y + 20, r: 5, fill: o5 ? '#2dce89' : '#f5365c' }));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 25, fill: 'var(--ft-text)', 'font-size': 13.5, 'font-weight': 700 }, [trunc(item.node.label || detO.model, 22)]));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 42, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-family': 'var(--ft-mono)' }, [
						'ONU ' + detO.onu_id + ' · ' + (lnkO.data_interface || '—') + ' · ' + trunc(detO.serial_number, 14)
					]));
					g.appendChild(fttr.svgEl('line', { x1: item.x + 14, y1: item.y + 52, x2: item.x + item.w - 14, y2: item.y + 52, stroke: 'var(--ft-border)' }));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 72, fill: 'var(--ft-muted)', 'font-size': 11 }, [_('ONU RX Power')]));
					g.appendChild(fttr.svgEl('text', { x: item.x + item.w - 14, y: item.y + 72, 'text-anchor': 'end', fill: item.accent, 'font-size': 11.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)' }, [rxStr]));
					g.appendChild(fttr.svgEl('text', { x: item.x + 16, y: item.y + 92, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-family': 'var(--ft-mono)' }, [
						'↓' + fttr.formatBytes(dpO.tx_bytes) + ' · ↑' + fttr.formatBytes(dpO.rx_bytes)
					]));

					/* Expand/collapse clients pill */
					if (item.clients.length) {
						var pillG = fttr.svgEl('g', { style: 'cursor:pointer' }, [
							fttr.svgEl('rect', {
								x: item.x + item.w - 76, y: item.y + 82, width: 64, height: 20, rx: 10,
								fill: 'var(--ft-accent-soft)', stroke: 'var(--ft-accent-line)', 'stroke-width': 1
							}),
							fttr.svgEl('text', {
								x: item.x + item.w - 44, y: item.y + 95.5, 'text-anchor': 'middle',
								fill: 'var(--ft-accent)', 'font-size': 10, 'font-weight': 700
							}, [(item.expanded ? '▾ ' : '▸ ') + _('%d host').format(item.clients.length)])
						]);
						pillG.addEventListener('click', function(ev) {
							ev.stopPropagation();
							state.expandedOnus[item.id] = !item.expanded;
							renderAll(data);
						});
						g.appendChild(pillG);
					}
				} else {
					var cl = item.client || {};
					var ipC = (cl.addresses && cl.addresses[0]) || cl.mac || '—';
					g.appendChild(fttr.svgEl('text', { x: item.x + 14, y: item.y + 24, fill: 'var(--ft-text)', 'font-size': 12, 'font-weight': 600 }, [trunc(cl.hostname || ipC, 24)]));
					g.appendChild(fttr.svgEl('text', { x: item.x + 14, y: item.y + 42, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-family': 'var(--ft-mono)' }, [trunc(ipC + (cl.hostname && cl.mac ? (' · ' + cl.mac.slice(-8)) : ''), 26)]));
				}

				g.addEventListener('click', function(ev) {
					ev.stopPropagation();
					state.selectedKind = item.kind === 'client' ? 'client' : 'node';
					state.selectedId = item.id;
					renderAll(data);
				});
				if (item.kind === 'onu') {
					g.addEventListener('dblclick', function(ev) {
						ev.stopPropagation();
						var liveSub = ((status && status.sub_gateways) || []).find(function(o) { return o.serial_number === item.node.detail.serial_number; });
						if (liveSub) mib.showOnuDetails(liveSub, 'basic', platform);
					});
				}
				g.addEventListener('mousemove', function(ev) {
					if (item.kind === 'controller') {
						tip.show(ev, ctrlNode.label || ctrlDet.model, [
							_('BOSA: %s · TX %s').format(ctrlOpt.model || '—', fttr.formatPower(ctrlOpt.tx_power_dbm)),
							_('Click to inspect controller diagnostics')
						]);
					} else if (item.kind === 'onu') {
						tip.show(ev, (item.node.label || item.node.detail.model) + ' · ' + item.node.detail.serial_number, [
							_('RX: %s · EqD: %s bits').format(fttr.formatPower(item.link.onu_rx_power_dbm), fttr.text(item.link.equalization_delay_bits)),
							_('Click to inspect · Double-click for OMCI/MIB')
						]);
					} else {
						tip.show(ev, item.client.hostname || item.client.mac, [
							_('MAC: %s').format(item.client.mac || '—'),
							(item.client.addresses && item.client.addresses[0]) ? _('IP: %s').format(item.client.addresses[0]) : _('L2 FDB host')
						]);
					}
				});
				g.addEventListener('mouseleave', tip.hide);

				nodesG.appendChild(g);
			});

			vpGroup.replaceChildren(edgesG, nodesG);
			if (!state.hasAutoFit) {
				state.hasAutoFit = true;
				window.requestAnimationFrame(fitView);
			} else {
				applyTransform();
			}
			renderInspector(topo, status, clientsByParent);
		}

		/* Build Topology Toolbar */
		focusSel.addEventListener('change', function() {
			if (focusSel.value) focusNodeById(focusSel.value);
		});
		searchInp.addEventListener('input', function() {
			state.search = searchInp.value;
			if (state.lastData) renderAll(state.lastData);
		});

		var filterGroup = [['all', _('All')], ['online', _('Online')], ['attention', _('Attention')], ['offline', _('Offline')]].map(function(f) {
			var btn = E('button', {
				type: 'button',
				class: 'ft-btn-xs' + (f[0] === state.filterStatus ? ' is-on' : ''),
				click: function() {
					state.filterStatus = f[0];
					Object.keys(filterBtns).forEach(function(k) { filterBtns[k].classList.toggle('is-on', k === f[0]); });
					if (state.lastData) renderAll(state.lastData);
				}
			}, [f[1]]);
			filterBtns[f[0]] = btn;
			return btn;
		});

		minimapBtn = E('button', {
			type: 'button',
			class: 'ft-btn-xs is-on',
			click: function() {
				state.showMinimap = !state.showMinimap;
				minimapBtn.classList.toggle('is-on', state.showMinimap);
				renderMinimap();
			}
		}, [_('Minimap')]);

		inspBtn = E('button', {
			type: 'button',
			class: 'ft-btn-xs is-on',
			click: function() {
				state.showInspector = !state.showInspector;
				inspBtn.classList.toggle('is-on', state.showInspector);
				if (state.lastData) renderInspector(state.lastData.topo, state.lastData.status, state.lastData.clientsByParent);
				window.requestAnimationFrame(renderMinimap);
			}
		}, [_('Inspector')]);

		fullBtn = E('button', {
			type: 'button',
			class: 'ft-btn-xs',
			click: function() {
				state.fullscreen = !state.fullscreen;
				shellEl.classList.toggle('is-fullscreen', state.fullscreen);
				fullBtn.classList.toggle('is-on', state.fullscreen);
				fullBtn.textContent = state.fullscreen ? _('Exit Fullscreen') : _('Fullscreen');
				window.requestAnimationFrame(fitView);
			}
		}, [_('Fullscreen')]);

		var toolbarEl = E('div', { class: 'ft-topo-bar' }, [
			focusSel,
			searchInp,
			E('div', { style: 'display:inline-flex;gap:4px;flex-wrap:wrap' }, filterGroup),
			E('span', { class: 'ft-topo-sep' }),
			E('button', { type: 'button', class: 'ft-btn-xs', title: _('Zoom out'), click: function() { zoomBy(0.84); } }, ['−']),
			zoomLabel,
			E('button', { type: 'button', class: 'ft-btn-xs', title: _('Zoom in'), click: function() { zoomBy(1.18); } }, ['+']),
			E('button', { type: 'button', class: 'ft-btn-xs', click: fitView }, [_('Fit')]),
			E('span', { class: 'ft-topo-sep' }),
			minimapBtn,
			inspBtn,
			fullBtn
		]);

		bodyEl.appendChild(stageEl);
		bodyEl.appendChild(inspectorEl);
		shellEl.appendChild(toolbarEl);
		shellEl.appendChild(bodyEl);

		var liveMount = E('div', {}, [kpiMount, shellEl]);

		var initialClientsPromise = initial[2] && initial[2].snapshot_id
			? Promise.all((initial[2].nodes || []).map(function(n) {
				return fttr.api.getTopologyClients(n.id, initial[2].snapshot_id, null, 32).then(function(c) {
					return { id: n.id, res: c };
				}).catch(function() { return { id: n.id, res: { clients: [] } }; });
			})).then(function(rows) {
				var map = {};
				rows.forEach(function(r) { map[r.id] = r.res || { clients: [] }; });
				if (state.lastData) {
					state.lastData.clientsByParent = map;
					renderAll(state.lastData);
				}
			}) : null;
		void initialClientsPromise;

		return fttr.setupLivePage(
			_('FTTR Interactive Optical Topology'),
			isTyfza1
				? _('Interactive optical link map, real-time BOSA & ONU power health, learned downstream hosts, and one-click OMCI/MIB inspection on Tianyi TYFZA1.')
				: _('Interactive FTTR optical topology with pan/zoom canvas, optical link telemetry, downstream hosts, and live node inspector.'),
			liveMount,
			renderAll,
			null,
			{
				eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Optical Topology Studio') : _('FTTR · Optical Topology Studio'),
				interval: 5,
				initialData: { topo: initial[2], status: initial[3], clientsByParent: {} },
				fetcher: fetchTopologyWithClients,
				extraControls: [
					function() {
						return E('a', {
							class: 'btn cbi-button',
							href: L.url('admin', 'network', 'fttr', 'status')
						}, [_('Visual Cockpit') + ' →']);
					}
				]
			}
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
