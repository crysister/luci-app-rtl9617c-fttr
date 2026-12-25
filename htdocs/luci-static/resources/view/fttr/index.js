'use strict';
'require view';
'require fttr.common as fttr';
'require fttr.mib as mib';
'require fttr.widgets as widgets';

var MAX_SAMPLES = 36;

function truncLabel(s, maxLen) {
	s = String(s || '');
	return s.length > maxLen ? (s.slice(0, maxLen - 1) + '…') : s;
}

function clamp(v, lo, hi) {
	return Math.max(lo, Math.min(hi, v));
}

function polarXY(cx, cy, r, deg) {
	var rad = (deg * Math.PI) / 180;
	return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx, cy, r, startDeg, endDeg) {
	var span = endDeg - startDeg;
	if (Math.abs(span) < 0.4) return '';
	var s = polarXY(cx, cy, r, startDeg);
	var e = polarXY(cx, cy, r, endDeg);
	var largeArc = Math.abs(span) > 180 ? 1 : 0;
	var sweep = span >= 0 ? 1 : 0;
	return 'M ' + s.x.toFixed(2) + ' ' + s.y.toFixed(2) +
		' A ' + r + ' ' + r + ' 0 ' + largeArc + ' ' + sweep + ' ' +
		e.x.toFixed(2) + ' ' + e.y.toFixed(2);
}

function shortSource(meas) {
	if (!meas || !meas.source) return '—';
	var m = String(meas.source).match(/reg\s+([^\s]+)/i);
	if (m) return 'reg ' + m[1];
	return truncLabel(meas.source, 16);
}

function histDeltaText(hist, digits) {
	var vals = (hist || []).filter(function(v) { return v != null && isFinite(v); });
	if (vals.length < 2) return _('live');
	var d = vals[vals.length - 1] - vals[vals.length - 2];
	if (Math.abs(d) < Math.pow(10, -(digits + 1))) return _('stable');
	return (d > 0 ? '▲ +' : '▼ ') + d.toFixed(digits);
}

/* =========================================================================
 * 1. Multi-Branch Optical Power Budget & Attenuation Matrix (1–16 ONUs)
 * ========================================================================= */
function opticalZoneColor(dbm) {
	var v = fttr.parseOpticalPower(dbm);
	if (v == null) return '#94a3b8';
	if (v > -3 || v < -27) return '#f5365c';
	if (v > -8) return '#f59e0b';
	if (v < -25) return '#fb6340';
	return '#2dce89';
}

function opticalSeverityRank(o) {
	if (!o || o.state !== 'o5_operation') return 0;
	var rx = fttr.parseOpticalPower(o.optical_rx_power_dbm);
	if (rx == null) return 3;
	var z = fttr.opticalZone(rx);
	if (z.tone === 'danger') return 1;
	if (z.tone === 'warn') return 2;
	return 4;
}

