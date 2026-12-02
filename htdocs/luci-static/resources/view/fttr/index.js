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
 * 1. Bidirectional 1490nm / 1310nm WDM Optical Waveguide & Budget Waterfall
 * ========================================================================= */
function buildWdmWaveguideCard(status, platform, filterSn, onSelectSn, tip) {
	var tr = (status && status.optical_transceiver) || {};
	var onus = (status && status.sub_gateways) || [];
	var focusOnu = null;
	if (filterSn) focusOnu = onus.find(function(o) { return o.serial_number === filterSn; }) || null;
	if (!focusOnu && onus.length) focusOnu = onus[0];

	var txOn = tr.tx_enabled !== false;
	var txDbm = tr.tx_power_dbm != null && isFinite(Number(tr.tx_power_dbm)) ? Number(tr.tx_power_dbm) : null;
	var wlTx = tr.wavelength_tx_nm || 1490;
	var wlRx = tr.wavelength_rx_nm || 1310;
	var dlRate = tr.phy_rate_downlink_gbps != null ? Number(tr.phy_rate_downlink_gbps).toFixed(3) : '2.488';
	var ulRate = tr.phy_rate_uplink_gbps != null ? Number(tr.phy_rate_uplink_gbps).toFixed(3) : '1.244';
	var ctrlTitle = (platform && platform.vendor && platform.model)
		? (platform.vendor + ' ' + platform.model)
		: _('Primary OLT Controller');

	var rxDbm = focusOnu && focusOnu.optical_rx_power_dbm != null && isFinite(Number(focusOnu.optical_rx_power_dbm))
		? Number(focusOnu.optical_rx_power_dbm) : null;
	var onuTxDbm = focusOnu && focusOnu.optical_tx_power_dbm != null && isFinite(Number(focusOnu.optical_tx_power_dbm))
		? Number(focusOnu.optical_tx_power_dbm) : null;
	var linkLoss = (txDbm != null && rxDbm != null) ? (txDbm - rxDbm) : null;
	var rxZone = rxDbm != null ? fttr.opticalZone(rxDbm) : { label: _('Standby'), tone: '' };
	var rxColor = rxZone.tone === 'good' ? '#2dce89' : (rxZone.tone === 'warn' ? '#fb6340' : (rxZone.tone === 'danger' ? '#f5365c' : '#94a3b8'));

	var W = 1120, H = 264;
	var svg = fttr.svgEl('svg', { class: 'ft-wdm-svg', viewBox: '0 0 ' + W + ' ' + H });

	var defs = fttr.svgEl('defs', {}, [
		fttr.svgEl('linearGradient', { id: 'ft-wdm-ds-grad', x1: '0', y1: '0', x2: '1', y2: '0' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#11cdef' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#2dce89' })
		]),
		fttr.svgEl('linearGradient', { id: 'ft-wdm-us-grad', x1: '1', y1: '0', x2: '0', y2: '0' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#8965e0' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#5e72e4' })
		]),
		fttr.svgEl('linearGradient', { id: 'ft-loss-span', x1: '0', y1: '0', x2: '1', y2: '0' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#5e72e4', 'stop-opacity': '0.32' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': rxColor, 'stop-opacity': '0.32' })
		])
	]);
	svg.appendChild(defs);

	/* Left Chassis: OLT BOSA Module */
	var oltX = 14, oltY = 16, oltW = 244, oltH = 162;
	var gOlt = fttr.svgEl('g', { style: 'cursor:pointer' }, [
		fttr.svgEl('rect', {
			x: oltX, y: oltY, width: oltW, height: oltH, rx: 12,
			fill: 'var(--ft-surface)', stroke: txOn ? '#2dce89' : '#f5365c', 'stroke-width': 1.6
		}),
		fttr.svgEl('rect', { x: oltX, y: oltY, width: 6, height: oltH, rx: 3, fill: txOn ? '#2dce89' : '#f5365c' }),
		fttr.svgEl('circle', { cx: oltX + 24, cy: oltY + 24, r: 5.5, fill: txOn ? '#2dce89' : '#f5365c' }),
		fttr.svgEl('text', { x: oltX + 36, y: oltY + 28, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-weight': 700, 'letter-spacing': '0.06em' }, [
			txOn ? _('OLT LASER ACTIVE') : _('OLT LASER DISABLED')
		]),
		fttr.svgEl('text', { x: oltX + 18, y: oltY + 55, fill: 'var(--ft-text)', 'font-size': 15.5, 'font-weight': 700 }, [
			truncLabel(ctrlTitle, 22)
		]),
		fttr.svgEl('text', { x: oltX + 18, y: oltY + 76, fill: 'var(--ft-muted)', 'font-size': 11.5, 'font-family': 'var(--ft-mono)' }, [
			'BOSA ' + (tr.model || '—') + ' · ' + wlTx + '/' + wlRx + ' nm'
		]),
		fttr.svgEl('rect', { x: oltX + 18, y: oltY + 90, width: oltW - 34, height: 32, rx: 7, fill: 'var(--ft-inset)', stroke: 'var(--ft-border)' }),
		fttr.svgEl('text', { x: oltX + 28, y: oltY + 111, fill: 'var(--ft-muted)', 'font-size': 11 }, [_('TX Power')]),
		fttr.svgEl('text', {
			x: oltX + oltW - 26, y: oltY + 111, 'text-anchor': 'end',
			fill: '#2dce89', 'font-size': 13.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
		}, [fttr.formatPower(txDbm)]),
		fttr.svgEl('text', { x: oltX + 18, y: oltY + 146, fill: 'var(--ft-muted)', 'font-size': 11, 'font-family': 'var(--ft-mono)' }, [
			'↓ ' + dlRate + 'G  ·  ↑ ' + ulRate + 'G'
		])
	]);
	gOlt.addEventListener('mousemove', function(ev) {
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
	gOlt.addEventListener('mouseleave', tip.hide);
	svg.appendChild(gOlt);

	/* Center Dual-Wavelength Fiber Waveguide Lanes */
	var laneX1 = oltX + oltW;
	var onuX = 838, onuY = 16, onuW = 268, onuH = 162;
	var laneX2 = onuX;
	var midX = (laneX1 + laneX2) / 2;
	var yDs = 58, yUs = 136;

	/* Fiber cladding tubes */
	svg.appendChild(fttr.svgEl('line', {
		x1: laneX1, y1: yDs, x2: laneX2, y2: yDs,
		stroke: 'var(--ft-border-2)', 'stroke-width': 14, 'stroke-linecap': 'round', 'stroke-opacity': 0.55
	}));
	svg.appendChild(fttr.svgEl('line', {
		x1: laneX1, y1: yUs, x2: laneX2, y2: yUs,
		stroke: 'var(--ft-border-2)', 'stroke-width': 14, 'stroke-linecap': 'round', 'stroke-opacity': 0.55
	}));

	/* Active glowing optical cores */
	if (txOn) {
		svg.appendChild(fttr.svgEl('line', {
			x1: laneX1 + 2, y1: yDs, x2: laneX2 - 2, y2: yDs,
			stroke: 'url(#ft-wdm-ds-grad)', 'stroke-width': 5, 'stroke-opacity': 0.35
		}));
		svg.appendChild(fttr.svgEl('line', {
			class: 'ft-wdm-beam-ds',
			x1: laneX1 + 2, y1: yDs, x2: laneX2 - 2, y2: yDs,
			stroke: 'url(#ft-wdm-ds-grad)', 'stroke-width': 3.5, 'stroke-linecap': 'round'
		}));
	}
	if (txOn && focusOnu && focusOnu.state === 'o5_operation') {
		svg.appendChild(fttr.svgEl('line', {
			x1: laneX1 + 2, y1: yUs, x2: laneX2 - 2, y2: yUs,
			stroke: 'url(#ft-wdm-us-grad)', 'stroke-width': 5, 'stroke-opacity': 0.32
		}));
		svg.appendChild(fttr.svgEl('line', {
			class: 'ft-wdm-beam-us',
			x1: laneX1 + 2, y1: yUs, x2: laneX2 - 2, y2: yUs,
			stroke: 'url(#ft-wdm-us-grad)', 'stroke-width': 3.5, 'stroke-linecap': 'round'
		}));
	}

	/* Downstream 1490nm Label Pill */
	var dsLossStr = linkLoss != null ? (_('Loss %s dB').format(linkLoss.toFixed(2))) : _('Optical Idle');
	svg.appendChild(fttr.svgEl('rect', {
		x: midX - 156, y: yDs - 34, width: 312, height: 24, rx: 12,
		fill: 'var(--ft-surface)', stroke: '#2dce89', 'stroke-opacity': 0.55
	}));
	svg.appendChild(fttr.svgEl('text', {
		x: midX, y: yDs - 18, 'text-anchor': 'middle',
		fill: 'var(--ft-text)', 'font-size': 11, 'font-weight': 600, 'font-family': 'var(--ft-mono)'
	}, ['↓ ' + wlTx + ' nm · ' + dlRate + ' Gbps · ' + dsLossStr]));

	/* Center Passive Optical Splitter Prism */
	var slotsTotal = (platform && platform.onus && platform.onus.length) || (status && status.switch_ports && status.switch_ports.length) || 16;
	var splY = (yDs + yUs) / 2;
	svg.appendChild(fttr.svgEl('line', { x1: midX, y1: yDs + 7, x2: midX, y2: yUs - 7, stroke: 'var(--ft-border-2)', 'stroke-dasharray': '3,3' }));
	var gSpl = fttr.svgEl('g', {}, [
		fttr.svgEl('rect', {
			x: midX - 66, y: splY - 14, width: 132, height: 28, rx: 14,
			fill: 'var(--ft-surface)', stroke: 'var(--ft-accent-line)', 'stroke-width': 1.4
		}),
		fttr.svgEl('text', {
			x: midX, y: splY + 4, 'text-anchor': 'middle',
			fill: 'var(--ft-accent)', 'font-size': 11, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
		}, [_('1:%d PLC · %d O5').format(slotsTotal, onus.filter(function(o) { return o.state === 'o5_operation'; }).length)])
	]);
	svg.appendChild(gSpl);

	/* Upstream 1310nm TDMA Label Pill */
	var eqdText = (focusOnu && focusOnu.equalization_delay_bits != null)
		? ('EqD ' + focusOnu.equalization_delay_bits + 'b')
		: _('TDMA Standby');
	var gemText = (focusOnu && focusOnu.data_path && focusOnu.data_path.olt_channel_gem != null)
		? ('GEM ' + focusOnu.data_path.olt_channel_gem)
		: 'G.988';
	svg.appendChild(fttr.svgEl('rect', {
		x: midX - 156, y: yUs + 12, width: 312, height: 24, rx: 12,
		fill: 'var(--ft-surface)', stroke: '#5e72e4', 'stroke-opacity': 0.55
	}));
	svg.appendChild(fttr.svgEl('text', {
		x: midX, y: yUs + 28, 'text-anchor': 'middle',
		fill: 'var(--ft-text)', 'font-size': 11, 'font-weight': 600, 'font-family': 'var(--ft-mono)'
	}, ['↑ ' + wlRx + ' nm · ' + ulRate + ' Gbps · ' + eqdText + ' · ' + gemText]));

	/* Right Chassis: Focused Sub-Gateway ONU */
	if (focusOnu) {
		var dp = focusOnu.data_path || {};
		var oModel = (focusOnu.identity && focusOnu.identity.equipment_id) || focusOnu.model || ('ONU ' + focusOnu.onu_id);
		var isHighRx = fttr.isSubGatewayRxHigh(rxDbm);
		var gOnu = fttr.svgEl('g', { style: 'cursor:pointer' }, [
			fttr.svgEl('rect', {
				x: onuX, y: onuY, width: onuW, height: onuH, rx: 12,
				fill: 'var(--ft-surface)', stroke: rxColor, 'stroke-width': 1.6
			}),
			fttr.svgEl('rect', { x: onuX + onuW - 6, y: onuY, width: 6, height: onuH, rx: 3, fill: rxColor }),
			fttr.svgEl('circle', { cx: onuX + 20, cy: onuY + 24, r: 5.5, fill: rxColor }),
			fttr.svgEl('text', { x: onuX + 32, y: onuY + 28, fill: rxColor, 'font-size': 10.5, 'font-weight': 700, 'letter-spacing': '0.05em' }, [
				(dp.interface || ('ONU ' + focusOnu.onu_id)).toUpperCase() + ' · ' + (isHighRx ? _('HIGH RX WARN') : rxZone.label.toUpperCase())
			]),
			fttr.svgEl('text', { x: onuX + 16, y: onuY + 55, fill: 'var(--ft-text)', 'font-size': 15.5, 'font-weight': 700 }, [
				truncLabel(oModel, 18)
			]),
			fttr.svgEl('text', { x: onuX + 16, y: onuY + 75, fill: 'var(--ft-muted)', 'font-size': 11, 'font-family': 'var(--ft-mono)' }, [
				truncLabel(focusOnu.serial_number, 24)
			]),
			fttr.svgEl('rect', { x: onuX + 16, y: onuY + 88, width: onuW - 34, height: 34, rx: 7, fill: 'var(--ft-inset)', stroke: 'var(--ft-border)' }),
			fttr.svgEl('text', { x: onuX + 26, y: onuY + 109, fill: 'var(--ft-muted)', 'font-size': 11 }, [_('RX / TX')]),
			fttr.svgEl('text', {
				x: onuX + onuW - 26, y: onuY + 109, 'text-anchor': 'end',
				fill: rxColor, 'font-size': 12.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
			}, [fttr.formatPower(rxDbm) + ' / ' + fttr.formatPower(onuTxDbm)]),
			fttr.svgEl('text', { x: onuX + 16, y: onuY + 146, fill: 'var(--ft-muted)', 'font-size': 11, 'font-family': 'var(--ft-mono)' }, [
				(dp.vlan_id != null ? ('VLAN ' + dp.vlan_id + ' · ') : '') +
				_('Up %s').format(fttr.formatUptime(focusOnu.uptime_seconds))
			])
		]);
		gOnu.addEventListener('mousemove', function(ev) {
			tip.show(ev, oModel + ' (' + focusOnu.serial_number + ')', [
				_('ONU RX: %s (%s) · ONU TX: %s').format(fttr.formatPower(rxDbm), rxZone.label, fttr.formatPower(onuTxDbm)),
				_('Link loss: %s · EqD: %s bits').format(linkLoss != null ? (linkLoss.toFixed(2) + ' dB') : '—', fttr.text(focusOnu.equalization_delay_bits)),
				_('Click card to open OMCI / MIB inspector')
			]);
		});
		gOnu.addEventListener('mouseleave', tip.hide);
		gOnu.addEventListener('click', function() { mib.showOnuDetails(focusOnu, 'basic'); });
		svg.appendChild(gOnu);
	} else {
		svg.appendChild(fttr.svgEl('rect', {
			x: onuX, y: onuY, width: onuW, height: onuH, rx: 12,
			fill: 'var(--ft-surface)', stroke: 'var(--ft-border-2)', 'stroke-dasharray': '5,4'
		}));
		svg.appendChild(fttr.svgEl('text', {
			x: onuX + onuW / 2, y: onuY + 76, 'text-anchor': 'middle',
			fill: 'var(--ft-muted)', 'font-size': 13, 'font-weight': 600
		}, [_('No Online Optical Sub-Gateway')]));
		svg.appendChild(fttr.svgEl('text', {
			x: onuX + onuW / 2, y: onuY + 98, 'text-anchor': 'middle',
			fill: 'var(--ft-muted)', 'font-size': 11
		}, [_('Waiting for ONU O5 ranging…')]));
	}

	/* Integrated Optical Power Budget Waterfall Track (y=200..256) */
	var padL = 28, padR = 28, barY = 216, barH = 12;
	var minDbm = -30, maxDbm = 2;
	function xFor(dbm) {
		return padL + ((clamp(Number(dbm), minDbm, maxDbm) - minDbm) / (maxDbm - minDbm)) * (W - padL - padR);
	}
	var zones = [
		{ from: -30, to: -27, color: '#f5365c' },
		{ from: -27, to: -25, color: '#fb6340' },
		{ from: -25, to: -8, color: '#2dce89' },
		{ from: -8, to: -3, color: '#f59e0b' },
		{ from: -3, to: 2, color: '#f5365c' }
	];
	zones.forEach(function(z) {
		var x1 = xFor(z.from), x2 = xFor(z.to);
		svg.appendChild(fttr.svgEl('rect', {
			x: x1, y: barY, width: Math.max(2, x2 - x1), height: barH,
			fill: z.color, 'fill-opacity': 0.25, stroke: z.color, 'stroke-opacity': 0.45, rx: 3
		}));
	});
	[-30, -27, -25, -20, -15, -10, -8, -3, 0, 2].forEach(function(tk) {
		var x = xFor(tk);
		svg.appendChild(fttr.svgEl('line', { x1: x, y1: barY + barH, x2: x, y2: barY + barH + 4, stroke: 'var(--ft-muted)' }));
		svg.appendChild(fttr.svgEl('text', {
			x: x, y: barY + barH + 16, 'text-anchor': 'middle',
			fill: 'var(--ft-muted)', 'font-size': 10, 'font-family': 'var(--ft-mono)'
		}, [tk > 0 ? ('+' + tk) : String(tk)]));
	});
	svg.appendChild(fttr.svgEl('text', {
		x: xFor(-16.5), y: barY - 6, 'text-anchor': 'middle',
		fill: '#2dce89', 'font-size': 10, 'font-weight': 600
	}, [_('G.984 Optimal Window (-25 ~ -8 dBm)')]));

	/* Attenuation Span Bracket from OLT TX to Focused ONU RX */
	if (txDbm != null && rxDbm != null) {
		var xTx = xFor(txDbm), xRx = xFor(rxDbm);
		var loX = Math.min(xTx, xRx), hiX = Math.max(xTx, xRx);
		if (hiX - loX > 4) {
			svg.appendChild(fttr.svgEl('rect', {
				x: loX, y: barY - 3, width: hiX - loX, height: barH + 6, rx: 4,
				fill: 'url(#ft-loss-span)', stroke: rxColor, 'stroke-width': 1, 'stroke-dasharray': '3,2'
			}));
		}
	}
	if (txDbm != null) {
		var txX = xFor(txDbm);
		svg.appendChild(fttr.svgEl('polygon', {
			points: txX + ',' + (barY - 1) + ' ' + (txX - 5.5) + ',' + (barY - 10) + ' ' + (txX + 5.5) + ',' + (barY - 10),
			fill: '#5e72e4', stroke: '#fff', 'stroke-width': 1.2
		}));
		svg.appendChild(fttr.svgEl('text', {
			x: clamp(txX, 76, W - 76), y: barY - 14, 'text-anchor': 'middle',
			fill: '#5e72e4', 'font-size': 10, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
		}, ['OLT TX ' + txDbm.toFixed(2)]));
	}
	onus.forEach(function(o) {
		if (o.optical_rx_power_dbm == null || !isFinite(Number(o.optical_rx_power_dbm))) return;
		var rv = Number(o.optical_rx_power_dbm);
		var ox = xFor(rv);
		var oz = fttr.opticalZone(rv);
		var col = oz.tone === 'good' ? '#2dce89' : (oz.tone === 'warn' ? '#fb6340' : '#f5365c');
		var isFoc = focusOnu && focusOnu.serial_number === o.serial_number;
		var pin = fttr.svgEl('circle', {
			cx: ox, cy: barY + barH / 2, r: isFoc ? 6.5 : 4.5,
			fill: col, stroke: '#fff', 'stroke-width': isFoc ? 2 : 1.3,
			style: 'cursor:pointer;opacity:' + (filterSn && !isFoc ? 0.35 : 1)
		});
		var m = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		pin.addEventListener('mousemove', function(ev) {
			tip.show(ev, m + ' · ' + fttr.formatPower(rv), [
				_('Zone: %s · Link loss: %s').format(oz.label, txDbm != null ? ((txDbm - rv).toFixed(2) + ' dB') : '—'),
				_('Click to focus this optical link')
			]);
		});
		pin.addEventListener('mouseleave', tip.hide);
		pin.addEventListener('click', function() { onSelectSn(o.serial_number); });
		svg.appendChild(pin);
	});

	var onuSelector = E('div', { class: 'ft-onu-pills' }, [
		E('span', { class: 'ft-note', style: 'margin:0 4px 0 0' }, [_('Optical link focus:')])
	].concat(onus.length ? onus.map(function(o, idx) {
		var m = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var active = focusOnu && focusOnu.serial_number === o.serial_number;
		return E('button', {
			type: 'button',
			class: 'ft-onu-pill' + (active ? ' is-active' : ''),
			click: function() { onSelectSn(o.serial_number); }
		}, [
			E('span', { class: 'ft-viz-dot', style: 'background:' + fttr.VIZ_COLORS[idx % fttr.VIZ_COLORS.length] }),
			m,
			E('span', { class: 'ft-mono', style: 'opacity:.8' }, [fttr.formatPower(o.optical_rx_power_dbm)])
		]);
	}) : [E('span', { class: 'ft-note', style: 'margin:0' }, [_('No registered ONUs')])]));

	var quickLinks = E('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' }, [
		focusOnu ? E('button', {
			type: 'button',
			class: 'btn cbi-button ft-btn-sm',
			click: function() { mib.showOnuDetails(focusOnu, 'basic'); }
		}, [_('Inspect OMCI / MIB')]) : null,
		E('a', {
			class: 'btn cbi-button ft-btn-sm',
			href: L.url('admin', 'network', 'fttr', 'hardware') + '#optical'
		}, [_('BOSA Telemetry & FEC')])
	]);

	var anyHigh = onus.some(function(o) { return fttr.isSubGatewayRxHigh(o.optical_rx_power_dbm); });
	return fttr.card(
		_('Bidirectional WDM Optical Waveguide & Budget Profile'),
		fttr.badge(
			!txOn ? _('Laser OFF') : (anyHigh ? _('High RX Advisory') : _('1490 / 1310 nm Live')),
			!txOn ? 'danger' : (anyHigh ? 'warn' : 'good')
		),
		[
			E('div', { class: 'ft-wdm-stage' }, [svg]),
			E('div', { class: 'ft-wdm-footer' }, [onuSelector, quickLinks])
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
	var txCol = tx != null && (tx < -6 || tx > 4) ? '#fb6340' : '#5e72e4';
	var biasCol = bias != null && bias >= 65 ? '#fb6340' : '#8965e0';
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
		fttr.badge(tr.model || 'BOSA DDMI', 'info'),
		[
			E('div', { class: 'ft-dial-grid' }, dials.map(function(d) { return buildArcDial(d, tip); })),
			calSeal
		]
	);
}

/* =========================================================================
 * 3. 16-Slot Polar Optical Constellation Radar + 4x4 Hardware Faceplate
 * ========================================================================= */
function radiusForRx(dbm) {
	var v = clamp(Number(dbm), -30, 0);
	/* Piecewise radial mapping:
	 *  0..-3 dBm  -> r 34..48  (Overload inner core)
	 * -3..-8 dBm  -> r 48..76  (High RX amber ring)
	 * -8..-25 dBm -> r 76..124 (Optimal emerald corridor)
	 * -25..-30dBm -> r 124..144 (Weak/LOS outer perimeter)
	 */
	if (v >= -3) return 34 + ((-v) / 3) * 14;
	if (v >= -8) return 48 + ((-v - 3) / 5) * 28;
	if (v >= -25) return 76 + ((-v - 8) / 17) * 48;
	return 124 + ((-v - 25) / 5) * 20;
}

function buildConstellationCard(status, platform, filterSn, onSelectSn, tip) {
	var onus = (status && status.sub_gateways) || [];
	var ports = (status && status.switch_ports) || [];
	var slotsTotal = Math.min(16, Math.max(ports.length, (platform && platform.onus && platform.onus.length) || 16));
	var tr = (status && status.optical_transceiver) || {};
	var txDbm = tr.tx_power_dbm != null && isFinite(Number(tr.tx_power_dbm)) ? Number(tr.tx_power_dbm) : null;

	var onuBySlot = {};
	var onuByIface = {};
	onus.forEach(function(o) {
		if (o.onu_id != null) onuBySlot[Number(o.onu_id)] = o;
		if (o.data_path && o.data_path.interface) onuByIface[o.data_path.interface] = o;
	});

	var S = 320, cx = 160, cy = 160;
	var svg = fttr.svgEl('svg', { class: 'ft-radar-svg', viewBox: '0 0 ' + S + ' ' + S });

	/* Concentric optical health annuli */
	svg.appendChild(fttr.svgEl('circle', { cx: cx, cy: cy, r: 144, fill: 'rgba(245,54,92,0.06)', stroke: '#f5365c', 'stroke-opacity': 0.35, 'stroke-dasharray': '3,3' }));
	svg.appendChild(fttr.svgEl('circle', { cx: cx, cy: cy, r: 124, fill: 'rgba(45,206,137,0.10)', stroke: '#2dce89', 'stroke-opacity': 0.55, 'stroke-width': 1.2 }));
	svg.appendChild(fttr.svgEl('circle', { cx: cx, cy: cy, r: 76, fill: 'rgba(251,99,64,0.10)', stroke: '#fb6340', 'stroke-opacity': 0.55, 'stroke-width': 1.2 }));
	svg.appendChild(fttr.svgEl('circle', { cx: cx, cy: cy, r: 48, fill: 'rgba(245,54,92,0.11)', stroke: '#f5365c', 'stroke-opacity': 0.45, 'stroke-dasharray': '2,2' }));

	/* Radial spokes & slot numbers 1..16 */
	for (var i = 0; i < slotsTotal; i++) {
		var ang = -90 + (i * 360 / slotsTotal);
		var pOut = polarXY(cx, cy, 144, ang);
		var pLbl = polarXY(cx, cy, 154, ang);
		var active = Boolean(onuBySlot[i]);
		svg.appendChild(fttr.svgEl('line', {
			x1: cx, y1: cy, x2: pOut.x, y2: pOut.y,
			stroke: active ? 'var(--ft-accent-line)' : 'var(--ft-border)',
			'stroke-opacity': active ? 0.45 : 0.7,
			'stroke-width': active ? 1.2 : 0.8
		}));
		svg.appendChild(fttr.svgEl('text', {
			x: pLbl.x, y: pLbl.y + 3, 'text-anchor': 'middle',
			fill: active ? 'var(--ft-text)' : 'var(--ft-muted)',
			'font-size': 9, 'font-weight': active ? 700 : 500, 'font-family': 'var(--ft-mono)'
		}, [String(i + 1)]));
	}

	/* Ring dBm labels along 45-degree diagonal */
	[
		{ r: 48, t: '-3', col: '#f5365c' },
		{ r: 76, t: '-8', col: '#fb6340' },
		{ r: 124, t: '-25', col: '#2dce89' }
	].forEach(function(rl) {
		var pt = polarXY(cx, cy, rl.r, 135);
		svg.appendChild(fttr.svgEl('text', {
			x: pt.x - 2, y: pt.y + 3, 'text-anchor': 'middle',
			fill: rl.col, 'font-size': 8.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
		}, [rl.t]));
	});

	/* Center OLT Core Hub */
	svg.appendChild(fttr.svgEl('circle', { cx: cx, cy: cy, r: 21, fill: 'var(--ft-surface)', stroke: 'var(--ft-accent-line)', 'stroke-width': 2 }));
	svg.appendChild(fttr.svgEl('text', {
		x: cx, y: cy + 3.5, 'text-anchor': 'middle',
		fill: 'var(--ft-accent)', 'font-size': 10, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
	}, ['OLT']));

	/* Plot Online ONUs on Constellation */
	onus.forEach(function(o, idx) {
		var slot = o.onu_id != null ? Number(o.onu_id) % slotsTotal : (idx % slotsTotal);
		var ang = -90 + (slot * 360 / slotsTotal);
		var rx = o.optical_rx_power_dbm != null && isFinite(Number(o.optical_rx_power_dbm)) ? Number(o.optical_rx_power_dbm) : -15;
		var rad = radiusForRx(rx);
		var pt = polarXY(cx, cy, rad, ang);
		var zone = fttr.opticalZone(rx);
		var col = zone.tone === 'good' ? '#2dce89' : (zone.tone === 'warn' ? '#fb6340' : '#f5365c');
		var model = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var isDim = Boolean(filterSn && filterSn !== o.serial_number);
		var isSel = Boolean(filterSn && filterSn === o.serial_number);

		var g = fttr.svgEl('g', { class: 'ft-radar-node' + (isDim ? ' is-dim' : '') }, [
			fttr.svgEl('line', {
				x1: cx, y1: cy, x2: pt.x, y2: pt.y,
				stroke: col, 'stroke-width': isSel ? 2.6 : 1.8, 'stroke-opacity': 0.85
			}),
			fttr.svgEl('circle', { cx: pt.x, cy: pt.y, r: isSel ? 12 : 9.5, fill: col, 'fill-opacity': 0.22 }),
			fttr.svgEl('circle', { cx: pt.x, cy: pt.y, r: 5.5, fill: col, stroke: '#fff', 'stroke-width': 1.8 })
		]);
		var lblX = clamp(pt.x + (pt.x >= cx ? 12 : -12), 48, S - 48);
		var lblY = clamp(pt.y + (pt.y >= cy ? 14 : -10), 20, S - 14);
		g.appendChild(fttr.svgEl('text', {
			x: lblX, y: lblY, 'text-anchor': pt.x >= cx ? 'start' : 'end',
			fill: 'var(--ft-text)', 'font-size': 10, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
		}, [truncLabel(model, 8) + ' ' + rx.toFixed(1)]));

		g.addEventListener('mousemove', function(ev) {
			tip.show(ev, model + ' · Slot ' + (slot + 1), [
				_('Optical RX: %s (%s)').format(fttr.formatPower(rx), zone.label),
				_('Optical TX: %s · Loss: %s').format(
					fttr.formatPower(o.optical_tx_power_dbm),
					txDbm != null ? ((txDbm - rx).toFixed(2) + ' dB') : '—'
				),
				_('Click to cross-filter · Double-click for OMCI/MIB')
			]);
		});
		g.addEventListener('mouseleave', tip.hide);
		g.addEventListener('click', function() { onSelectSn(o.serial_number); });
		g.addEventListener('dblclick', function() { mib.showOnuDetails(o, 'basic'); });
		svg.appendChild(g);
	});

	/* Right Half: 4x4 Interactive Optical SFP Faceplate */
	var faceplateItems = [];
	for (var p = 0; p < slotsTotal; p++) {
		(function(slotIdx) {
			var iface = 'fttr' + (slotIdx + 1);
			var sw = ports[slotIdx] || { interface: iface, carrier: false };
			var o = onuByIface[sw.interface || iface] || onuBySlot[slotIdx] || null;
			var isUp = Boolean(o && o.state === 'o5_operation') || Boolean(sw.carrier);
			var isWarn = Boolean(o && fttr.isSubGatewayRxHigh(o.optical_rx_power_dbm));
			var isSel = Boolean(o && filterSn && filterSn === o.serial_number);
			var cls = 'ft-sfp' + (isWarn ? ' is-warn' : (isUp ? ' is-up' : '')) + (isSel ? ' is-active' : '');
			var model = o ? ((o.identity && o.identity.equipment_id) || o.model || 'ONU') : _('Standby');
			var sub = o ? fttr.formatPower(o.optical_rx_power_dbm) : '—';

			var tile = E('div', {
				class: cls,
				click: o ? function() { onSelectSn(o.serial_number); } : null,
				dblclick: o ? function() { mib.showOnuDetails(o, 'basic'); } : null
			}, [
				E('div', { class: 'ft-sfp-top' }, [
					E('strong', { class: 'ft-mono', style: 'font-size:10.5px' }, [sw.interface || iface]),
					E('span', { class: 'ft-sfp-led' })
				]),
				E('div', { style: 'font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis' }, [model]),
				E('div', { class: 'ft-sfp-sub' }, [sub])
			]);
			tile.addEventListener('mousemove', function(ev) {
				if (o) {
					tip.show(ev, (sw.interface || iface) + ' · ' + model, [
						_('SN: %s · %s').format(o.serial_number, fttr.stateMeta(o.state).label),
						_('RX: %s · TX: %s').format(fttr.formatPower(o.optical_rx_power_dbm), fttr.formatPower(o.optical_tx_power_dbm)),
						_('Click to filter · Double-click for OMCI/MIB')
					]);
				} else {
					tip.show(ev, (sw.interface || iface) + ' · ' + _('Standby Slot'), [
						_('No optical sub-gateway currently bound to this PON slot.')
					]);
				}
			});
			tile.addEventListener('mouseleave', tip.hide);
			faceplateItems.push(tile);
		})(p);
	}

	var onlineCount = onus.filter(function(o) { return o.state === 'o5_operation'; }).length;
	return fttr.card(
		_('16-Slot Polar Optical Constellation & Port Faceplate'),
		fttr.badge(_('%d / %d O5 active').format(onlineCount, slotsTotal), onlineCount ? 'good' : ''),
		[
			E('div', { class: 'ft-constellation-split' }, [
				E('div', { class: 'ft-radar-wrap' }, [
					svg,
					E('div', { class: 'ft-note', style: 'margin:2px 0 0;font-size:10.5px;text-align:center' }, [
						_('Center = Strong/High RX · Green Ring = Optimal (-8 ~ -25 dBm)')
					])
				]),
				E('div', { style: 'display:flex;flex-direction:column;gap:8px;min-width:0' }, [
					E('div', { class: 'ft-faceplate' }, faceplateItems),
					E('p', { class: 'ft-note', style: 'margin:0' }, [
						_('Click any active slot or radar node to cross-filter; double-click to inspect OMCI/MIB.')
					])
				])
			])
		]
	);
}

/* =========================================================================
 * 4. Mirror-Axis Bidirectional Rate Equalizer & Cumulative Ratio Spectrum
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
 * 5. 5-Stage ONU Protocol Lifecycle Pipeline (Physical → Cloud/TR-069)
 * ========================================================================= */
function buildProtocolPipelineCard(status, ponStatus, peStatus, filterSn, onSelectSn, tip) {
	var onus = (status && status.sub_gateways) || [];
	var visible = filterSn
		? onus.filter(function(o) { return o.serial_number === filterSn; })
		: onus.slice(0, 3);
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
				click: function() { mib.showOnuDetails(o, 'basic'); },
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
				click: function() { mib.showOnuDetails(o, 'mib'); },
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
 * Main View Controller
 * ========================================================================= */
return view.extend({
	load: function() {
		return Promise.all([
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			fttr.api.getCapabilities().catch(function() { return null; }),
			fttr.api.getStatus().catch(function() { return null; }),
			fttr.api.opticalStatus().catch(function() { return null; }),
			fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
			fttr.api.getRtl9617cPeStatus().catch(function() { return null; }),
			fttr.api.getNetworkDevices().catch(function() { return null; }),
			fttr.api.getTopology().catch(function() { return null; })
		]);
	},

	render: function(initial) {
		fttr.ensureCss();
		var platform = initial[0];
		var capabilities = initial[1];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var tip = fttr.createTooltip();

		var activeTab = 'deck';
		var filterSn = null;
		var samples = [];
		var ddmiHist = { temp: [], vcc: [], bias: [], tx: [] };
		var prevBytes = null;
		var prevTime = 0;
		var pollCount = 0;
		var cachedTopo = { snapshotId: null, clientsByOnu: {}, totalClients: 0 };

		var opticalCtrl = widgets.createOpticalControl(platform);

		var ribbonMount = E('div', { class: 'ft-ribbon' });
		var tabsMount = E('div', {});
		var filterMount = E('div', {});
		var deckMount = E('div', {});
		var portsMount = E('div', {});
		var offloadMount = E('div', {});
		var latestPayload = null;

		function refreshTopologyClients(topo) {
			if (!topo || !topo.snapshot_id) return Promise.resolve(cachedTopo);
			var onuNodes = (topo.nodes || []).filter(function(n) { return n.detail && n.detail.kind === 'onu'; });
			if (!onuNodes.length) {
				cachedTopo = { snapshotId: topo.snapshot_id, clientsByOnu: {}, totalClients: 0 };
				return Promise.resolve(cachedTopo);
			}
			return Promise.all(onuNodes.map(function(node) {
				return fttr.api.getTopologyClients(node.id, topo.snapshot_id, null, 20).then(function(res) {
					return { sn: node.detail.serial_number, clients: (res && (res.clients || res.items)) || [] };
				}).catch(function() {
					return { sn: node.detail.serial_number, clients: [] };
				});
			})).then(function(rows) {
				var map = {};
				var sum = 0;
				rows.forEach(function(r) {
					if (r.sn) {
						map[r.sn] = r.clients;
						sum += r.clients.length;
					}
				});
				cachedTopo = { snapshotId: topo.snapshot_id, clientsByOnu: map, totalClients: sum };
				return cachedTopo;
			});
		}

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
			if (latestPayload) renderAll(latestPayload);
		}

		function switchTab(id) {
			activeTab = id;
			deckMount.style.display = id === 'deck' ? '' : 'none';
			portsMount.style.display = id === 'ports' ? '' : 'none';
			offloadMount.style.display = id === 'offload' ? '' : 'none';
			if (latestPayload) renderTabs(latestPayload);
		}

		function renderTabs(data) {
			var showOffload = Boolean(isTyfza1 || data.ponStatus || data.peStatus);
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

		function renderAll(data) {
			latestPayload = data;
			var status = data.status || {};
			var optical = data.optical || null;
			var ponStatus = data.ponStatus || null;
			var peStatus = data.peStatus || null;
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
			} else {
				var prov = status.provisioning || {};
				offTile = ribbonTile(
					'AC', prov.enabled ? 'good' : '',
					_('Provisioning & ACS'),
					prov.enabled ? _('Enabled') : _('Disabled'),
					_('Mode %s · %d devices').format(fttr.text(prov.mode), ((prov.devices) || []).length)
				);
			}

			ribbonMount.replaceChildren(
				ribbonTile(
					'TX', tr.tx_enabled === false ? 'warn' : 'good',
					_('Controller BOSA'),
					(tr.model || 'BOSA') + ' · ' + fttr.formatPower(tr.tx_power_dbm),
					(tempVal != null ? (tempVal.toFixed(1) + ' °C') : '—') + ' · ' +
						(tr.wavelength_tx_nm || 1490) + '/' + (tr.wavelength_rx_nm || 1310) + ' nm'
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
						click: function() { mib.showOnuDetails(selOnu, 'basic'); }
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

			/* Asymmetric 12-Col Optical Instrument Bento Deck */
			deckMount.replaceChildren(
				E('div', { class: 'ft-bento' }, [
					E('div', { class: 'ft-span-12' }, [
						buildWdmWaveguideCard(status, platform, filterSn, setFilterSn, tip)
					]),
					E('div', { class: 'ft-span-5' }, [
						buildBosaDialsCard(tr, ddmiHist, tip)
					]),
					E('div', { class: 'ft-span-7' }, [
						buildConstellationCard(status, platform, filterSn, setFilterSn, tip)
					]),
					E('div', { class: 'ft-span-6' }, [
						buildMirrorEqualizerCard(samples, onus, filterSn, setFilterSn, tip)
					]),
					E('div', { class: 'ft-span-6' }, [
						buildProtocolPipelineCard(status, ponStatus, peStatus, filterSn, setFilterSn, tip)
					])
				]),
				opticalCtrl.element
			);

			portsMount.replaceChildren(
				fttr.card(_('Registered Sub-Gateways'), fttr.badge(_('%d online').format(onlineOnus.length), onlineOnus.length ? 'good' : ''), [
					widgets.renderOnuTable(onus, { filterSn: filterSn, onFilter: setFilterSn })
				]),
				fttr.card(_('Logical FTTR Port Matrix (fttr1–fttr%d)').format((status.switch_ports || []).length || slotsTotal), fttr.badge(_('%d UP').format(onlineOnus.length), 'info'), [
					widgets.renderPortMatrix(status.switch_ports, status.downstream, onus, tip)
				])
			);

			offloadMount.replaceChildren(widgets.renderRtl9617cOffload(ponStatus, peStatus));
		}

		var liveMount = E('div', {}, [ribbonMount, tabsMount, filterMount, deckMount, portsMount, offloadMount]);
		switchTab('deck');

		var initialData = {
			status: initial[2],
			optical: initial[3],
			ponStatus: initial[4],
			peStatus: initial[5],
			netDevs: initial[6]
		};
		if (initial[7]) {
			refreshTopologyClients(initial[7]).then(function() {
				if (latestPayload) renderAll(latestPayload);
			});
		}

		function fetchAll() {
			pollCount++;
			var tasks = [
				fttr.api.getStatus(),
				fttr.api.opticalStatus().catch(function() { return null; }),
				fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
				fttr.api.getRtl9617cPeStatus().catch(function() { return null; }),
				fttr.api.getNetworkDevices().catch(function() { return null; })
			];
			if (pollCount % 3 === 0)
				tasks.push(fttr.api.getTopology().catch(function() { return null; }));

			return Promise.all(tasks).then(function(res) {
				var payload = {
					status: res[0],
					optical: res[1],
					ponStatus: res[2],
					peStatus: res[3],
					netDevs: res[4]
				};
				if (res[5]) {
					return refreshTopologyClients(res[5]).then(function() { return payload; });
				}
				return payload;
			});
		}

		var eyebrow = isTyfza1
			? _('RTL9617C / Tianyi TYFZA1 · Optical Instrument Deck')
			: _('FTTR Controller · Optical Instrument Deck');
		var subtitle = isTyfza1
			? _('Bidirectional 1490/1310 nm WDM fiber profile, BOSA precision arc gauges, 16-slot polar optical constellation, mirror pulse equalizer, and 5-stage ONU lifecycle.')
			: _('Bidirectional WDM optical waveguide profile, BOSA precision arc gauges, 16-slot polar constellation radar, and real-time ONU lifecycle diagnostics.');

		return fttr.setupLivePage(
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
				initialData: initialData,
				extraControls: [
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
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
