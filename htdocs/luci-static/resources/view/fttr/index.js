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

function miniSparkSvg(values, color) {
	var W = 120, H = 26;
	var vals = (values || []).filter(function(v) { return v != null && isFinite(v); });
	if (vals.length < 2)
		return fttr.svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%;height:24px;display:block' }, [
			fttr.svgEl('line', { x1: 2, y1: H / 2, x2: W - 2, y2: H / 2, stroke: color, 'stroke-opacity': 0.35, 'stroke-dasharray': '3,3' })
		]);
	var minV = Math.min.apply(null, vals);
	var maxV = Math.max.apply(null, vals);
	var span = Math.max(0.01, maxV - minV);
	var pts = vals.map(function(v, i) {
		var x = 2 + (i / (vals.length - 1)) * (W - 4);
		var y = H - 3 - ((v - minV) / span) * (H - 6);
		return x.toFixed(1) + ',' + y.toFixed(1);
	});
	return fttr.svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, style: 'width:100%;height:24px;display:block' }, [
		fttr.svgEl('polyline', {
			points: pts.join(' '),
			fill: 'none',
			stroke: color,
			'stroke-width': 1.8,
			'stroke-linejoin': 'round',
			'stroke-linecap': 'round'
		})
	]);
}

function buildThroughputChart(samples, onus, filterSn, onSelectSn, tip) {
	var W = 780, H = 206;
	var padL = 56, padR = 16, padT = 18, padB = 26;
	var plotW = W - padL - padR;
	var plotH = H - padT - padB;

	var list = samples || [];
	var latest = list.length ? list[list.length - 1] : { dsBps: 0, usBps: 0, ts: '' };
	var maxBps = 10000;
	list.forEach(function(s) {
		var ds = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].dsBps) || 0) : s.dsBps;
		var us = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].usBps) || 0) : s.usBps;
		if (ds > maxBps) maxBps = ds;
		if (us > maxBps) maxBps = us;
	});
	maxBps = maxBps * 1.18;

	var svg = fttr.svgEl('svg', { class: 'ft-viz-svg ft-viz-svg-spark', viewBox: '0 0 ' + W + ' ' + H });
	var defs = fttr.svgEl('defs', {}, [
		fttr.svgEl('linearGradient', { id: 'ft-ds-grad', x1: '0', y1: '0', x2: '0', y2: '1' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#2dce89', 'stop-opacity': '0.35' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#2dce89', 'stop-opacity': '0.02' })
		]),
		fttr.svgEl('linearGradient', { id: 'ft-us-grad', x1: '0', y1: '0', x2: '0', y2: '1' }, [
			fttr.svgEl('stop', { offset: '0%', 'stop-color': '#5e72e4', 'stop-opacity': '0.32' }),
			fttr.svgEl('stop', { offset: '100%', 'stop-color': '#5e72e4', 'stop-opacity': '0.02' })
		])
	]);
	svg.appendChild(defs);

	for (var g = 0; g <= 3; g++) {
		var gy = padT + (plotH * g / 3);
		var gVal = maxBps * (1 - g / 3);
		svg.appendChild(fttr.svgEl('line', {
			x1: padL, y1: gy, x2: W - padR, y2: gy,
			stroke: 'var(--ft-border)', 'stroke-dasharray': g === 3 ? 'none' : '3,3', 'stroke-width': 1
		}));
		svg.appendChild(fttr.svgEl('text', {
			x: padL - 7, y: gy + 3.5, 'text-anchor': 'end',
			fill: 'var(--ft-muted)', 'font-size': 10, 'font-family': 'var(--ft-mono)'
		}, [fttr.formatBps(gVal)]));
	}

	var xs = [];
	var dsPts = [];
	var usPts = [];
	var n = list.length;
	for (var i = 0; i < n; i++) {
		var s = list[i];
		var x = n === 1 ? (padL + plotW) : (padL + (i / (n - 1)) * plotW);
		var dsV = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].dsBps) || 0) : s.dsBps;
		var usV = filterSn ? ((s.perOnu[filterSn] && s.perOnu[filterSn].usBps) || 0) : s.usBps;
		var yDs = padT + plotH - (Math.min(dsV, maxBps) / maxBps) * plotH;
		var yUs = padT + plotH - (Math.min(usV, maxBps) / maxBps) * plotH;
		xs.push({ x: x, yDs: yDs, yUs: yUs, dsV: dsV, usV: usV, ts: s.ts });
		dsPts.push(x.toFixed(1) + ',' + yDs.toFixed(1));
		usPts.push(x.toFixed(1) + ',' + yUs.toFixed(1));
	}

	if (n >= 2) {
		var baseY = (padT + plotH).toFixed(1);
		svg.appendChild(fttr.svgEl('path', {
			d: 'M ' + xs[0].x.toFixed(1) + ',' + baseY + ' L ' + dsPts.join(' L ') + ' L ' + xs[n - 1].x.toFixed(1) + ',' + baseY + ' Z',
			fill: 'url(#ft-ds-grad)'
		}));
		svg.appendChild(fttr.svgEl('path', {
			d: 'M ' + xs[0].x.toFixed(1) + ',' + baseY + ' L ' + usPts.join(' L ') + ' L ' + xs[n - 1].x.toFixed(1) + ',' + baseY + ' Z',
			fill: 'url(#ft-us-grad)'
		}));
		svg.appendChild(fttr.svgEl('polyline', {
			points: dsPts.join(' '), fill: 'none', stroke: '#2dce89', 'stroke-width': 2.2, 'stroke-linejoin': 'round'
		}));
		svg.appendChild(fttr.svgEl('polyline', {
			points: usPts.join(' '), fill: 'none', stroke: '#5e72e4', 'stroke-width': 2.2, 'stroke-linejoin': 'round'
		}));
	} else if (n === 1) {
		svg.appendChild(fttr.svgEl('circle', { cx: xs[0].x, cy: xs[0].yDs, r: 4, fill: '#2dce89' }));
		svg.appendChild(fttr.svgEl('circle', { cx: xs[0].x, cy: xs[0].yUs, r: 4, fill: '#5e72e4' }));
	}

	if (n >= 1) {
		svg.appendChild(fttr.svgEl('text', {
			x: padL, y: H - 6, fill: 'var(--ft-muted)', 'font-size': 10, 'font-family': 'var(--ft-mono)'
		}, [list[0].ts || '']));
		svg.appendChild(fttr.svgEl('text', {
			x: W - padR, y: H - 6, 'text-anchor': 'end', fill: 'var(--ft-muted)', 'font-size': 10, 'font-family': 'var(--ft-mono)'
		}, [latest.ts || '']));
	}

	var crossLine = fttr.svgEl('line', {
		x1: 0, y1: padT, x2: 0, y2: padT + plotH,
		stroke: 'var(--ft-muted)', 'stroke-dasharray': '3,3', 'stroke-width': 1, style: 'display:none'
	});
	var dotDs = fttr.svgEl('circle', { r: 4.5, fill: '#2dce89', stroke: '#fff', 'stroke-width': 2, style: 'display:none' });
	var dotUs = fttr.svgEl('circle', { r: 4.5, fill: '#5e72e4', stroke: '#fff', 'stroke-width': 2, style: 'display:none' });
	var overlay = fttr.svgEl('rect', {
		x: padL, y: padT, width: plotW, height: plotH, fill: 'transparent', style: 'cursor:crosshair'
	});
	svg.appendChild(crossLine);
	svg.appendChild(dotDs);
	svg.appendChild(dotUs);
	svg.appendChild(overlay);

	overlay.addEventListener('mousemove', function(ev) {
		if (!xs.length) return;
		var rect = svg.getBoundingClientRect();
		var relX = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * W;
		var best = xs[0];
		var bestDist = Math.abs(relX - best.x);
		for (var j = 1; j < xs.length; j++) {
			var d = Math.abs(relX - xs[j].x);
			if (d < bestDist) { bestDist = d; best = xs[j]; }
		}
		crossLine.setAttribute('x1', best.x);
		crossLine.setAttribute('x2', best.x);
		crossLine.style.display = '';
		dotDs.setAttribute('cx', best.x);
		dotDs.setAttribute('cy', best.yDs);
		dotDs.style.display = '';
		dotUs.setAttribute('cx', best.x);
		dotUs.setAttribute('cy', best.yUs);
		dotUs.style.display = '';
		tip.show(ev, _('FTTR Throughput · %s').format(best.ts || _('Live')), [
			_('Downstream (↓ OLT→ONU): %s').format(fttr.formatBps(best.dsV)),
			_('Upstream (↑ ONU→OLT): %s').format(fttr.formatBps(best.usV)),
			_('Combined: %s').format(fttr.formatBps(best.dsV + best.usV))
		]);
	});
	overlay.addEventListener('mouseleave', function() {
		crossLine.style.display = 'none';
		dotDs.style.display = 'none';
		dotUs.style.display = 'none';
		tip.hide();
	});

	var curDs = filterSn ? ((latest.perOnu && latest.perOnu[filterSn] && latest.perOnu[filterSn].dsBps) || 0) : (latest.dsBps || 0);
	var curUs = filterSn ? ((latest.perOnu && latest.perOnu[filterSn] && latest.perOnu[filterSn].usBps) || 0) : (latest.usBps || 0);

	var tickers = (onus || []).map(function(o, idx) {
		var rec = (latest.perOnu && latest.perOnu[o.serial_number]) || { dsBps: 0, usBps: 0 };
		var model = (o.identity && o.identity.equipment_id) || o.model || o.serial_number;
		var color = fttr.VIZ_COLORS[idx % fttr.VIZ_COLORS.length];
		return E('button', {
			type: 'button',
			class: 'ft-viz-ticker' + (filterSn === o.serial_number ? ' is-active' : ''),
			click: function() { onSelectSn(o.serial_number); }
		}, [
			E('span', { class: 'ft-viz-dot', style: 'background:' + color }),
			E('strong', {}, [model]),
			E('span', { class: 'ft-mono', style: 'color:var(--ft-muted)' }, [
				'↓' + fttr.formatBps(rec.dsBps) + ' · ↑' + fttr.formatBps(rec.usBps)
			])
		]);
	});

	return fttr.card(
		_('Live FTTR PON Throughput Curve'),
		fttr.badge(_('%d samples').format(list.length), 'info'),
		[
			E('div', { class: 'ft-viz-spark-meta' }, [
				E('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
					E('span', { class: 'ft-viz-dot', style: 'background:#2dce89' }),
					_('Downstream ↓'),
					E('strong', { class: 'ft-mono' }, [fttr.formatBps(curDs)])
				]),
				E('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
					E('span', { class: 'ft-viz-dot', style: 'background:#5e72e4' }),
					_('Upstream ↑'),
					E('strong', { class: 'ft-mono' }, [fttr.formatBps(curUs)])
				]),
				E('span', { class: 'ft-note', style: 'margin:0 0 0 auto' }, [
					filterSn ? _('Filtered ONU') : _('All FTTR ports aggregate')
				])
			]),
			E('div', { class: 'ft-viz-inner' }, [svg]),
			E('div', { class: 'ft-viz-ticker-row' }, [
				E('span', { class: 'ft-note ft-viz-ticker-lbl' }, [_('Active ONUs:')]),
				E('div', { class: 'ft-viz-ticker-list' }, tickers.length ? tickers : [E('span', { class: 'ft-note' }, [_('No online ONUs')])])
			])
		]
	);
}