function buildOpticalBudgetMatrixCard(status, platform, opts) {
	opts = opts || {};
	var filterSn = opts.filterSn || null;
	var onSelectSn = opts.onSelectSn || function() {};
	var sortMode = opts.sortMode || 'slot';
	var onSortChange = opts.onSortChange || function() {};
	var tip = opts.tip;

	var tr = (status && status.optical_transceiver) || {};
	var hw = fttr.oltHardwareMeta(platform, status);
	var onus = (status && status.sub_gateways) || [];
	var txOn = tr.tx_enabled !== false;
	var txNoEmit = fttr.isTxPowerAbnormal(tr);
	var txDbm = tr.tx_power_dbm != null && isFinite(Number(tr.tx_power_dbm)) ? Number(tr.tx_power_dbm) : null;
	var wlTx = tr.wavelength_tx_nm || 1490;
	var wlRx = tr.wavelength_rx_nm || 1310;
	var dlRate = tr.phy_rate_downlink_gbps != null ? Number(tr.phy_rate_downlink_gbps).toFixed(3) : '2.488';
	var ulRate = tr.phy_rate_uplink_gbps != null ? Number(tr.phy_rate_uplink_gbps).toFixed(3) : '1.244';
	var ctrlTitle = (platform && platform.vendor && platform.model)
		? (platform.vendor + ' ' + platform.model)
		: _('Primary OLT Controller');
	var slotsTotal = (platform && platform.onus && platform.onus.length) || (status && status.switch_ports && status.switch_ports.length) || 16;

	var minDbm = -30, maxDbm = 2, spanDbm = maxDbm - minDbm;
	function pctFor(dbm) {
		return ((clamp(Number(dbm), minDbm, maxDbm) - minDbm) / spanDbm) * 100;
	}

	/* Fleet-wide optical budget aggregations */
	var onlineCount = 0;
	var optimalCount = 0, warnCount = 0, dangerCount = 0, unreportedCount = 0;
	var rxList = [];
	var lossList = [];
	var worstLossItem = null;

	var enriched = onus.map(function(o, idx) {
		var dp = o.data_path || {};
		var rx = fttr.parseOpticalPower(o.optical_rx_power_dbm);
		var tx = fttr.parseOpticalPower(o.optical_tx_power_dbm);
		var loss = (txDbm != null && rx != null) ? (txDbm - rx) : null;
		var zone = rx != null ? fttr.opticalZone(rx)
			: { tone: '', label: (o.state === 'o5_operation' ? _('Unavailable') : _('Standby')) };
		var color = opticalZoneColor(rx);
		var model = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var iface = dp.interface || ('fttr' + ((o.onu_id != null ? Number(o.onu_id) : idx) + 1));

		if (o.state === 'o5_operation') onlineCount++;
		if (rx != null) {
			rxList.push(rx);
			if (zone.tone === 'good') optimalCount++;
			else if (zone.tone === 'warn') warnCount++;
			else if (zone.tone === 'danger') dangerCount++;
		} else if (o.state === 'o5_operation') {
			unreportedCount++;
		}
		if (loss != null) {
			lossList.push(loss);
			if (!worstLossItem || loss > worstLossItem.loss)
				worstLossItem = { loss: loss, model: model, iface: iface, rx: rx };
		}
		return {
			raw: o,
			idx: idx,
			slot: o.onu_id != null ? Number(o.onu_id) : idx,
			iface: iface,
			model: model,
			rx: rx,
			tx: tx,
			loss: loss,
			zone: zone,
			color: color,
			sev: opticalSeverityRank(o)
		};
	});

	var meanRx = rxList.length ? (rxList.reduce(function(a, b) { return a + b; }, 0) / rxList.length) : null;
	var meanLoss = lossList.length ? (lossList.reduce(function(a, b) { return a + b; }, 0) / lossList.length) : null;
	var minRx = rxList.length ? Math.min.apply(null, rxList) : null;
	var maxRx = rxList.length ? Math.max.apply(null, rxList) : null;
	var spreadDb = (rxList.length >= 2) ? (maxRx - minRx) : null;

	/* Sort lanes according to selected mode */
	var sorted = enriched.slice().sort(function(a, b) {
		if (sortMode === 'loss') {
			var la = a.loss != null ? a.loss : -999;
			var lb = b.loss != null ? b.loss : -999;
			if (lb !== la) return lb - la;
		} else if (sortMode === 'rx') {
			var ra = a.rx != null ? a.rx : 999;
			var rb = b.rx != null ? b.rx : 999;
			if (ra !== rb) return ra - rb;
		} else if (sortMode === 'health') {
			if (a.sev !== b.sev) return a.sev - b.sev;
			var ha = a.loss != null ? a.loss : -999;
			var hb = b.loss != null ? b.loss : -999;
			if (hb !== ha) return hb - ha;
		}
		return a.slot - b.slot;
	});

	/* 1. Top OLT Launch Bus + Fleet Budget Summary KPI Strip */
	var oltBox = E('div', { class: 'ft-ob-olt' + ((!txOn || txNoEmit) ? ' is-off' : '') }, [
		E('div', { class: 'ft-ob-olt-head' }, [
			E('span', { class: 'ft-ob-led' + (txOn && !txNoEmit ? ' is-on' : ' is-off') }),
			E('strong', { class: 'ft-ob-olt-title' }, [truncLabel(ctrlTitle, 24)]),
			hw.label ? E('span', { class: 'ft-ob-chip' }, [hw.label]) : null,
			E('span', { class: 'ft-ob-chip' }, ['BOSA ' + (tr.model || '—')]),
			E('span', { class: 'ft-ob-chip is-accent' }, ['1:' + slotsTotal + ' PLC'])
		]),
		E('div', { class: 'ft-ob-olt-meta' }, [
			E('span', { class: 'ft-ob-tx-pill' }, [
				E('span', { class: 'ft-ob-tx-lbl' }, ['OLT TX']),
				E('strong', { class: 'ft-mono' }, [fttr.formatPower(txDbm)])
			]),
			E('span', { class: 'ft-mono ft-ob-wl' }, [
				'↓ ' + wlTx + ' nm (' + dlRate + 'G) · ↑ ' + wlRx + ' nm (' + ulRate + 'G)'
			])
		])
	]);
	oltBox.addEventListener('mousemove', function(ev) {
		tip.show(ev, ctrlTitle + ' · ' + (tr.model || 'BOSA'), [
			_('Transmit power: %s').format(fttr.formatPower(txDbm)),
			_('Temperature: %s °C · Vcc: %s V').format(
				tr.temperature_celsius != null ? Number(tr.temperature_celsius).toFixed(1) : '—',
				tr.vcc_voltage != null ? Number(tr.vcc_voltage).toFixed(3) : '—'
			),
			_('Laser bias: %s mA · Calibrated: %s').format(
				tr.laser_bias_current_ma != null ? Number(tr.laser_bias_current_ma).toFixed(1) : '—',
				tr.calibration_applied ? _('Yes') : _('No')
			)
		]);
	});
	oltBox.addEventListener('mouseleave', tip.hide);

	/* KPI 3 adapts cleanly: Fleet Balance Spread Δ for >=2 ONUs, Safety Margin for 1 ONU */
	var spreadTitle, spreadVal, spreadSub, spreadTone = '';
	if (spreadDb != null) {
		spreadTitle = _('Fleet Balance Δ');
		spreadVal = 'Δ ' + spreadDb.toFixed(2) + ' dB';
		spreadSub = minRx.toFixed(1) + ' ~ ' + maxRx.toFixed(1) + ' dBm';
		spreadTone = spreadDb <= 4 ? 'good' : (spreadDb <= 7 ? 'warn' : 'danger');
	} else if (rxList.length === 1) {
		var singleRx = rxList[0];
		spreadTitle = _('Window Margin');
		if (singleRx >= -25 && singleRx <= -8) {
			var toFloor = singleRx - (-25);
			var toCeil = (-8) - singleRx;
			spreadVal = '+' + Math.min(toFloor, toCeil).toFixed(2) + ' dB';
			spreadSub = _('Floor +%s / Ceil +%s').format(toFloor.toFixed(1), toCeil.toFixed(1));
			spreadTone = 'good';
		} else if (singleRx > -8) {
			spreadVal = '+' + (singleRx - (-8)).toFixed(2) + ' dB';
			spreadSub = singleRx > -3 ? _('Overload > -3 dBm') : _('Above -8 dBm window');
			spreadTone = singleRx > -3 ? 'danger' : 'warn';
		} else {
			spreadVal = (singleRx - (-25)).toFixed(2) + ' dB';
			spreadSub = _('Below -25 dBm floor');
			spreadTone = singleRx < -27 ? 'danger' : 'warn';
		}
	} else {
		spreadTitle = _('Fleet Balance Δ');
		spreadVal = '—';
		spreadSub = _('Waiting for ONUs');
	}

	function kpiCell(label, val, sub, tone) {
		return E('div', { class: 'ft-ob-kpi' + (tone ? (' is-' + tone) : '') }, [
			E('div', { class: 'ft-ob-kpi-lbl' }, [label]),
			E('div', { class: 'ft-ob-kpi-val' }, [val]),
			E('div', { class: 'ft-ob-kpi-sub' }, [sub])
		]);
	}

	var worstLossTone = !worstLossItem ? ''
		: (worstLossItem.loss > 24 ? 'danger' : (worstLossItem.loss > 20 || worstLossItem.rx > -8 ? 'warn' : 'good'));

	var kpiStrip = E('div', { class: 'ft-ob-kpis' }, [
		kpiCell(
			_('Optical Window Split'),
			onlineCount + ' / ' + slotsTotal + ' O5',
			unreportedCount > 0
				? _('%d optimal · %d warn · %d alert · %d N/A').format(optimalCount, warnCount, dangerCount, unreportedCount)
				: _('%d optimal · %d warn · %d alert').format(optimalCount, warnCount, dangerCount),
			dangerCount ? 'danger' : (warnCount ? 'warn' : (optimalCount ? 'good' : ''))
		),
		kpiCell(
			_('Peak Attenuation'),
			worstLossItem ? (worstLossItem.loss.toFixed(2) + ' dB') : '—',
			worstLossItem ? (truncLabel(worstLossItem.model, 12) + ' · ' + worstLossItem.iface) : _('No active links'),
			worstLossTone
		),
		kpiCell(spreadTitle, spreadVal, spreadSub, spreadTone),
		kpiCell(
			_('Mean RX / Loss'),
			meanRx != null ? (meanRx.toFixed(2) + ' dBm') : '—',
			meanLoss != null ? (_('Avg loss %s dB').format(meanLoss.toFixed(2))) : _('Optical Idle'),
			meanRx != null ? fttr.opticalZone(meanRx).tone : ''
		)
	]);

	var headerStrip = E('div', { class: 'ft-ob-header' }, [oltBox, kpiStrip]);

	/* 2. Interactive Sort Controls + Precision Legend Toolbar */
	var sortDefs = [
		['slot', _('Slot')],
		['loss', _('Loss ↓')],
		['rx', _('Weakest RX')],
		['health', _('Alerts First')]
	];
	var sortGroup = E('div', { class: 'ft-ob-sort' }, [
		E('span', { class: 'ft-ob-sort-lbl' }, [_('Sort lanes:')])
	].concat(sortDefs.map(function(sd) {
		return E('button', {
			type: 'button',
			class: 'ft-ob-sort-btn' + (sortMode === sd[0] ? ' is-active' : ''),
			click: function() { onSortChange(sd[0]); }
		}, [sd[1]]);
	})));

	var legend = E('div', { class: 'ft-ob-legend' }, [
		E('span', { class: 'ft-ob-leg-item' }, [
			E('span', { class: 'ft-ob-sw-line' }),
			'OLT TX (1490)'
		]),
		E('span', { class: 'ft-ob-leg-item' }, [
			E('span', { class: 'ft-ob-sw-span' }),
			_('Link Loss')
		]),
		E('span', { class: 'ft-ob-leg-item' }, [
			E('span', { class: 'ft-ob-sw-dot' }),
			_('ONU RX')
		]),
		E('span', { class: 'ft-ob-leg-item' }, [
			E('span', { class: 'ft-ob-sw-dia' }),
			'ONU TX (1310)'
		]),
		E('a', {
			class: 'btn cbi-button ft-btn-xs',
			href: L.url('admin', 'network', 'fttr', 'hardware') + '#optical'
		}, [_('BOSA Telemetry & FEC')])
	]);

	var toolbar = E('div', { class: 'ft-ob-toolbar' }, [sortGroup, legend]);

	/* 3. Calibrated Shared G.984 Ruler Header (-30 ~ +2 dBm) */
	var zoneBands = [
		{ from: -30, to: -27, color: '#f5365c', cls: 'is-los' },
		{ from: -27, to: -25, color: '#fb6340', cls: 'is-low' },
		{ from: -25, to: -8, color: '#2dce89', cls: 'is-opt', label: _('G.984 Optimal (-25 ~ -8 dBm)') },
		{ from: -8, to: -3, color: '#f59e0b', cls: 'is-high' },
		{ from: -3, to: 2, color: '#f5365c', cls: 'is-ovl' }
	];
	var tickVals = [-30, -25, -20, -15, -8, -3, 2];
	var boundaryVals = [-27, -25, -8, -3];
	var txPct = txDbm != null ? pctFor(txDbm) : null;

	var rulerZoneNodes = zoneBands.map(function(z) {
		var l = pctFor(z.from), r = pctFor(z.to);
		return E('div', {
			class: 'ft-ob-zband ' + z.cls,
			style: 'left:' + l.toFixed(3) + '%;width:' + (r - l).toFixed(3) + '%'
		}, z.label ? [E('span', { class: 'ft-ob-zband-lbl' }, [z.label])] : []);
	});

	var rulerTickNodes = tickVals.map(function(tk) {
		var p = pctFor(tk);
		var alignCls = tk === -30 ? ' is-start' : (tk === 2 ? ' is-end' : '');
		return E('span', {
			class: 'ft-ob-tick' + alignCls,
			style: 'left:' + p.toFixed(3) + '%'
		}, [tk > 0 ? ('+' + tk) : String(tk)]);
	});

	var rulerTrackChildren = [
		E('div', { class: 'ft-ob-zstrip' }, rulerZoneNodes),
		E('div', { class: 'ft-ob-ticks' }, rulerTickNodes)
	];
	if (txPct != null) {
		rulerTrackChildren.push(
			E('div', {
				class: 'ft-ob-tx-flag',
				style: 'left:' + clamp(txPct, 8, 92).toFixed(3) + '%'
			}, ['TX ' + txDbm.toFixed(2)]),
			E('div', {
				class: 'ft-ob-tx-caret',
				style: 'left:' + txPct.toFixed(3) + '%'
			})
		);
	}

	var rulerRow = E('div', { class: 'ft-ob-ruler-row' }, [
		E('div', { class: 'ft-ob-col-id' }, [
			E('span', {}, [_('Sub-Gateway / Slot')]),
			E('span', { class: 'ft-ob-count-pill' }, [String(sorted.length)])
		]),
		E('div', { class: 'ft-ob-col-axis' }, [
			E('div', { class: 'ft-ob-axis-inner' }, rulerTrackChildren)
		]),
		E('div', { class: 'ft-ob-col-metrics' }, [_('RX · Loss · ↑TX · EqD')])
	]);

	/* 4. Multi-ONU Calibrated Dumbbell Attenuation Lanes */
	function buildTrackBackdrop() {
		var nodes = [
			E('div', {
				class: 'ft-ob-bg-band is-los',
				style: 'left:0%;width:' + pctFor(-27).toFixed(3) + '%'
			}),
			E('div', {
				class: 'ft-ob-bg-band is-opt',
				style: 'left:' + pctFor(-25).toFixed(3) + '%;width:' + (pctFor(-8) - pctFor(-25)).toFixed(3) + '%'
			}),
			E('div', {
				class: 'ft-ob-bg-band is-ovl',
				style: 'left:' + pctFor(-3).toFixed(3) + '%;width:' + (100 - pctFor(-3)).toFixed(3) + '%'
			})
		];
		boundaryVals.forEach(function(bv) {
			nodes.push(E('div', {
				class: 'ft-ob-vguide',
				style: 'left:' + pctFor(bv).toFixed(3) + '%'
			}));
		});
		if (txPct != null) {
			nodes.push(E('div', {
				class: 'ft-ob-tx-ref',
				style: 'left:' + txPct.toFixed(3) + '%'
			}));
		}
		nodes.push(E('div', { class: 'ft-ob-rail' }));
		return nodes;
	}

	var laneNodes;
	if (!sorted.length) {
		laneNodes = [
			E('div', { class: 'ft-ob-lane is-empty' }, [
				E('div', { class: 'ft-ob-id' }, [
					E('div', { class: 'ft-ob-id-top' }, [
						E('span', { class: 'ft-ob-slot-tag' }, ['—']),
						E('span', { style: 'color:var(--ft-muted);font-weight:600' }, [_('No Online Optical Sub-Gateway')])
					]),
					E('div', { class: 'ft-ob-id-sub' }, [_('Waiting for ONU O5 ranging…')])
				]),
				E('div', { class: 'ft-ob-track-wrap' }, [
					E('div', { class: 'ft-ob-track' }, buildTrackBackdrop())
				]),
				E('div', { class: 'ft-ob-metrics' }, [
					E('span', { class: 'ft-note', style: 'margin:0' }, [_('Standby')])
				])
			])
		];
	} else {
		laneNodes = sorted.map(function(item) {
			var o = item.raw;
			var dp = o.data_path || {};
			var isSel = Boolean(filterSn && filterSn === o.serial_number);
			var isDim = Boolean(filterSn && filterSn !== o.serial_number);
			var isO5 = o.state === 'o5_operation';

			var trackChildren = buildTrackBackdrop();
			var rxPct = item.rx != null ? pctFor(item.rx) : null;
			var onuTxPct = item.tx != null ? pctFor(item.tx) : null;

			/* Attenuation Span Bar (OLT TX → ONU RX) */
			if (txPct != null && rxPct != null) {
				var loPct = Math.min(txPct, rxPct);
				var hiPct = Math.max(txPct, rxPct);
				var spanW = hiPct - loPct;
				var gradDir = rxPct <= txPct
					? ('linear-gradient(90deg, ' + item.color + 'cc 0%, #5e72e4cc 100%)')
					: ('linear-gradient(90deg, #5e72e4cc 0%, ' + item.color + 'cc 100%)');

				if (spanW > 0.4) {
					trackChildren.push(E('div', {
						class: 'ft-ob-span',
						style: 'left:' + loPct.toFixed(3) + '%;width:' + spanW.toFixed(3) + '%;background:' + gradDir + ';border-color:' + item.color
					}));
				}

				/* Place attenuation delta tag neatly without colliding with TX/RX markers */
				var lossLabel = (item.loss >= 0 ? '−' : '+') + Math.abs(item.loss).toFixed(2) + ' dB';
				var tagStyle;
				if (spanW >= 15) {
					tagStyle = 'left:' + ((loPct + hiPct) / 2).toFixed(3) + '%;transform:translateX(-50%)';
				} else if (loPct > 22) {
					tagStyle = 'left:' + Math.max(2, loPct - 2.2).toFixed(3) + '%;transform:translateX(-100%)';
				} else {
					tagStyle = 'left:' + Math.min(98, hiPct + 2.2).toFixed(3) + '%';
				}
				trackChildren.push(E('span', {
					class: 'ft-ob-loss-tag',
					style: tagStyle
				}, [lossLabel]));
			}

			/* ONU Upstream 1310nm TX Diamond */
			if (onuTxPct != null) {
				var nearRx = rxPct != null && Math.abs(onuTxPct - rxPct) < 2.6;
				trackChildren.push(E('span', {
					class: 'ft-ob-dia' + (nearRx ? ' is-lifted' : ''),
					style: 'left:' + onuTxPct.toFixed(3) + '%'
				}));
			}

			/* ONU Downstream 1490nm RX Pin */
			if (rxPct != null) {
				trackChildren.push(E('span', {
					class: 'ft-ob-pin' + (isSel ? ' is-focus' : ''),
					style: 'left:' + rxPct.toFixed(3) + '%;background:' + item.color + ';box-shadow:0 0 0 3px ' + item.color + '33'
				}));
			}

			var mibBtn = E('button', {
				type: 'button',
				class: 'ft-ob-mib-btn',
				title: _('Inspect OMCI / MIB'),
				click: function(ev) {
					ev.stopPropagation();
					mib.showOnuDetails(o, 'basic', platform);
				}
			}, ['MIB']);

			var eqdStr = o.equalization_delay_bits != null ? ('EqD ' + o.equalization_delay_bits + 'b') : 'EqD —';
			var gemVlan = [];
			if (dp.olt_channel_gem != null) gemVlan.push('G' + dp.olt_channel_gem);
			if (dp.vlan_id != null) gemVlan.push('V' + dp.vlan_id);

			var laneCls = 'ft-ob-lane' +
				(isSel ? ' is-active' : '') +
				(isDim ? ' is-dim' : '') +
				(item.zone.tone === 'danger' ? ' is-danger' : (item.zone.tone === 'warn' ? ' is-warn' : ''));

			var lane = E('div', {
				class: laneCls,
				click: function() { onSelectSn(o.serial_number); },
				dblclick: function() { mib.showOnuDetails(o, 'basic', platform); }
			}, [
				E('div', { class: 'ft-ob-id' }, [
					E('div', { class: 'ft-ob-id-top' }, [
						E('span', {
							class: 'ft-ob-slot-tag',
							style: 'border-color:' + item.color + '66;color:' + item.color
						}, [item.iface]),
						E('strong', { class: 'ft-ob-model' }, [truncLabel(item.model, 14)]),
						!isO5 ? fttr.stateBadge(o.state) : null
					]),
					E('div', { class: 'ft-ob-id-sub' }, [
						E('span', { class: 'ft-mono' }, [truncLabel(o.serial_number, 18)]),
						gemVlan.length ? E('span', { class: 'ft-ob-sub-sep' }, ['· ' + gemVlan.join(' ')]) : null
					])
				]),
				E('div', { class: 'ft-ob-track-wrap' }, [
					E('div', { class: 'ft-ob-track' }, trackChildren)
				]),
				E('div', { class: 'ft-ob-metrics' }, [
					E('div', { class: 'ft-ob-met-top' }, [
						E('strong', { class: 'ft-mono', style: 'color:' + item.color }, [fttr.formatPower(item.rx)]),
						E('span', { class: 'ft-ob-loss-pill' }, [
							item.loss != null ? (_('Loss %s dB').format(item.loss.toFixed(2))) : '—'
						])
					]),
					E('div', { class: 'ft-ob-met-sub' }, [
						E('span', { class: 'ft-mono', style: 'color:#8965e0' }, ['↑ ' + fttr.formatPower(item.tx)]),
						E('span', { class: 'ft-mono' }, [eqdStr]),
						mibBtn
					])
				])
			]);

			lane.addEventListener('mousemove', function(ev) {
				var marginLine;
				if (item.rx != null) {
					var toFloor = item.rx - (-25);
					var toHigh = (-8) - item.rx;
					marginLine = _('Margin to -25 dBm floor: %s dB · to -8 dBm ceiling: %s dB').format(
						(toFloor >= 0 ? '+' : '') + toFloor.toFixed(2),
						(toHigh >= 0 ? '+' : '') + toHigh.toFixed(2)
					);
				} else {
					marginLine = _('Optical RX unavailable');
				}
				tip.show(ev, item.model + ' · ' + item.iface + ' (' + o.serial_number + ')', [
					_('ONU RX: %s (%s) · ONU TX: %s').format(fttr.formatPower(item.rx), item.zone.label, fttr.formatPower(item.tx)),
					_('Link loss: %s · EqD: %s bits').format(item.loss != null ? (item.loss.toFixed(2) + ' dB') : '—', fttr.text(o.equalization_delay_bits)),
					marginLine,
					_('Click to cross-filter · Double-click for OMCI/MIB')
				]);
			});
			lane.addEventListener('mouseleave', tip.hide);
			return lane;
		});
	}

	var board = E('div', { class: 'ft-ob-board' }, [
		rulerRow,
		E('div', { class: 'ft-ob-lanes' }, laneNodes)
	]);

	/* Compact 16-Slot Optical Port LED Rail (replaces redundant polar/4x4 card) */
	var swPorts = (status && status.switch_ports) || [];
	var slotCap = Math.min(16, Math.max(swPorts.length, slotsTotal));
	var bySlot = {};
	var byIface = {};
	enriched.forEach(function(it) {
		bySlot[it.slot] = it;
		byIface[it.iface] = it;
	});
	var slotPills = [];
	for (var sp = 0; sp < slotCap; sp++) {
		(function(sIdx) {
			var ifName = 'fttr' + (sIdx + 1);
			var sw = swPorts[sIdx] || { interface: ifName, carrier: false };
			var it = byIface[sw.interface || ifName] || bySlot[sIdx] || null;
			var isUp = Boolean(it && it.raw.state === 'o5_operation') || Boolean(sw.carrier);
			var toneCls = !it ? (isUp ? ' is-up' : '')
				: (it.zone.tone === 'danger' ? ' is-danger' : (it.zone.tone === 'warn' ? ' is-warn' : (isUp ? ' is-up' : '')));
			var selCls = (it && filterSn && filterSn === it.raw.serial_number) ? ' is-active' : '';
			var pill = E('button', {
				type: 'button',
				class: 'ft-ob-slot-led' + toneCls + selCls,
				disabled: !it ? '' : null,
				click: it ? function() { onSelectSn(it.raw.serial_number); } : null,
				dblclick: it ? function() { mib.showOnuDetails(it.raw, 'basic', platform); } : null
			}, [
				E('span', { class: 'ft-ob-slot-dot' }),
				String(sIdx + 1)
			]);
			pill.addEventListener('mousemove', function(ev) {
				if (it) {
					tip.show(ev, (sw.interface || ifName) + ' · ' + it.model, [
						_('ONU RX: %s (%s) · ONU TX: %s').format(fttr.formatPower(it.rx), it.zone.label, fttr.formatPower(it.tx)),
						_('Link loss: %s · EqD: %s bits').format(it.loss != null ? (it.loss.toFixed(2) + ' dB') : '—', fttr.text(it.raw.equalization_delay_bits)),
						_('Click to cross-filter · Double-click for OMCI/MIB')
					]);
				} else {
					tip.show(ev, (sw.interface || ifName) + ' · ' + _('Standby Slot'), [
						_('No optical sub-gateway currently bound to this PON slot.')
					]);
				}
			});
			pill.addEventListener('mouseleave', tip.hide);
			slotPills.push(pill);
		})(sp);
	}
	var slotRail = E('div', { class: 'ft-ob-slot-rail' }, [
		E('span', { class: 'ft-ob-slot-rail-lbl' }, [_('%d-Slot PON').format(slotCap)]),
		E('div', { class: 'ft-ob-slot-rail-items' }, slotPills),
		E('span', { class: 'ft-ob-slot-rail-hint' }, [
			_('Click slot or lane to cross-filter · Double-click for OMCI/MIB')
		])
	]);

	var anyOverloadOrWeak = dangerCount > 0;
	var anyWarn = warnCount > 0;
	var badgeText = !txOn ? _('Laser OFF')
		: (txNoEmit ? _('No Laser Emission')
			: (anyOverloadOrWeak ? _('%d Optical Alert').format(dangerCount)
				: (anyWarn ? _('High RX Advisory') : _('%d / %d Links Optimal').format(optimalCount, Math.max(onlineCount, onus.length)))));
	var badgeTone = !txOn || txNoEmit || anyOverloadOrWeak ? 'danger' : (anyWarn ? 'warn' : (onlineCount ? 'good' : ''));

	return fttr.card(
		_('Multi-Branch Optical Power Budget & Attenuation Matrix'),
		fttr.badge(badgeText, badgeTone),
		[
			headerStrip,
			toolbar,
			board,
			slotRail
		]
	);
}

/* =========================================================================
 * 2. BOSA Laser Precision Arc Dial Cluster (4 Semi-Circular Gauges)
 * ========================================================================= */
function buildArcDial(cfg, tip) {
	var W = 180, H = 112, cx = 90, cy = 84, R = 56;
	var startDeg = 165, endDeg = 375, totalDeg = endDeg - startDeg;
	var val = (cfg.val != null && isFinite(cfg.val)) ? Number(cfg.val) : null;
	var frac = val != null ? clamp((val - cfg.min) / Math.max(0.0001, cfg.max - cfg.min), 0, 1) : 0;
	var valDeg = startDeg + frac * totalDeg;

	var svg = fttr.svgEl('svg', { class: 'ft-dial-svg', viewBox: '0 0 ' + W + ' ' + H });

	/* Outer thin safety zone bands */
	(cfg.bands || []).forEach(function(b) {
		var a1 = startDeg + clamp((b.from - cfg.min) / (cfg.max - cfg.min), 0, 1) * totalDeg;
		var a2 = startDeg + clamp((b.to - cfg.min) / (cfg.max - cfg.min), 0, 1) * totalDeg;
		var d = describeArc(cx, cy, R + 9, a1, a2);
		if (d) svg.appendChild(fttr.svgEl('path', {
			d: d, fill: 'none', stroke: b.color, 'stroke-width': 3.5, 'stroke-opacity': 0.45, 'stroke-linecap': 'round'
		}));
	});

	/* Main gauge track */
	svg.appendChild(fttr.svgEl('path', {
		d: describeArc(cx, cy, R, startDeg, endDeg),
		fill: 'none', stroke: 'var(--ft-border)', 'stroke-width': 11, 'stroke-linecap': 'round'
	}));

	/* Active glowing value sweep */
	if (val != null) {
		var activeD = describeArc(cx, cy, R, startDeg, Math.max(startDeg + 1, valDeg));
		if (activeD) svg.appendChild(fttr.svgEl('path', {
			d: activeD, fill: 'none', stroke: cfg.color, 'stroke-width': 11, 'stroke-linecap': 'round'
		}));
		var tipPt = polarXY(cx, cy, R, valDeg);
		svg.appendChild(fttr.svgEl('circle', {
			cx: tipPt.x, cy: tipPt.y, r: 5.5, fill: cfg.color, stroke: '#fff', 'stroke-width': 2
		}));
	}

	/* Center readout & unit */
	svg.appendChild(fttr.svgEl('text', {
		x: cx, y: cy - 8, 'text-anchor': 'middle',
		fill: 'var(--ft-text)', 'font-size': 16.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
	}, [cfg.display]));
	svg.appendChild(fttr.svgEl('text', {
		x: cx, y: cy + 10, 'text-anchor': 'middle',
		fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-weight': 600
	}, [cfg.label]));

	/* Min / Max corner ticks */
	svg.appendChild(fttr.svgEl('text', {
		x: 24, y: H - 2, 'text-anchor': 'middle', fill: 'var(--ft-muted)', 'font-size': 9.5, 'font-family': 'var(--ft-mono)'
	}, [cfg.minLabel]));
	svg.appendChild(fttr.svgEl('text', {
		x: W - 24, y: H - 2, 'text-anchor': 'middle', fill: 'var(--ft-muted)', 'font-size': 9.5, 'font-family': 'var(--ft-mono)'
	}, [cfg.maxLabel]));

	var tile = E('div', { class: 'ft-dial-tile' }, [
		svg,
		E('div', { class: 'ft-dial-meta' }, [
			E('span', {}, [cfg.provenance]),
			E('span', { style: 'color:' + cfg.color + ';font-weight:600' }, [cfg.delta])
		])
	]);
	tile.addEventListener('mousemove', function(ev) {
		tip.show(ev, cfg.label + ' · ' + cfg.display, cfg.tipLines);
	});
	tile.addEventListener('mouseleave', tip.hide);
	return tile;
}