function buildOpticalHealthChart(tr, onus, ddmiHist, filterSn, onSelectSn, tip) {
	var W = 780, H = 104;
	var padL = 24, padR = 24;
	var barY = 46, barH = 14;
	var minDbm = -30, maxDbm = 2;
	function xFor(dbm) {
		var clamped = Math.max(minDbm, Math.min(maxDbm, Number(dbm)));
		return padL + ((clamped - minDbm) / (maxDbm - minDbm)) * (W - padL - padR);
	}

	var zones = [
		{ from: -30, to: -27, color: '#f5365c', label: _('Weak') },
		{ from: -27, to: -25, color: '#fb6340', label: _('Margin') },
		{ from: -25, to: -8, color: '#2dce89', label: _('Optimal (-25 ~ -8 dBm)') },
		{ from: -8, to: -3, color: '#f59e0b', label: _('Strong') },
		{ from: -3, to: 2, color: '#f5365c', label: _('Overload') }
	];

	var svg = fttr.svgEl('svg', { class: 'ft-viz-svg ft-viz-svg-scale', viewBox: '0 0 ' + W + ' ' + H });
	zones.forEach(function(z) {
		var x1 = xFor(z.from);
		var x2 = xFor(z.to);
		svg.appendChild(fttr.svgEl('rect', {
			x: x1, y: barY, width: Math.max(2, x2 - x1), height: barH,
			fill: z.color, 'fill-opacity': 0.28, stroke: z.color, 'stroke-opacity': 0.5, rx: 3
		}));
	});

	[-30, -27, -25, -20, -15, -10, -8, -3, 0, 2].forEach(function(tick) {
		var tx = xFor(tick);
		svg.appendChild(fttr.svgEl('line', { x1: tx, y1: barY + barH, x2: tx, y2: barY + barH + 5, stroke: 'var(--ft-muted)', 'stroke-width': 1 }));
		svg.appendChild(fttr.svgEl('text', {
			x: tx, y: barY + barH + 17, 'text-anchor': 'middle',
			fill: 'var(--ft-muted)', 'font-size': 10, 'font-family': 'var(--ft-mono)'
		}, [tick > 0 ? ('+' + tick) : String(tick)]));
	});

	var txDbm = tr && tr.tx_power_dbm != null ? Number(tr.tx_power_dbm) : null;
	if (txDbm != null && isFinite(txDbm)) {
		var txX = xFor(txDbm);
		var gTx = fttr.svgEl('g', { style: 'cursor:pointer' }, [
			fttr.svgEl('polygon', {
				points: txX + ',' + (barY - 2) + ' ' + (txX - 6) + ',' + (barY - 12) + ' ' + (txX + 6) + ',' + (barY - 12),
				fill: '#5e72e4', stroke: '#fff', 'stroke-width': 1.4
			}),
			fttr.svgEl('text', {
				x: Math.min(W - 60, Math.max(60, txX)), y: 18, 'text-anchor': 'middle',
				fill: '#5e72e4', 'font-size': 10.5, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
			}, ['OLT TX ' + txDbm.toFixed(2) + ' dBm'])
		]);
		gTx.addEventListener('mousemove', function(ev) {
			tip.show(ev, _('Controller BOSA TX · %s').format((tr && tr.model) || 'BOSA'), [
				_('Transmit power: %s').format(fttr.formatPower(txDbm)),
				_('Wavelength: %s / %s nm').format(fttr.text(tr && tr.wavelength_tx_nm), fttr.text(tr && tr.wavelength_rx_nm)),
				_('Temperature: %s °C · Bias: %s mA').format(
					tr && tr.temperature_celsius != null ? tr.temperature_celsius.toFixed(1) : '—',
					tr && tr.laser_bias_current_ma != null ? tr.laser_bias_current_ma.toFixed(1) : '—'
				)
			]);
		});
		gTx.addEventListener('mouseleave', tip.hide);
		svg.appendChild(gTx);
	}

	(onus || []).forEach(function(o, idx) {
		if (o.optical_rx_power_dbm == null || !isFinite(Number(o.optical_rx_power_dbm))) return;
		var rx = Number(o.optical_rx_power_dbm);
		var rxX = xFor(rx);
		var zone = fttr.opticalZone(rx);
		var fill = zone.tone === 'good' ? '#2dce89' : (zone.tone === 'warn' ? '#fb6340' : '#f5365c');
		var model = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var loss = (txDbm != null && isFinite(txDbm)) ? (txDbm - rx).toFixed(2) + ' dB' : '—';
		var isDim = filterSn && filterSn !== o.serial_number;
		var gOnu = fttr.svgEl('g', { style: 'cursor:pointer;opacity:' + (isDim ? 0.3 : 1) }, [
			fttr.svgEl('circle', { cx: rxX, cy: barY + barH / 2, r: 6.5, fill: fill, stroke: '#fff', 'stroke-width': 2 }),
			fttr.svgEl('text', {
				x: Math.min(W - 64, Math.max(64, rxX)), y: barY + barH + 34 + (idx % 2) * 11,
				'text-anchor': 'middle', fill: 'var(--ft-text)', 'font-size': 10.5, 'font-weight': 600, 'font-family': 'var(--ft-mono)'
			}, [model + ' ' + rx.toFixed(2) + ' dBm'])
		]);
		gOnu.addEventListener('mousemove', function(ev) {
			tip.show(ev, model + ' · ' + o.serial_number, [
				_('ONU Receive power: %s (%s)').format(fttr.formatPower(rx), zone.label),
				_('ONU Transmit power: %s').format(fttr.formatPower(o.optical_tx_power_dbm)),
				_('Estimated optical link loss: %s').format(loss),
				o.equalization_delay_bits != null ? _('EqD: %d bits').format(o.equalization_delay_bits) : null
			]);
		});
		gOnu.addEventListener('mouseleave', tip.hide);
		gOnu.addEventListener('click', function() { onSelectSn(o.serial_number); });
		svg.appendChild(gOnu);
	});

	var temp = tr && tr.temperature_celsius != null ? Number(tr.temperature_celsius) : null;
	var vcc = tr && tr.vcc_voltage != null ? Number(tr.vcc_voltage) : null;
	var bias = tr && tr.laser_bias_current_ma != null ? Number(tr.laser_bias_current_ma) : null;
	var ddmiTiles = [
		{
			label: _('BOSA Temperature'),
			val: temp != null ? (temp.toFixed(1) + ' °C') : '—',
			pct: temp != null ? temp : 0, max: 85,
			tone: temp != null && temp >= 70 ? 'danger' : (temp != null && temp >= 58 ? 'warn' : 'good'),
			color: '#fb6340', hist: ddmiHist.temp
		},
		{
			label: _('Supply Voltage (Vcc)'),
			val: vcc != null ? (vcc.toFixed(3) + ' V') : '—',
			pct: vcc != null ? vcc : 0, max: 3.6,
			tone: 'info',
			color: '#11cdef', hist: ddmiHist.vcc
		},
		{
			label: _('Laser Bias Current'),
			val: bias != null ? (bias.toFixed(1) + ' mA') : '—',
			pct: bias != null ? bias : 0, max: 80,
			tone: 'accent',
			color: '#8965e0', hist: ddmiHist.bias
		},
		{
			label: _('Controller TX Power'),
			val: txDbm != null ? (txDbm.toFixed(2) + ' dBm') : '—',
			pct: txDbm != null ? Math.max(0, txDbm + 10) : 0, max: 15,
			tone: 'good',
			color: '#2dce89', hist: ddmiHist.tx
		}
	].map(function(t) {
		return E('div', { class: 'ft-ddmi-tile' }, [
			E('div', { class: 'ft-ddmi-top' }, [
				E('span', {}, [t.label]),
				E('span', { class: 'ft-ddmi-val' }, [t.val])
			]),
			fttr.meterBar(t.pct, t.max, t.tone),
			miniSparkSvg(t.hist, t.color)
		]);
	});

	var anyHighRx = (onus || []).some(function(o) { return fttr.isSubGatewayRxHigh(o.optical_rx_power_dbm); });
	return fttr.card(
		_('Optical Power Budget & BOSA DDMI'),
		fttr.badge(
			anyHighRx ? _('High RX Detected') : ((tr && tr.model) ? (tr.model + ' · ' + _('Calibrated')) : _('Optical Scale')),
			anyHighRx ? 'warn' : 'good'
		),
		[
			E('div', { class: 'ft-viz-inner' }, [svg]),
			E('div', { class: 'ft-ddmi-grid' }, ddmiTiles)
		]
	);
}