function buildBosaDialsCard(tr, ddmiHist, tip) {
	tr = tr || {};
	var meas = tr.measurements || {};
	var temp = tr.temperature_celsius != null ? Number(tr.temperature_celsius) : null;
	var tx = tr.tx_power_dbm != null ? Number(tr.tx_power_dbm) : null;
	var bias = tr.laser_bias_current_ma != null ? Number(tr.laser_bias_current_ma) : null;
	var vcc = tr.vcc_voltage != null ? Number(tr.vcc_voltage) : null;

	var tempCol = temp != null && temp >= 70 ? '#f5365c' : (temp != null && temp >= 58 ? '#fb6340' : '#2dce89');
	var txNoEmit = fttr.isTxPowerAbnormal(tr);
	var txCol = txNoEmit ? '#f5365c' : (tx != null && (tx < -6 || tx > 4) ? '#fb6340' : '#5e72e4');
	var biasCol = (txNoEmit && bias != null && bias < 1) ? '#f5365c' : (bias != null && bias >= 65 ? '#fb6340' : '#8965e0');
	var vccCol = vcc != null && (vcc < 3.13 || vcc > 3.47) ? '#fb6340' : '#11cdef';

	var dials = [
		{
			label: _('BOSA Temp'),
			val: temp, min: 0, max: 85, minLabel: '0°', maxLabel: '85°',
			display: temp != null ? (temp.toFixed(1) + ' °C') : '—',
			color: tempCol,
			provenance: shortSource(meas.temperature_celsius),
			delta: histDeltaText(ddmiHist.temp, 1),
			bands: [
				{ from: 0, to: 58, color: '#2dce89' },
				{ from: 58, to: 70, color: '#fb6340' },
				{ from: 70, to: 85, color: '#f5365c' }
			],
			tipLines: [
				_('Source: %s').format((meas.temperature_celsius && meas.temperature_celsius.source) || 'BOSA DDMI'),
				_('Raw register: %s').format((meas.temperature_celsius && meas.temperature_celsius.raw) || '—'),
				_('Operating envelope: < 58 °C optimal, > 70 °C warning')
			]
		},
		{
			label: _('OLT TX Power'),
			val: tx, min: -10, max: 6, minLabel: '-10', maxLabel: '+6',
			display: tx != null ? (tx.toFixed(2) + ' dBm') : '—',
			color: txCol,
			provenance: shortSource(meas.tx_power_dbm),
			delta: histDeltaText(ddmiHist.tx, 2),
			bands: [
				{ from: -10, to: -6, color: '#fb6340' },
				{ from: -6, to: 3, color: '#2dce89' },
				{ from: 3, to: 6, color: '#f5365c' }
			],
			tipLines: [
				_('Source: %s').format((meas.tx_power_dbm && meas.tx_power_dbm.source) || 'BOSA DDMI'),
				_('Raw register: %s').format((meas.tx_power_dbm && meas.tx_power_dbm.raw) || '—'),
				_('Nominal GPON OLT launch corridor: -6 ~ +3 dBm')
			]
		},
		{
			label: _('Laser Bias'),
			val: bias, min: 0, max: 80, minLabel: '0mA', maxLabel: '80',
			display: bias != null ? (bias.toFixed(1) + ' mA') : '—',
			color: biasCol,
			provenance: shortSource(meas.laser_bias_current_ma),
			delta: histDeltaText(ddmiHist.bias, 1),
			bands: [
				{ from: 0, to: 55, color: '#2dce89' },
				{ from: 55, to: 70, color: '#fb6340' },
				{ from: 70, to: 80, color: '#f5365c' }
			],
			tipLines: [
				_('Source: %s').format((meas.laser_bias_current_ma && meas.laser_bias_current_ma.source) || 'BOSA DDMI'),
				_('Raw register: %s').format((meas.laser_bias_current_ma && meas.laser_bias_current_ma.raw) || '—'),
				_('Tracks laser diode drive current & aging trend')
			]
		},
		{
			label: _('Supply Vcc'),
			val: vcc, min: 2.95, max: 3.65, minLabel: '2.95V', maxLabel: '3.65V',
			display: vcc != null ? (vcc.toFixed(3) + ' V') : '—',
			color: vccCol,
			provenance: shortSource(meas.vcc_voltage),
			delta: histDeltaText(ddmiHist.vcc, 3),
			bands: [
				{ from: 2.95, to: 3.13, color: '#fb6340' },
				{ from: 3.13, to: 3.47, color: '#2dce89' },
				{ from: 3.47, to: 3.65, color: '#fb6340' }
			],
			tipLines: [
				_('Source: %s').format((meas.vcc_voltage && meas.vcc_voltage.source) || 'BOSA DDMI'),
				_('Raw register: %s').format((meas.vcc_voltage && meas.vcc_voltage.raw) || '—'),
				_('3.30 V ±5% regulated rail (3.135 ~ 3.465 V)')
			]
		}
	];

	var calSha = tr.calibration_sha256 ? String(tr.calibration_sha256).slice(0, 12) + '…' : '—';
	var calSeal = E('div', { class: 'ft-cal-seal' }, [
		E('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
			fttr.badge(tr.calibration_applied ? _('Calibration Verified') : _('Uncalibrated'), tr.calibration_applied ? 'good' : 'warn'),
			E('span', { class: 'ft-mono', style: 'color:var(--ft-muted)' }, [calSha])
		]),
		E('a', {
			class: 'ft-btn-xs',
			href: L.url('admin', 'network', 'fttr', 'hardware') + '#calibration'
		}, [_('Calibration') + ' →'])
	]);

	return fttr.card(
		_('BOSA Laser Precision Dial Cluster'),
		txNoEmit
			? fttr.badge((tr.model || 'BOSA') + ' · ' + _('No Laser Emission'), 'danger')
			: fttr.badge(tr.model || 'BOSA DDMI', 'info'),
		[
			E('div', { class: 'ft-dial-grid' }, dials.map(function(d) { return buildArcDial(d, tip); })),
			calSeal
		]
	);
}

/* =========================================================================
 * 3. Mirror-Axis Bidirectional Rate Equalizer & Cumulative Ratio Spectrum
 * ========================================================================= */
function buildMirrorEqualizerCard(samples, onus, filterSn, onSelectSn, tip) {
	var W = 640, H = 204;
	var padL = 56, padR = 14, padT = 16, padB = 22;
	var midY = Math.round((padT + (H - padB)) / 2);
	var halfH = midY - padT - 4;
	var plotW = W - padL - padR;

	var list = samples || [];
	var maxBps = 10000;
	list.forEach(function(s) {
		var ds = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].dsBps) || 0) : s.dsBps;
		var us = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].usBps) || 0) : s.usBps;
		if (ds > maxBps) maxBps = ds;
		if (us > maxBps) maxBps = us;
	});
	maxBps = maxBps * 1.15;

	var svg = fttr.svgEl('svg', { class: 'ft-eq-svg', viewBox: '0 0 ' + W + ' ' + H });
	var defs = fttr.svgEl('defs', {}, [
		fttr.svgEl('linearGradient', { id: 'ft-eq-ds', x1: '0', y1: '1', x2: '0', y2: '0' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#2dce89', 'stop-opacity': '0.55' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#10b981', 'stop-opacity': '0.98' })
		]),
		fttr.svgEl('linearGradient', { id: 'ft-eq-us', x1: '0', y1: '0', x2: '0', y2: '1' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#5e72e4', 'stop-opacity': '0.55' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#8965e0', 'stop-opacity': '0.98' })
		])
	]);
	svg.appendChild(defs);

	/* Horizontal mirror guide lines */
	[
		{ y: padT, lbl: '↓ ' + fttr.formatBps(maxBps) },
		{ y: padT + halfH / 2, lbl: fttr.formatBps(maxBps / 2) },
		{ y: midY, lbl: '0', solid: true },
		{ y: midY + halfH / 2, lbl: fttr.formatBps(maxBps / 2) },
		{ y: midY + halfH, lbl: '↑ ' + fttr.formatBps(maxBps) }
	].forEach(function(g) {
		svg.appendChild(fttr.svgEl('line', {
			x1: padL, y1: g.y, x2: W - padR, y2: g.y,
			stroke: g.solid ? 'var(--ft-border-2)' : 'var(--ft-border)',
			'stroke-dasharray': g.solid ? 'none' : '3,3',
			'stroke-width': g.solid ? 1.4 : 1
		}));
		svg.appendChild(fttr.svgEl('text', {
			x: padL - 6, y: g.y + 3.5, 'text-anchor': 'end',
			fill: 'var(--ft-muted)', 'font-size': 9.5, 'font-family': 'var(--ft-mono)'
		}, [g.lbl]));
	});

	/* 36 fixed-slot mirrored spectrum bars (right-aligned so stream scrolls left cleanly) */
	var slotW = plotW / MAX_SAMPLES;
	var barW = Math.max(4, slotW - 3.5);
	var startSlot = MAX_SAMPLES - list.length;

	for (var i = 0; i < MAX_SAMPLES; i++) {
		var x = padL + i * slotW + (slotW - barW) / 2;
		var idx = i - startSlot;
		if (idx < 0) {
			svg.appendChild(fttr.svgEl('rect', {
				x: x, y: midY - 2, width: barW, height: 4, rx: 1.5,
				fill: 'var(--ft-border)', 'fill-opacity': 0.45
			}));
			continue;
		}
		(function(s, bx) {
			var ds = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].dsBps) || 0) : s.dsBps;
			var us = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].usBps) || 0) : s.usBps;
			var hDs = Math.max(3, (Math.min(ds, maxBps) / maxBps) * halfH);
			var hUs = Math.max(3, (Math.min(us, maxBps) / maxBps) * halfH);

			var gCol = fttr.svgEl('g', { class: 'ft-eq-bar' }, [
				fttr.svgEl('rect', {
					x: bx, y: midY - 1.5 - hDs, width: barW, height: hDs, rx: 2.5,
					fill: 'url(#ft-eq-ds)'
				}),
				fttr.svgEl('rect', {
					x: bx, y: midY + 1.5, width: barW, height: hUs, rx: 2.5,
					fill: 'url(#ft-eq-us)'
				}),
				fttr.svgEl('rect', {
					x: bx - 1.5, y: padT, width: barW + 3, height: H - padT - padB,
					fill: 'transparent'
				})
			]);
			gCol.addEventListener('mousemove', function(ev) {
				tip.show(ev, _('Pulse Sample · %s').format(s.ts || _('Live')), [
					_('Downstream ↓ (OLT→ONU): %s').format(fttr.formatBps(ds)),
					_('Upstream ↑ (ONU→OLT): %s').format(fttr.formatBps(us)),
					_('Combined: %s').format(fttr.formatBps(ds + us))
				]);
			});
			gCol.addEventListener('mouseleave', tip.hide);
			svg.appendChild(gCol);
		})(list[idx], x);
	}

	if (list.length) {
		svg.appendChild(fttr.svgEl('text', {
			x: padL, y: H - 5, fill: 'var(--ft-muted)', 'font-size': 9.5, 'font-family': 'var(--ft-mono)'
		}, [list[0].ts || '']));
		svg.appendChild(fttr.svgEl('text', {
			x: W - padR, y: H - 5, 'text-anchor': 'end', fill: 'var(--ft-muted)', 'font-size': 9.5, 'font-family': 'var(--ft-mono)'
		}, [list[list.length - 1].ts || '']));
	}

	/* Cumulative Bidirectional Balance Spectrum Bar */
	var scopedOnus = filterSn ? (onus || []).filter(function(o) { return o.serial_number === filterSn; }) : (onus || []);
	var cumDs = scopedOnus.reduce(function(a, o) { return a + Number((o.data_path && o.data_path.tx_bytes) || 0); }, 0);
	var cumUs = scopedOnus.reduce(function(a, o) { return a + Number((o.data_path && o.data_path.rx_bytes) || 0); }, 0);
	var cumTot = cumDs + cumUs;
	var dsPct = cumTot > 0 ? (cumDs / cumTot) * 100 : 50;
	var usPct = 100 - dsPct;

	var latest = list.length ? list[list.length - 1] : { dsBps: 0, usBps: 0, perOnu: {} };
	var curDs = filterSn ? ((latest.perOnu[filterSn] && latest.perOnu[filterSn].dsBps) || 0) : latest.dsBps;
	var curUs = filterSn ? ((latest.perOnu[filterSn] && latest.perOnu[filterSn].usBps) || 0) : latest.usBps;

	return fttr.card(
		_('Mirror-Axis Bidirectional Pulse Equalizer'),
		fttr.badge('↓ ' + fttr.formatBps(curDs) + ' · ↑ ' + fttr.formatBps(curUs), 'good'),
		[
			svg,
			E('div', { style: 'margin-top:auto;padding-top:8px;border-top:1px solid var(--ft-border)' }, [
				E('div', { class: 'ft-ratio-meta' }, [
					E('span', { style: 'color:#2dce89;font-weight:600' }, [
						'↓ ' + _('Downstream') + ' ' + fttr.formatBytes(cumDs) + ' (' + dsPct.toFixed(1) + '%)'
					]),
					E('span', { style: 'color:#5e72e4;font-weight:600' }, [
						'↑ ' + _('Upstream') + ' ' + fttr.formatBytes(cumUs) + ' (' + usPct.toFixed(1) + '%)'
					])
				]),
				E('div', { class: 'ft-ratio-bar' }, [
					E('div', { style: 'width:' + dsPct.toFixed(1) + '%;background:#2dce89' }),
					E('div', { style: 'width:' + usPct.toFixed(1) + '%;background:#5e72e4' })
				])
			])
		]
	);
}