function buildTrafficDonutChart(onus, filterSn, onSelectSn, tip) {
	var list = onus || [];
	var slices = [];
	if (list.length === 1) {
		var o0 = list[0];
		var dp0 = o0.data_path || {};
		var m0 = (o0.identity && o0.identity.equipment_id) || o0.model || o0.serial_number;
		var ds0 = Number(dp0.tx_bytes || 0);
		var us0 = Number(dp0.rx_bytes || 0);
		slices.push({ id: o0.serial_number + ':ds', sn: o0.serial_number, label: m0 + ' · ' + _('Downstream ↓'), bytes: ds0, rx: 0, tx: ds0, color: '#2dce89' });
		slices.push({ id: o0.serial_number + ':us', sn: o0.serial_number, label: m0 + ' · ' + _('Upstream ↑'), bytes: us0, rx: us0, tx: 0, color: '#5e72e4' });
	} else {
		list.forEach(function(o, idx) {
			var dp = o.data_path || {};
			var m = (o.identity && o.identity.equipment_id) || o.model || o.serial_number;
			var rx = Number(dp.rx_bytes || 0);
			var tx = Number(dp.tx_bytes || 0);
			slices.push({
				id: o.serial_number,
				sn: o.serial_number,
				label: m + ' (' + (dp.interface || ('ONU ' + o.onu_id)) + ')',
				bytes: rx + tx,
				rx: rx,
				tx: tx,
				color: fttr.VIZ_COLORS[idx % fttr.VIZ_COLORS.length]
			});
		});
		slices.sort(function(a, b) { return b.bytes - a.bytes; });
	}

	var total = slices.reduce(function(acc, s) { return acc + s.bytes; }, 0);
	var R = 68, C = 2 * Math.PI * R;
	var svg = fttr.svgEl('svg', { class: 'ft-viz-svg ft-viz-svg-donut', viewBox: '0 0 200 200' });
	svg.appendChild(fttr.svgEl('circle', { cx: 100, cy: 100, r: R, fill: 'none', stroke: 'var(--ft-inset)', 'stroke-width': 22 }));

	var centerVal = fttr.svgEl('text', {
		x: 100, y: 97, 'text-anchor': 'middle', fill: 'var(--ft-text)',
		'font-size': 15, 'font-weight': 700, 'font-family': 'var(--ft-mono)'
	}, [fttr.formatBytes(total)]);
	var centerSub = fttr.svgEl('text', {
		x: 100, y: 115, 'text-anchor': 'middle', fill: 'var(--ft-muted)', 'font-size': 11
	}, [_('Total FTTR')]);

	var sliceEls = [];
	var legEls = [];
	var offset = 0;

	function setHover(activeIdx) {
		sliceEls.forEach(function(el, i) {
			el.classList.toggle('is-hi', i === activeIdx);
			el.classList.toggle('is-dim', activeIdx >= 0 && i !== activeIdx);
		});
		legEls.forEach(function(el, i) {
			el.classList.toggle('is-active', i === activeIdx || (activeIdx < 0 && filterSn && slices[i].sn === filterSn));
		});
		if (activeIdx >= 0 && slices[activeIdx]) {
			var sl = slices[activeIdx];
			var pct = total > 0 ? ((sl.bytes / total) * 100).toFixed(1) + '%' : '0%';
			centerVal.textContent = fttr.formatBytes(sl.bytes);
			centerSub.textContent = truncLabel(sl.label, 14) + ' · ' + pct;
		} else {
			centerVal.textContent = fttr.formatBytes(total);
			centerSub.textContent = _('Total FTTR');
		}
	}

	if (total > 0) {
		slices.forEach(function(sl, idx) {
			var frac = sl.bytes / total;
			if (frac <= 0) return;
			var len = Math.max(2, frac * C - 1.5);
			var circ = fttr.svgEl('circle', {
				class: 'ft-viz-slice',
				cx: 100, cy: 100, r: R, fill: 'none',
				stroke: sl.color, 'stroke-width': 22,
				'stroke-dasharray': len.toFixed(2) + ' ' + C.toFixed(2),
				'stroke-dashoffset': (-offset).toFixed(2),
				transform: 'rotate(-90 100 100)'
			});
			offset += frac * C;
			circ.addEventListener('mousemove', function(ev) {
				setHover(idx);
				tip.show(ev, sl.label, [
					_('Traffic: %s (%s%%)').format(fttr.formatBytes(sl.bytes), ((sl.bytes / total) * 100).toFixed(1)),
					list.length > 1 ? (_('↓ %s · ↑ %s').format(fttr.formatBytes(sl.tx), fttr.formatBytes(sl.rx))) : null,
					_('Click to cross-filter ONU')
				]);
			});
			circ.addEventListener('mouseleave', function() { setHover(-1); tip.hide(); });
			circ.addEventListener('click', function() { onSelectSn(sl.sn); });
			sliceEls[idx] = circ;
			svg.appendChild(circ);
		});
	}
	svg.appendChild(centerVal);
	svg.appendChild(centerSub);

	var legend = E('div', { class: 'ft-viz-legend' }, slices.map(function(sl, idx) {
		var pct = total > 0 ? ((sl.bytes / total) * 100).toFixed(1) + '%' : '0%';
		var item = E('div', {
			class: 'ft-viz-leg-item' + (filterSn && filterSn === sl.sn ? ' is-active' : ''),
			click: function() { onSelectSn(sl.sn); }
		}, [
			E('span', { class: 'ft-viz-dot', style: 'background:' + sl.color }),
			E('span', { style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap' }, [sl.label]),
			E('span', { class: 'ft-mono', style: 'color:var(--ft-muted)' }, [fttr.formatBytes(sl.bytes) + ' (' + pct + ')'])
		]);
		item.addEventListener('mouseenter', function() { setHover(idx); });
		item.addEventListener('mouseleave', function() { setHover(-1); });
		legEls[idx] = item;
		return item;
	}));

	return fttr.card(
		list.length === 1 ? _('FTTR Direction Traffic Share') : _('Per-ONU Traffic Composition'),
		fttr.badge(fttr.formatBytes(total), 'accent'),
		[
			slices.length
				? E('div', { class: 'ft-viz-donut-layout' }, [svg, legend])
				: E('p', { class: 'ft-note' }, [_('No FTTR ONU traffic counters available yet.')])
		]
	);
}

function buildSankeyChart(status, topoData, platform, filterSn, onSelectSn, tip) {
	var W = 780, H = 292;
	var colX = [16, 304, 580];
	var nodeW = 184;
	var onus = status.sub_gateways || [];
	var tr = status.optical_transceiver || {};
	var ctrlLabel = (platform && platform.vendor && platform.model) ? (platform.vendor + ' ' + platform.model) : _('FTTR Controller');
	var ctrlSub = (tr.model || 'OLT') + ' · ' + fttr.formatPower(tr.tx_power_dbm);

	var rightNodes = [];
	var clientsByOnu = (topoData && topoData.clientsByOnu) || {};
	onus.forEach(function(o, idx) {
		var cls = clientsByOnu[o.serial_number] || [];
		var color = fttr.VIZ_COLORS[idx % fttr.VIZ_COLORS.length];
		if (cls.length) {
			cls.slice(0, 5).forEach(function(c) {
				var ip = c.ip || (Array.isArray(c.addresses) && c.addresses[0]) || '';
				rightNodes.push({
					id: 'cl:' + (c.mac || c.label || Math.random()),
					sn: o.serial_number,
					label: c.hostname || c.label || ip || c.mac || _('Client'),
					sub: [ip, c.mac].filter(Boolean).join(' · '),
					weight: Math.max(1, Number(c.rx_bytes || 0) + Number(c.tx_bytes || 0) || 1024),
					color: color,
					kind: 'client',
					raw: c
				});
			});
		} else {
			var dp = o.data_path || {};
			var br = (status.downstream && status.downstream.bridge) || 'br-lan';
			var gemStr = (dp.gem_ports && dp.gem_ports.length) ? ('GEM 0x' + Number(dp.gem_ports[0]).toString(16)) : 'G.988 L2';
			rightNodes.push({
				id: 'path:' + o.serial_number,
				sn: o.serial_number,
				label: br + (dp.offload && dp.offload.engine_attached ? ' · L3FE' : ''),
				sub: gemStr + (dp.vlan_id != null ? (' · VLAN ' + dp.vlan_id) : ''),
				weight: Math.max(1, Number(dp.rx_bytes || 0) + Number(dp.tx_bytes || 0) || 1024),
				color: color,
				kind: 'bridge'
			});
		}
	});

	var svg = fttr.svgEl('svg', { class: 'ft-viz-svg ft-viz-svg-sankey', viewBox: '0 0 ' + W + ' ' + H });
	var colTitles = [_('Primary OLT Gateway'), _('Optical Sub-Gateways (ONU)'), _('Clients / Forwarding Path')];
	colTitles.forEach(function(t, i) {
		svg.appendChild(fttr.svgEl('text', {
			x: colX[i], y: 15, fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-weight': 600
		}, [t]));
	});

	if (!onus.length) {
		svg.appendChild(fttr.svgEl('text', {
			x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: 'var(--ft-muted)', 'font-size': 13
		}, [_('Waiting for optical sub-gateways to reach O5 operational state…')]));
		return fttr.card(_('FTTR Optical & Client Flow Sankey'), fttr.badge(_('Standby'), ''), [
			E('div', { class: 'ft-viz-inner' }, [svg])
		]);
	}

	var topY = 28, usableH = H - 40;
	var ctrlRect = { x: colX[0], y: topY + usableH * 0.24, w: nodeW, h: Math.max(58, usableH * 0.52) };

	var midGap = 10;
	var midTotalW = onus.reduce(function(a, o) {
		var dp = o.data_path || {};
		return a + Math.max(1024, Number(dp.rx_bytes || 0) + Number(dp.tx_bytes || 0));
	}, 0);
	var midAvail = Math.max(40, usableH - Math.max(0, onus.length - 1) * midGap);
	var curY = topY;
	var midLayout = onus.map(function(o, idx) {
		var dp = o.data_path || {};
		var w = Math.max(1024, Number(dp.rx_bytes || 0) + Number(dp.tx_bytes || 0));
		var h = Math.max(40, (w / midTotalW) * midAvail);
		var y = curY;
		curY += h + midGap;
		return { onu: o, x: colX[1], y: y, w: nodeW, h: h, color: fttr.VIZ_COLORS[idx % fttr.VIZ_COLORS.length], weight: w };
	});
	if (midLayout.length === 1) {
		midLayout[0].h = Math.min(92, usableH * 0.44);
		midLayout[0].y = topY + (usableH - midLayout[0].h) / 2;
	}

	var rGap = 8;
	var rTotalW = rightNodes.reduce(function(a, r) { return a + r.weight; }, 0) || 1;
	var rAvail = Math.max(36, usableH - Math.max(0, rightNodes.length - 1) * rGap);
	curY = topY;
	var rightLayout = rightNodes.map(function(r) {
		var h = Math.max(36, (r.weight / rTotalW) * rAvail);
		var y = curY;
		curY += h + rGap;
		return Object.assign({}, r, { x: colX[2], y: y, w: nodeW, h: h });
	});
	if (rightLayout.length === 1) {
		rightLayout[0].h = Math.min(82, usableH * 0.40);
		rightLayout[0].y = topY + (usableH - rightLayout[0].h) / 2;
	}

	function ribbonPath(x1, y1a, y1b, x2, y2a, y2b) {
		var mx = (x1 + x2) / 2;
		return 'M ' + x1 + ' ' + y1a +
			' C ' + mx + ' ' + y1a + ', ' + mx + ' ' + y2a + ', ' + x2 + ' ' + y2a +
			' L ' + x2 + ' ' + y2b +
			' C ' + mx + ' ' + y2b + ', ' + mx + ' ' + y1b + ', ' + x1 + ' ' + y1b + ' Z';
	}

	var linksGroup = fttr.svgEl('g');
	var nodesGroup = fttr.svgEl('g');
	svg.appendChild(linksGroup);
	svg.appendChild(nodesGroup);

	var linkEntries = [];
	var nodeEntries = [];

	function highlightSn(sn) {
		linkEntries.forEach(function(e) {
			e.el.classList.toggle('is-hi', Boolean(sn && e.sn === sn));
			e.el.classList.toggle('is-dim', Boolean(sn && e.sn !== sn));
		});
		nodeEntries.forEach(function(e) {
			e.el.classList.toggle('is-dim', Boolean(sn && e.sn && e.sn !== sn));
		});
	}

	var ctrlOutY = ctrlRect.y + 4;
	var ctrlOutSpan = Math.max(10, ctrlRect.h - 8);
	midLayout.forEach(function(m) {
		var bandH = Math.max(8, (m.weight / midTotalW) * ctrlOutSpan);
		var p = fttr.svgEl('path', {
			class: 'ft-viz-sankey-link',
			d: ribbonPath(ctrlRect.x + ctrlRect.w, ctrlOutY, ctrlOutY + bandH, m.x, m.y + 4, m.y + m.h - 4),
			fill: m.color
		});
		ctrlOutY += bandH;
		var model = (m.onu.identity && m.onu.identity.equipment_id) || m.onu.model || m.onu.serial_number;
		p.addEventListener('mousemove', function(ev) {
			highlightSn(m.onu.serial_number);
			tip.show(ev, ctrlLabel + ' → ' + model, [
				_('Port: %s · ONU-ID %d').format((m.onu.data_path && m.onu.data_path.interface) || '—', m.onu.onu_id),
				_('Optical RX: %s · TX: %s').format(fttr.formatPower(m.onu.optical_rx_power_dbm), fttr.formatPower(m.onu.optical_tx_power_dbm)),
				_('Traffic: ↓ %s · ↑ %s').format(fttr.formatBytes(m.onu.data_path && m.onu.data_path.tx_bytes), fttr.formatBytes(m.onu.data_path && m.onu.data_path.rx_bytes))
			]);
		});
		p.addEventListener('mouseleave', function() { highlightSn(filterSn); tip.hide(); });
		p.addEventListener('click', function() { onSelectSn(m.onu.serial_number); });
		linkEntries.push({ el: p, sn: m.onu.serial_number });
		linksGroup.appendChild(p);
	});

	midLayout.forEach(function(m) {
		var kids = rightLayout.filter(function(r) { return r.sn === m.onu.serial_number; });
		var kidSum = kids.reduce(function(a, k) { return a + k.weight; }, 0) || 1;
		var outY = m.y + 4;
		var outSpan = Math.max(10, m.h - 8);
		kids.forEach(function(k) {
			var bandH = Math.max(8, (k.weight / kidSum) * outSpan);
			var p = fttr.svgEl('path', {
				class: 'ft-viz-sankey-link',
				d: ribbonPath(m.x + m.w, outY, outY + bandH, k.x, k.y + 4, k.y + k.h - 4),
				fill: k.color
			});
			outY += bandH;
			p.addEventListener('mousemove', function(ev) {
				highlightSn(k.sn);
				tip.show(ev, k.label, [k.sub || _('Verified L2/L3 forwarding path')]);
			});
			p.addEventListener('mouseleave', function() { highlightSn(filterSn); tip.hide(); });
			p.addEventListener('click', function() { onSelectSn(k.sn); });
			linkEntries.push({ el: p, sn: k.sn });
			linksGroup.appendChild(p);
		});
	});

	function drawNode(x, y, w, h, accent, title, sub, sn, onClick, onDblClick, tipLines) {
		var g = fttr.svgEl('g', { class: 'ft-viz-sankey-node' }, [
			fttr.svgEl('rect', {
				x: x, y: y, width: w, height: h, rx: 8,
				fill: 'var(--ft-inset)', stroke: accent, 'stroke-width': 1.5
			}),
			fttr.svgEl('rect', { x: x, y: y, width: 5, height: h, rx: 2, fill: accent }),
			fttr.svgEl('text', {
				x: x + 13, y: y + (h > 44 ? 21 : h / 2 + 4),
				fill: 'var(--ft-text)', 'font-size': 12, 'font-weight': 600
			}, [truncLabel(title, 22)]),
			h > 40 ? fttr.svgEl('text', {
				x: x + 13, y: y + 37,
				fill: 'var(--ft-muted)', 'font-size': 10.5, 'font-family': 'var(--ft-mono)'
			}, [truncLabel(sub, 25)]) : null
		]);
		g.addEventListener('mousemove', function(ev) {
			if (sn) highlightSn(sn);
			tip.show(ev, title, tipLines);
		});
		g.addEventListener('mouseleave', function() { highlightSn(filterSn); tip.hide(); });
		if (onClick) g.addEventListener('click', onClick);
		if (onDblClick) g.addEventListener('dblclick', onDblClick);
		nodeEntries.push({ el: g, sn: sn });
		nodesGroup.appendChild(g);
	}

	drawNode(ctrlRect.x, ctrlRect.y, ctrlRect.w, ctrlRect.h, '#5e72e4', ctrlLabel, ctrlSub, null, null, null, [
		_('BOSA: %s').format(tr.model || '—'),
		_('TX Power: %s · Temp: %s °C').format(fttr.formatPower(tr.tx_power_dbm), tr.temperature_celsius != null ? tr.temperature_celsius.toFixed(1) : '—'),
		_('Active ONUs: %d').format(onus.length)
	]);

	midLayout.forEach(function(m) {
		var o = m.onu;
		var model = (o.identity && o.identity.equipment_id) || o.model || ('ONU ' + o.onu_id);
		var dp = o.data_path || {};
		var sub = (dp.interface || ('ONU ' + o.onu_id)) + ' · ' + fttr.formatPower(o.optical_rx_power_dbm);
		drawNode(
			m.x, m.y, m.w, m.h, m.color, model, sub, o.serial_number,
			function() { onSelectSn(o.serial_number); },
			function() { mib.showOnuDetails(o, 'basic'); },
			[
				_('SN: %s · %s').format(o.serial_number, fttr.stateMeta(o.state).label),
				_('RX: %s · TX: %s').format(fttr.formatPower(o.optical_rx_power_dbm), fttr.formatPower(o.optical_tx_power_dbm)),
				_('Click to filter · Double-click for OMCI/MIB')
			]
		);
	});

	rightLayout.forEach(function(r) {
		drawNode(r.x, r.y, r.w, r.h, r.color, r.label, r.sub, r.sn,
			function() { onSelectSn(r.sn); }, null,
			[r.sub || _('Active downstream path')]
		);
	});

	if (filterSn) highlightSn(filterSn);

	var totalClients = Object.keys(clientsByOnu).reduce(function(acc, k) { return acc + (clientsByOnu[k] || []).length; }, 0);
	return fttr.card(
		_('FTTR Optical & Client Flow Sankey'),
		fttr.badge(totalClients > 0 ? _('%d clients observed').format(totalClients) : _('%d optical links').format(onus.length), 'good'),
		[
			E('div', { class: 'ft-viz-inner' }, [svg]),
			E('p', { class: 'ft-note', style: 'margin-top:6px' }, [
				_('Click any ONU node to cross-filter charts, double-click to inspect OMCI/MIB, or open Topology for full zoom/minimap exploration.')
			])
		]
	);
}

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

		var activeTab = 'studio';
		var filterSn = null;
		var samples = [];
		var ddmiHist = { temp: [], vcc: [], bias: [], tx: [] };
		var prevBytes = null;
		var prevTime = 0;
		var pollCount = 0;
		var cachedTopo = { snapshotId: null, clientsByOnu: {}, totalClients: 0 };

		var opticalCtrl = widgets.createOpticalControl(platform);
		var fpgaPanel = (platform && platform.operations && platform.operations.fpga_diagnostics)
			? widgets.createFpgaSampler(platform) : null;

		var kpiMount = E('div', { class: 'ft-grid' });
		var tabsMount = E('div', {});
		var filterMount = E('div', {});
		var studioMount = E('div', {});
		var portsMount = E('div', {});
		var offloadMount = E('div', {});
		var fpgaMount = E('div', {}, fpgaPanel ? [fpgaPanel] : []);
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
			studioMount.style.display = id === 'studio' ? '' : 'none';
			portsMount.style.display = id === 'ports' ? '' : 'none';
			offloadMount.style.display = id === 'offload' ? '' : 'none';
			fpgaMount.style.display = id === 'fpga' ? '' : 'none';
			if (latestPayload) renderTabs(latestPayload);
		}

		function renderTabs(data) {
			var showOffload = Boolean(isTyfza1 || data.ponStatus || data.peStatus);
			var defs = [
				['studio', _('Visual FTTR Studio')],
				['ports', _('Sub-Gateways & Ports')]
			];
			if (showOffload) defs.push(['offload', _('RTL9617C Offload & PE')]);
			if (fpgaPanel) defs.push(['fpga', _('FPGA Diagnostics')]);

			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, defs.map(function(d) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === d[0] ? ' is-active' : ''),
					click: function() { switchTab(d[0]); }
				}, [d[1]]);
			})));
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
			var totalRx = onus.reduce(function(a, o) { return a + Number((o.data_path && o.data_path.rx_bytes) || 0); }, 0);
			var totalTx = onus.reduce(function(a, o) { return a + Number((o.data_path && o.data_path.tx_bytes) || 0); }, 0);

			var kpi1 = fttr.card(
				_('Controller & BOSA'),
				fttr.badge(status.fpga_status === 'ready' ? _('Ready') : fttr.text(status.fpga_status), status.fpga_status === 'ready' ? 'good' : 'warn'),
				[
					E('div', { class: 'ft-kpi' }, [(tr.model || 'BOSA') + ' · ' + fttr.formatPower(tr.tx_power_dbm)]),
					fttr.meterBar(tempVal != null ? tempVal : 0, 85, tempVal != null && tempVal >= 65 ? 'warn' : 'good', tempVal != null ? (tempVal.toFixed(1) + ' °C') : '—'),
					E('p', { class: 'ft-note' }, [
						_('Temp %s · Vcc %s · Bias %s').format(
							tempVal != null ? (tempVal.toFixed(1) + ' °C') : '—',
							tr.vcc_voltage != null ? (Number(tr.vcc_voltage).toFixed(2) + ' V') : '—',
							tr.laser_bias_current_ma != null ? (Number(tr.laser_bias_current_ma).toFixed(1) + ' mA') : '—'
						)
					])
				]
			);

			var kpi2 = fttr.card(
				_('Online Sub-Gateways'),
				fttr.badge(
					anyHighRx ? _('High RX') : (onlineOnus.length ? _('O5 Active') : _('Standby')),
					anyHighRx ? 'warn' : (onlineOnus.length ? 'good' : '')
				),
				[
					E('div', { class: 'ft-kpi' }, [onlineOnus.length + ' / ' + slotsTotal]),
					fttr.meterBar(onlineOnus.length, Math.max(1, slotsTotal), onlineOnus.length ? 'good' : 'info'),
					E('p', { class: 'ft-note' }, [
						_('Bridge %s: %d/%d ports attached').format(
							(status.downstream && status.downstream.bridge) || 'br-lan',
							bridgedCount, dsPorts.length || slotsTotal
						)
					])
				]
			);

			var kpi3 = fttr.card(
				_('Live FTTR Throughput'),
				fttr.badge(_('%d clients').format(cachedTopo.totalClients || 0), 'info'),
				[
					E('div', { class: 'ft-kpi' }, [fttr.formatBps(lastSample.dsBps + lastSample.usBps)]),
					E('p', { class: 'ft-note ft-mono' }, [
						'↓ ' + fttr.formatBps(lastSample.dsBps) + '  ·  ↑ ' + fttr.formatBps(lastSample.usBps)
					]),
					E('p', { class: 'ft-note' }, [
						_('Cumulative: ↓ %s · ↑ %s').format(fttr.formatBytes(totalTx), fttr.formatBytes(totalRx))
					])
				]
			);

			var kpi4;
			if (ponStatus || peStatus) {
				var fe = (ponStatus && ponStatus.fe) || {};
				var flows = Number(fe.flows || 0);
				var hashMax = Number(fe.hash_entries || 65536);
				var peMode = (peStatus && peStatus.mode) || '—';
				var peRun = ((peStatus && peStatus.cores) || []).filter(function(c) { return c.state === 'running'; }).length;
				kpi4 = fttr.card(
					_('RTL9617C Hardware Offload'),
					fttr.badge(String(fe.prepared) === '1' ? _('L3FE Ready') : _('Standby'), String(fe.prepared) === '1' ? 'good' : 'warn'),
					[
						E('div', { class: 'ft-kpi' }, [_('%d flows').format(flows)]),
						fttr.meterBar(flows, Math.max(1, hashMax), 'auto'),
						E('p', { class: 'ft-note' }, [
							_('Bindings: %s · PE cores running: %d (%s)').format(fttr.text(fe.bindings), peRun, peMode)
						])
					]
				);
			} else {
				var prov = status.provisioning || {};
				kpi4 = fttr.card(
					_('Provisioning & Management'),
					fttr.stateBadge((prov.management_network && prov.management_network.state) || 'disabled'),
					[
						E('div', { class: 'ft-kpi' }, [prov.enabled ? _('Enabled') : _('Disabled')]),
						E('p', { class: 'ft-note' }, [
							_('Mode: %s · Managed devices: %d').format(fttr.text(prov.mode), ((prov.devices) || []).length)
						])
					]
				);
			}

			kpiMount.replaceChildren(kpi1, kpi2, kpi3, kpi4);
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

			studioMount.replaceChildren(
				E('div', { class: 'ft-viz-grid' }, [
					buildThroughputChart(samples, onus, filterSn, setFilterSn, tip),
					buildOpticalHealthChart(tr, onus, ddmiHist, filterSn, setFilterSn, tip),
					buildTrafficDonutChart(onus, filterSn, setFilterSn, tip),
					buildSankeyChart(status, cachedTopo, platform, filterSn, setFilterSn, tip)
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

			offloadMount.replaceChildren(widgets.renderRtl9617cOffload(ponStatus, peStatus, tip));
		}

		var liveMount = E('div', {}, [kpiMount, tabsMount, filterMount, studioMount, portsMount, offloadMount, fpgaMount]);
		switchTab('studio');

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
			? _('RTL9617C / Tianyi TYFZA1 · Visual FTTR Optical Cockpit')
			: _('FTTR Controller · Visual Optical Cockpit');
		var subtitle = isTyfza1
			? _('Real-time GPON downstream optical telemetry, live per-ONU throughput & Sankey flow visualization, and RTL9617C L3FE/PE hardware offload diagnostics.')
			: _('Real-time optical diagnostics, live per-ONU throughput charts, interactive optical flow Sankey, and transceiver control.');

		return fttr.setupLivePage(
			_('FTTR Visual Cockpit'),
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
						}, [_('Interactive Topology') + ' →']);
					}
				]
			}
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