/* =========================================================================
 * 4. 5-Stage ONU Protocol Lifecycle Pipeline (Physical → Cloud/TR-069)
 * ========================================================================= */
function buildProtocolPipelineCard(status, ponStatus, peStatus, filterSn, onSelectSn, tip, platform) {
	var onus = (status && status.sub_gateways) || [];
	var visible = filterSn
		? onus.filter(function(o) { return o.serial_number === filterSn; })
		: onus.slice(0, 6);
	var bridgeName = (status && status.downstream && status.downstream.bridge) || 'br-lan';
	var feFlows = ponStatus && ponStatus.fe && ponStatus.fe.flows != null ? Number(ponStatus.fe.flows) : null;
	var peRun = peStatus && peStatus.cores
		? peStatus.cores.filter(function(c) { return c.state === 'running'; }).length : null;

	if (!visible.length) {
		return fttr.card(
			_('ONU 5-Stage Protocol Lifecycle Pipeline'),
			fttr.badge(_('Standby'), ''),
			[
				E('p', { class: 'ft-note' }, [
					_('Connect an FTTR optical sub-gateway to inspect its real-time Optical → OMCI → GEM → Offload → TR-069 pipeline.')
				])
			]
		);
	}

	var rows = visible.map(function(o) {
		var dp = o.data_path || {};
		var off = dp.offload || {};
		var fecPm = (o.fec && o.fec.downstream_pm) || {};
		var mgmt = o.management || {};
		var biz = o.business_status || {};
		var model = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var isO5 = o.state === 'o5_operation';
		var isHighRx = fttr.isSubGatewayRxHigh(o.optical_rx_power_dbm);

		var uncorr = Number(fecPm.uncorrectable_code_words || 0);
		var omcc = (o.identity && o.identity.omcc_version != null) ? ('v' + o.identity.omcc_version) : 'G.988';

		var offTone = off.engine_attached ? 'good' : (off.enabled ? 'info' : 'muted');
		var offTitle = off.engine_attached
			? (feFlows != null ? ('L3FE · ' + feFlows) : _('Engine ON'))
			: (off.enabled ? _('Enabled') : _('L2 Software'));
		var offSub = peRun != null
			? (_('PE %d cores').format(peRun))
			: (off.routed_enabled ? _('Routed') : _('Bridged'));

		var mgmtState = mgmt.state || 'unknown';
		var bizPhase = biz.phase || 'idle';
		var mgmtTone = (mgmtState === 'connected' || bizPhase === 'verified') ? 'good'
			: (mgmtState === 'waiting_inform' ? 'warn' : 'muted');

		var stages = [
			{
				k: '01 ' + _('Optical'),
				v: isO5 ? ('O5 · ' + fttr.formatPower(o.optical_rx_power_dbm)) : fttr.stateMeta(o.state).label,
				s: o.equalization_delay_bits != null ? ('EqD ' + o.equalization_delay_bits + 'b') : (o.pon_mode || 'GPON'),
				tone: !isO5 ? 'muted' : (isHighRx ? 'warn' : 'good'),
				click: function() { mib.showOnuDetails(o, 'basic', platform); },
				tip: [
					_('State: %s · RX: %s · TX: %s').format(fttr.stateMeta(o.state).label, fttr.formatPower(o.optical_rx_power_dbm), fttr.formatPower(o.optical_tx_power_dbm)),
					_('Equalization delay: %s bits').format(fttr.text(o.equalization_delay_bits)),
					_('Click to open OMCI/MIB details')
				]
			},
			{
				k: '02 ' + _('OMCI / FEC'),
				v: 'OMCC ' + omcc,
				s: uncorr > 0 ? (_('%d uncorr').format(uncorr)) : _('0 FEC err'),
				tone: uncorr > 0 ? 'warn' : (o.identity_current ? 'good' : 'info'),
				click: function() { mib.showOnuDetails(o, 'mib', platform); },
				tip: [
					_('OMCC Version: %s · Identity current: %s').format(omcc, o.identity_current ? _('Yes') : _('No')),
					_('FEC corrected: %d · uncorrectable: %d').format(Number(fecPm.corrected_code_words || 0), uncorr),
					_('Click to browse full OMCI MIB')
				]
			},
			{
				k: '03 ' + _('GEM / Bridge'),
				v: (dp.interface || ('ONU ' + o.onu_id)) + (dp.olt_channel_gem != null ? (' · G' + dp.olt_channel_gem) : ''),
				s: bridgeName + (dp.vlan_id != null ? (' · V' + dp.vlan_id) : ''),
				tone: dp.forwarding_verified ? 'good' : 'warn',
				click: function() { onSelectSn(o.serial_number); },
				tip: [
					_('Interface: %s · Bridge: %s').format(dp.interface || '—', bridgeName),
					_('GEM port: %s · VLAN: %s · Verified: %s').format(
						fttr.text(dp.olt_channel_gem), fttr.text(dp.vlan_id), dp.forwarding_verified ? _('Yes') : _('No')
					)
				]
			},
			{
				k: '04 ' + _('Offload'),
				v: offTitle,
				s: offSub,
				tone: offTone,
				click: function() { window.location.href = L.url('admin', 'network', 'fttr', 'hardware') + '#offload'; },
				tip: [
					_('Engine attached: %s · Routed: %s · Bridged: %s').format(
						off.engine_attached ? _('Yes') : _('No'),
						off.routed_enabled ? _('Yes') : _('No'),
						off.bridge_enabled ? _('Yes') : _('No')
					),
					_('Click to open Hardware Offload view')
				]
			},
			{
				k: '05 ' + _('TR-069 / Biz'),
				v: fttr.stateMeta(bizPhase).label,
				s: fttr.stateMeta(mgmtState).label,
				tone: mgmtTone,
				click: function() { window.location.href = L.url('admin', 'network', 'fttr', 'sync'); },
				tip: [
					_('CWMP ID: %s · State: %s').format(mgmt.cwmp_id || '—', mgmtState),
					_('Business phase: %s (gen %s)').format(bizPhase, fttr.text(biz.generation)),
					_('Click to open Devices & Sync Hub')
				]
			}
		];

		var stepNodes = stages.map(function(st) {
			var el = E('div', { class: 'ft-pipe-step is-' + st.tone, click: st.click }, [
				E('div', { class: 'ft-pipe-step-k' }, [st.k]),
				E('div', { class: 'ft-pipe-step-v' }, [st.v]),
				E('div', { class: 'ft-pipe-step-s' }, [st.s])
			]);
			el.addEventListener('mousemove', function(ev) { tip.show(ev, model + ' · ' + st.k, st.tip); });
			el.addEventListener('mouseleave', tip.hide);
			return el;
		});

		return E('div', { class: 'ft-pipe-onu' + (filterSn === o.serial_number ? ' is-active' : '') }, [
			E('div', { class: 'ft-pipe-head' }, [
				E('span', { style: 'display:inline-flex;align-items:center;gap:8px' }, [
					E('strong', {}, [model]),
					E('span', { class: 'ft-mono', style: 'color:var(--ft-muted);font-size:11.5px' }, [o.serial_number]),
					fttr.stateBadge(o.state)
				]),
				E('span', { class: 'ft-mono', style: 'font-size:11px;color:var(--ft-muted)' }, [
					_('HW %s · Up %s').format(o.hardware_version || '—', fttr.formatUptime(o.uptime_seconds))
				])
			]),
			E('div', { class: 'ft-pipe-steps' }, stepNodes)
		]);
	});

	return fttr.card(
		_('ONU 5-Stage Protocol Lifecycle Pipeline'),
		fttr.badge(_('%d tracked').format(visible.length), 'accent'),
		[
			E('div', { class: 'ft-pipe-list' }, rows),
			E('p', { class: 'ft-note', style: 'margin:8px 0 0' }, [
				_('Click any stage tile to jump directly to OMCI MIB, Hardware Offload, or CWMP Sync.')
			])
		]
	);
}

/* =========================================================================
 * Main View Controller (Fast First-Paint & Active-Tab Rendering)
 * ========================================================================= */
return view.extend({
	load: function() {
		/* Keep first-paint critical path minimal: DT probe + service state (~3ms) + cached platform info + fast get_status.
		 * Slow/secondary RPCs (optical_status ~3s, RTL9617C offload, netdevs) hydrate post-paint. */
		return fttr.checkMissingDeviceTree().then(function(missingNode) {
			if (missingNode)
				return { missingNode: true };
			return Promise.all([
				fttr.getServiceState(),
				fttr.api.getPlatformInfo().catch(function() { return null; }),
				fttr.api.getStatus().catch(function() { return null; })
			]);
		});
	},

	render: function(initial) {
		fttr.ensureCss();
		if (initial && initial.missingNode)
			return fttr.renderMissingNodePanel(_('FTTR Optical Cockpit'));
		var svcState = initial[0] || { known: false, enabled: true, running: true };
		var platform = initial[1];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var eyebrow = isTyfza1
			? _('RTL9617C / Tianyi TYFZA1 · Optical Instrument Deck')
			: _('FTTR Controller · Optical Instrument Deck');
		var subtitle = isTyfza1
			? _('Multi-branch optical power budget matrix, BOSA precision arc gauges, mirror pulse equalizer, and 5-stage ONU lifecycle.')
			: _('Multi-branch optical power budget matrix, BOSA precision arc gauges, mirror pulse equalizer, and real-time ONU lifecycle diagnostics.');

		if (svcState.known && !svcState.running) {
			var stoppedMount = E('div', {}, [
				fttr.renderStoppedPanel(svcState, function() { window.location.reload(); })
			]);
			return fttr.setupLivePage(
				_('FTTR Optical Cockpit'),
				subtitle,
				stoppedMount,
				function(st) {
					if (st && st.running) window.location.reload();
				},
				null,
				{
					eyebrow: eyebrow,
					interval: 5,
					fetcher: function() { return fttr.getServiceState(); },
					initialData: svcState,
					extraControls: [
						function() {
							return fttr.createMasterSwitch(svcState, {
								onDone: function() { window.location.reload(); }
							});
						}
					]
				}
			);
		}

		var tip = fttr.createTooltip();

		var activeTab = 'deck';
		var filterSn = null;
		var budgetSort = 'slot';
		var samples = [];
		var ddmiHist = { temp: [], vcc: [], bias: [], tx: [] };
		var prevBytes = null;
		var prevTime = 0;
		var pollCount = 0;
		var offloadLoaded = false;

		var opticalCtrl = widgets.createOpticalControl(platform);
		var opticalExpanded = false;
		var opticalLoaded = false;
		var opticalToggleWrap = E('div', {});

		function loadOpticalOnce() {
			if (opticalLoaded) return;
			opticalLoaded = true;
			fttr.api.opticalStatus().then(function(opt) {
				if (!pageRoot || !pageRoot.isConnected || !opt) return;
				latestPayload.optical = opt;
				opticalCtrl.update(opt);
			}).catch(function() {
				opticalLoaded = false;
			});
		}

		function renderOpticalDrawer(tr) {
			if (opticalExpanded) {
				opticalToggleWrap.replaceChildren(opticalCtrl.element);
				return;
			}
			var txOn = tr && tr.tx_enabled !== false;
			opticalToggleWrap.replaceChildren(
				E('div', { class: 'ft-card ft-ob-opt-collapsed' }, [
					E('div', { class: 'ft-card-head', style: 'margin:0;padding:0;border:0' }, [
						E('div', { style: 'display:flex;align-items:center;gap:8px;flex-wrap:wrap' }, [
							E('h3', { style: 'margin:0' }, [_('Optical Transceiver Control')]),
							fttr.badge(txOn ? _('Laser Active (1490 nm)') : _('Transmitter Off'), txOn ? 'good' : 'warn'),
							E('span', { class: 'ft-note', style: 'margin:0' }, [_('Query BOSA laser gate & PON MAC hardware state on demand')])
						]),
						E('button', {
							type: 'button',
							class: 'btn cbi-button ft-btn-sm',
							click: function() {
								opticalExpanded = true;
								renderOpticalDrawer(tr);
								loadOpticalOnce();
							}
						}, [_('Query Laser Controls')])
					])
				])
			);
		}

		var ribbonMount = E('div', { class: 'ft-ribbon' });
		var alertMount = E('div', {});
		var tabsMount = E('div', {});
		var filterMount = E('div', {});
		var deckMount = E('div', {});
		var portsMount = E('div', {});
		var offloadMount = E('div', {});
		var latestPayload = {
			status: initial[2] || {},
			optical: null,
			ponStatus: null,
			peStatus: null,
			netDevs: null
		};
		var pageRoot = null;

		function recordSample(status, netDevs) {
			var now = Date.now();
			var ts = new Date(now).toTimeString().slice(0, 8);
			var tr = (status && status.optical_transceiver) || {};
			if (tr.temperature_celsius != null) ddmiHist.temp.push(Number(tr.temperature_celsius));
			if (tr.vcc_voltage != null) ddmiHist.vcc.push(Number(tr.vcc_voltage));
			if (tr.laser_bias_current_ma != null) ddmiHist.bias.push(Number(tr.laser_bias_current_ma));
			if (tr.tx_power_dbm != null) ddmiHist.tx.push(Number(tr.tx_power_dbm));
			['temp', 'vcc', 'bias', 'tx'].forEach(function(k) {
				if (ddmiHist[k].length > MAX_SAMPLES) ddmiHist[k].shift();
			});

			var curBytes = {};
			var perOnu = {};
			var dsBpsTotal = 0;
			var usBpsTotal = 0;
			var dt = prevTime > 0 ? Math.max(0.5, (now - prevTime) / 1000) : 0;

			((status && status.sub_gateways) || []).forEach(function(o) {
				var dp = o.data_path || {};
				var iface = dp.interface;
				var nd = (iface && netDevs && netDevs[iface] && netDevs[iface].stats) || null;
				var rx = nd && nd.rx_bytes != null ? Number(nd.rx_bytes) : Number(dp.rx_bytes || 0);
				var tx = nd && nd.tx_bytes != null ? Number(nd.tx_bytes) : Number(dp.tx_bytes || 0);
				curBytes[o.serial_number] = { rx: rx, tx: tx };

				var dsBps = 0, usBps = 0;
				if (prevBytes && prevBytes[o.serial_number] && dt > 0) {
					var p = prevBytes[o.serial_number];
					dsBps = Math.max(0, (tx - p.tx) * 8 / dt);
					usBps = Math.max(0, (rx - p.rx) * 8 / dt);
				} else {
					dsBps = dp.current_tx_kbps != null ? Number(dp.current_tx_kbps) * 1000 : 0;
					usBps = dp.current_rx_kbps != null ? Number(dp.current_rx_kbps) * 1000 : 0;
				}
				perOnu[o.serial_number] = { dsBps: dsBps, usBps: usBps };
				dsBpsTotal += dsBps;
				usBpsTotal += usBps;
			});

			prevBytes = curBytes;
			prevTime = now;
			samples.push({ ts: ts, dsBps: dsBpsTotal, usBps: usBpsTotal, perOnu: perOnu });
			if (samples.length > MAX_SAMPLES) samples.shift();
		}

		function setFilterSn(sn) {
			filterSn = (filterSn === sn) ? null : sn;
			renderAll(latestPayload);
		}

		function setBudgetSort(mode) {
			budgetSort = mode || 'slot';
			renderAll(latestPayload);
		}

		function fetchOffloadTelemetry() {
			return Promise.all([
				fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
				fttr.api.getRtl9617cPeStatus().catch(function() { return null; })
			]).then(function(res) {
				offloadLoaded = true;
				latestPayload.ponStatus = res[0];
				latestPayload.peStatus = res[1];
				if (pageRoot && pageRoot.isConnected)
					renderAll(latestPayload);
			});
		}

		function switchTab(id) {
			activeTab = id;
			deckMount.style.display = id === 'deck' ? '' : 'none';
			portsMount.style.display = id === 'ports' ? '' : 'none';
			offloadMount.style.display = id === 'offload' ? '' : 'none';
			renderTabs(latestPayload);
			renderActiveTab(latestPayload);
			if (id === 'offload' && !offloadLoaded)
				fetchOffloadTelemetry();
		}

		function renderTabs(data) {
			var showOffload = Boolean(isTyfza1 || (data && (data.ponStatus || data.peStatus)));
			var defs = [
				['deck', _('Optical Instrument Deck')],
				['ports', _('Sub-Gateways & Ports')]
			];
			if (showOffload) defs.push(['offload', _('RTL9617C Offload & PE')]);

			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, defs.map(function(d) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === d[0] ? ' is-active' : ''),
					click: function() { switchTab(d[0]); }
				}, [d[1]]);
			})));
		}

		function ribbonTile(icon, tone, label, val, sub) {
			return E('div', { class: 'ft-ribbon-item' }, [
				E('div', { class: 'ft-ribbon-icon' + (tone ? (' is-' + tone) : '') }, [icon]),
				E('div', { class: 'ft-ribbon-body' }, [
					E('div', { class: 'ft-ribbon-lbl' }, [label]),
					E('div', { class: 'ft-ribbon-val' }, [val]),
					E('div', { class: 'ft-ribbon-sub' }, [sub])
				])
			]);
		}

		function renderActiveTab(data) {
			var status = (data && data.status) || {};
			var ponStatus = (data && data.ponStatus) || null;
			var peStatus = (data && data.peStatus) || null;
			var onus = status.sub_gateways || [];
			var onlineOnus = onus.filter(function(o) { return o.state === 'o5_operation'; });
			var slotsTotal = (platform && platform.onus && platform.onus.length) || (status.switch_ports && status.switch_ports.length) || 16;
			var tr = status.optical_transceiver || {};

			if (activeTab === 'deck') {
				/* Streamlined 3-Row Zero-Duplication Optical Instrument Bento Deck */
				deckMount.replaceChildren(
					E('div', { class: 'ft-bento' }, [
						E('div', { class: 'ft-span-12' }, [
							buildOpticalBudgetMatrixCard(status, platform, {
								filterSn: filterSn,
								onSelectSn: setFilterSn,
								sortMode: budgetSort,
								onSortChange: setBudgetSort,
								tip: tip
							})
						]),
						E('div', { class: 'ft-span-5' }, [
							buildBosaDialsCard(tr, ddmiHist, tip)
						]),
						E('div', { class: 'ft-span-7' }, [
							buildMirrorEqualizerCard(samples, onus, filterSn, setFilterSn, tip)
						]),
						E('div', { class: 'ft-span-12' }, [
							buildProtocolPipelineCard(status, ponStatus, peStatus, filterSn, setFilterSn, tip, platform)
						])
					]),
					opticalToggleWrap
				);
				renderOpticalDrawer(tr);
			} else if (activeTab === 'ports') {
				portsMount.replaceChildren(
					fttr.card(_('Registered Sub-Gateways'), fttr.badge(_('%d online').format(onlineOnus.length), onlineOnus.length ? 'good' : ''), [
						widgets.renderOnuTable(onus, { filterSn: filterSn, onFilter: setFilterSn, platform: platform })
					]),
					fttr.card(_('Logical FTTR Port Matrix (fttr1–fttr%d)').format((status.switch_ports || []).length || slotsTotal), fttr.badge(_('%d UP').format(onlineOnus.length), 'info'), [
						widgets.renderPortMatrix(status.switch_ports, status.downstream, onus, tip, platform)
					])
				);
			} else if (activeTab === 'offload') {
				offloadMount.replaceChildren(widgets.renderRtl9617cOffload(ponStatus, peStatus));
			}
		}

		function renderAll(data) {
			latestPayload = data;
			var status = (data && data.status) || {};
			var optical = (data && data.optical) || null;
			var ponStatus = (data && data.ponStatus) || null;
			var peStatus = (data && data.peStatus) || null;
			var onus = status.sub_gateways || [];
			var onlineOnus = onus.filter(function(o) { return o.state === 'o5_operation'; });
			var slotsTotal = (platform && platform.onus && platform.onus.length) || (status.switch_ports && status.switch_ports.length) || 16;
			var tr = status.optical_transceiver || {};
			var dsPorts = (status.downstream && status.downstream.ports) || [];
			var bridgedCount = dsPorts.filter(function(p) { return p.master === (status.downstream && status.downstream.bridge); }).length;

			if (optical) opticalCtrl.update(optical);

			var tempVal = tr.temperature_celsius != null ? Number(tr.temperature_celsius) : null;
			var anyHighRx = onus.some(function(o) { return fttr.isSubGatewayRxHigh(o.optical_rx_power_dbm); });
			var lastSample = samples.length ? samples[samples.length - 1] : { dsBps: 0, usBps: 0 };

			/* Compact Telemetry Status Ribbon */
			var offTile;
			if (ponStatus || peStatus) {
				var fe = (ponStatus && ponStatus.fe) || {};
				var peRun = ((peStatus && peStatus.cores) || []).filter(function(c) { return c.state === 'running'; }).length;
				offTile = ribbonTile(
					'FE', String(fe.prepared) === '1' ? 'good' : 'warn',
					_('RTL9617C Offload'),
					_('%d flows').format(Number(fe.flows || 0)),
					_('PE %d cores · %s').format(peRun, (peStatus && peStatus.mode) || '—')
				);
			} else if (isTyfza1 && !offloadLoaded) {
				offTile = ribbonTile(
					'FE', 'info',
					_('RTL9617C Offload'),
					'—',
					_('Loading…')
				);
			} else {
				var prov = status.provisioning || {};
				offTile = ribbonTile(
					'AC', prov.enabled ? 'good' : '',
					_('Provisioning & ACS'),
					prov.enabled ? _('Enabled') : _('Disabled'),
					_('Mode %s · %d devices').format(fttr.text(prov.mode), ((prov.devices) || []).length)
				);
			}

			var txNoEmit = fttr.isTxPowerAbnormal(tr);
			ribbonMount.replaceChildren(
				ribbonTile(
					'TX', txNoEmit ? 'danger' : (tr.tx_enabled === false ? 'warn' : 'good'),
					_('Controller BOSA'),
					(tr.model || 'BOSA') + ' · ' + fttr.formatPower(tr.tx_power_dbm),
					txNoEmit
						? (_('No laser emission · Bias %s mA').format(tr.laser_bias_current_ma != null ? Number(tr.laser_bias_current_ma).toFixed(2) : '0.00'))
						: ((tempVal != null ? (tempVal.toFixed(1) + ' °C') : '—') + ' · ' +
							(tr.wavelength_tx_nm || 1490) + '/' + (tr.wavelength_rx_nm || 1310) + ' nm')
				),
				ribbonTile(
					'O5', anyHighRx ? 'warn' : (onlineOnus.length ? 'good' : 'info'),
					_('Optical Sub-Gateways'),
					onlineOnus.length + ' / ' + slotsTotal + ' O5',
					((status.downstream && status.downstream.bridge) || 'br-lan') + ' · ' +
						_('%d/%d bridged').format(bridgedCount, dsPorts.length || slotsTotal)
				),
				ribbonTile(
					'⇅', 'info',
					_('Live PON Pulse'),
					fttr.formatBps(lastSample.dsBps + lastSample.usBps),
					'↓ ' + fttr.formatBps(lastSample.dsBps) + ' · ↑ ' + fttr.formatBps(lastSample.usBps)
				),
				offTile
			);

			renderTabs(data);

			var pinning = status.onu_pinning;
			var pinningParts = pinning ? [
				pinning.allocation_blocked ? _('ONU allocation blocked by invalid startup configuration.') : '',
				pinning.pending_restart ? _('Fixed interface changes pending FTTR restart.') : '',
				pinning.startup_error || '',
				pinning.config_error || ''
			].filter(Boolean) : [];
			var alertNodes = [];
			if (pinningParts.length) {
				var needsCfg = Boolean(pinning.allocation_blocked || pinning.config_error || pinning.startup_error);
				alertNodes.push(E('div', { class: 'ft-alert ' + (needsCfg ? 'is-danger' : 'is-warn'), style: 'margin-bottom:10px' }, [
					pinningParts.join(' '),
					needsCfg ? ' ' : null,
					needsCfg ? E('a', { href: L.url('admin', 'network', 'fttr', 'config') }, [_('Open configuration') + ' →']) : null
				]));
			}
			alertMount.replaceChildren.apply(alertMount, alertNodes);

			if (filterSn) {
				var selOnu = onus.find(function(o) { return o.serial_number === filterSn; });
				var selLabel = selOnu ? (((selOnu.identity && selOnu.identity.equipment_id) || selOnu.model || 'ONU') + ' (' + filterSn + ')') : filterSn;
				filterMount.replaceChildren(E('div', { class: 'ft-viz-filterbar' }, [
					E('strong', {}, [_('Active cross-filter:')]),
					E('button', {
						type: 'button',
						class: 'ft-viz-chip',
						click: function() { setFilterSn(null); }
					}, ['ONU: ' + selLabel + ' ×']),
					selOnu ? E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-action ft-btn-sm',
						click: function() { mib.showOnuDetails(selOnu, 'basic', platform); }
					}, [_('Inspect Details / OMCI MIB')]) : null,
					E('button', {
						type: 'button',
						class: 'btn cbi-button ft-btn-sm',
						style: 'margin-left:auto',
						click: function() { setFilterSn(null); }
					}, [_('Clear Filter')])
				]));
			} else {
				filterMount.replaceChildren();
			}

			renderActiveTab(data);
		}

		var liveMount = E('div', {}, [ribbonMount, alertMount, tabsMount, filterMount, deckMount, portsMount, offloadMount]);
		deckMount.style.display = '';
		portsMount.style.display = 'none';
		offloadMount.style.display = 'none';

		function fetchAll() {
			pollCount++;
			var wantOffload = (activeTab === 'offload') || (pollCount % 4 === 0);
			var wantNetDevs = (activeTab === 'deck');
			var tasks = [
				fttr.api.getStatus(),
				wantOffload ? fttr.api.getRtl9617cPonStatus().catch(function() { return latestPayload.ponStatus; }) : Promise.resolve(latestPayload.ponStatus),
				wantOffload ? fttr.api.getRtl9617cPeStatus().catch(function() { return latestPayload.peStatus; }) : Promise.resolve(latestPayload.peStatus),
				wantNetDevs ? fttr.api.getNetworkDevices().catch(function() { return latestPayload.netDevs; }) : Promise.resolve(latestPayload.netDevs)
			];

			return Promise.all(tasks).then(function(res) {
				if (wantOffload) offloadLoaded = true;
				return {
					status: res[0],
					optical: latestPayload.optical,
					ponStatus: res[1],
					peStatus: res[2],
					netDevs: res[3]
				};
			});
		}

		pageRoot = fttr.setupLivePage(
			_('FTTR Optical Cockpit'),
			subtitle,
			liveMount,
			function(next) {
				if (next && next.status) recordSample(next.status, next.netDevs);
				renderAll(next);
			},
			null,
			{
				eyebrow: eyebrow,
				interval: 3,
				fetcher: fetchAll,
				initialData: latestPayload,
				extraControls: [
					function() {
						return fttr.createMasterSwitch(svcState, {
							onDone: function() { window.location.reload(); }
						});
					},
					function() {
						return E('a', {
							class: 'btn cbi-button cbi-button-action',
							href: L.url('admin', 'network', 'fttr', 'topology')
						}, [_('Optical Topology') + ' →']);
					},
					function() {
						return E('a', {
							class: 'btn cbi-button',
							href: L.url('admin', 'network', 'fttr', 'hardware') + '#calibration'
						}, [_('Optical Calibration')]);
					}
				]
			}
		);

		/* Post-paint non-blocking hydration: fast offload telemetry & netdevs only.
		 * Slow optical_status (~3s) is loaded strictly on demand when user opens the laser drawer. */
		window.setTimeout(function() {
			if (!pageRoot || !pageRoot.isConnected) return;
			Promise.all([
				fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
				fttr.api.getRtl9617cPeStatus().catch(function() { return null; }),
				fttr.api.getNetworkDevices().catch(function() { return null; })
			]).then(function(res) {
				if (!pageRoot || !pageRoot.isConnected) return;
				offloadLoaded = true;
				latestPayload.ponStatus = res[0];
				latestPayload.peStatus = res[1];
				latestPayload.netDevs = res[2];
				renderAll(latestPayload);
			});
		}, 30);

		return pageRoot;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
