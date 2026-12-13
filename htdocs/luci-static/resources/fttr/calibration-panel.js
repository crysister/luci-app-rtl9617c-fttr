'use strict';
'require baseclass';
'require ui';
'require fttr.common as fttr';

var STOCK_SHA256 = 'a9447a85073b61016d8ef1e736e944c9942e1b138ba9a35663b48abcf47c1bd4';

function computeSha256(buf) {
	if (window.crypto && window.crypto.subtle) {
		return window.crypto.subtle.digest('SHA-256', buf).then(function(h) {
			return Array.from(new Uint8Array(h)).map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
		});
	}
	return Promise.resolve(_('Unavailable'));
}

function bufToBase64(buf) {
	var bytes = new Uint8Array(buf);
	var bin = '';
	for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
	return window.btoa(bin);
}

function base64ToBuf(b64) {
	var bin = window.atob(b64);
	var bytes = new Uint8Array(bin.length);
	for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
	return bytes.buffer;
}

function calcAdc(raw, p) {
	if (!p || !p.d) return null;
	return Math.round((raw * p.n) / p.d + p.o);
}

function calcTemp(raw, primary, alt, thr) {
	var v1 = calcAdc(raw, primary);
	if (v1 == null) return null;
	var c1 = v1 / 256;
	if (c1 <= thr && alt && alt.d) {
		var v2 = calcAdc(raw, alt);
		if (v2 != null) return Number((v2 / 256).toFixed(2));
	}
	return Number(c1.toFixed(2));
}

function calcTx(raw, p) {
	var v = calcAdc(raw, p);
	if (v == null || v <= 0) return null;
	var mw = v / 10000;
	return Number((10 * Math.log10(mw)).toFixed(2));
}

function parseHm2004Buf(buf, shaHex) {
	var bytes = new Uint8Array(buf);
	var size = bytes.byteLength;
	if (size !== 288 && size !== 56) return null;
	var dv = new DataView(buf);
	var regs = Array.from(bytes.subarray(0, 56));
	var tp = size >= 0x46 ? { n: dv.getUint16(0x40, false), d: dv.getUint16(0x42, false), o: dv.getInt16(0x44, false) } : { n: 7142, d: 4096, o: -24780 };
	var vcc = size >= 0x4c ? { n: dv.getUint16(0x46, false), d: dv.getUint16(0x48, false), o: dv.getInt16(0x4a, false) } : { n: 950, d: 1024, o: 0 };
	var bias = size >= 0x52 ? { n: dv.getUint16(0x4c, false), d: dv.getUint16(0x4e, false), o: dv.getInt16(0x50, false) } : { n: 1403, d: 1024, o: 337 };
	var tx = size >= 0x58 ? { n: dv.getUint16(0x52, false), d: dv.getUint16(0x54, false), o: dv.getInt16(0x56, false) } : { n: 227, d: 256, o: 1 };
	var ta = size >= 0x5e ? { n: dv.getUint16(0x58, false), d: dv.getUint16(0x5a, false), o: dv.getInt16(0x5c, false) } : { n: 7372, d: 4096, o: -26735 };
	var thr = size >= 0x60 ? dv.getUint16(0x5e, false) : 35;
	var table = size === 288 ? Array.from({ length: 84 }, function(_, i) { return dv.getUint16(0x70 + i * 2, false); }) : [];
	var tableEn = size === 288 && bytes[0x60] === 1;
	if (bytes.every(function(v) { return v === 0; }) || bytes.every(function(v) { return v === 255; })) return null;
	if (size === 288 && bytes[0x60] > 1) return null;
	if (tableEn && (tp.d === 0 || table.some(function(c) { return c > 1023; }))) return null;
	var vVal = calcAdc(0x8880, vcc);
	var bVal = calcAdc(0x1f40, bias);
	return {
		size: size,
		sha256: shaHex,
		isStock: String(shaHex).toLowerCase() === STOCK_SHA256,
		registers: regs,
		tempPrimary: tp,
		tempAlt: ta,
		tempThreshold: thr,
		voltage: vcc,
		bias: bias,
		txPower: tx,
		tableEnabled: tableEn,
		sim: {
			temp: calcTemp(0x5980, tp, ta, thr),
			vcc: vVal != null ? Number((vVal / 10000).toFixed(3)) : null,
			bias: bVal != null ? Number((bVal / 500).toFixed(2)) : null,
			tx: calcTx(0x2440, tx)
		}
	};
}

function renderRegGrid(regs) {
	var rows = [];
	for (var off = 0; off < regs.length; off += 8) {
		var chunk = regs.slice(off, off + 8);
		var tds = [E('td', { class: 'ft-mono', style: 'font-weight:700;color:var(--ft-muted)' }, ['0x' + off.toString(16).padStart(2, '0').toUpperCase()])];
		for (var i = 0; i < 8; i++) {
			if (i < chunk.length) {
				var addr = off + i;
				var hex = '0x' + chunk[i].toString(16).padStart(2, '0').toUpperCase();
				tds.push(E('td', { class: 'ft-mono', style: 'text-align:center' }, [
					addr === 0x27 ? fttr.badge(hex, 'warn', _('Hardware latch register 0x27')) : hex
				]));
			} else {
				tds.push(E('td', { class: 'ft-note', style: 'text-align:center' }, ['—']));
			}
		}
		rows.push(E('tr', {}, tds));
	}
	return E('div', { class: 'ft-table-wrap' }, [
		E('table', { class: 'ft-table' }, [
			E('thead', {}, [E('tr', {}, [
				E('th', {}, [_('Offset')]), E('th', {}, ['+0']), E('th', {}, ['+1']), E('th', {}, ['+2']),
				E('th', {}, ['+3']), E('th', {}, ['+4']), E('th', {}, ['+5']), E('th', {}, ['+6']), E('th', {}, ['+7'])
			])]),
			E('tbody', {}, rows)
		])
	]);
}

function renderParsedCard(cal, title) {
	return fttr.card(title, E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [
		fttr.badge(cal.size === 288 ? _('Standard 288 bytes') : _('Basic 56 bytes'), cal.size === 288 ? 'good' : 'warn'),
		fttr.badge(cal.isStock ? _('Historical stock sample') : _('Custom calibration'), 'info')
	]), [
		fttr.kvRows([
			[_('SHA-256'), fttr.renderHash(cal.sha256)],
			[_('Simulated DDMI readings'), E('span', { class: 'ft-mono' }, [
				(cal.sim.temp != null ? cal.sim.temp + ' °C' : '—') + ' · ' +
				(cal.sim.vcc != null ? cal.sim.vcc + ' V' : '—') + ' · ' +
				(cal.sim.bias != null ? cal.sim.bias + ' mA' : '—') + ' · ' +
				(cal.sim.tx != null ? cal.sim.tx + ' dBm' : '—')
			])],
			[_('Temperature compensation (Mod_Lut_EN)'), fttr.badge(cal.tableEnabled ? _('Enabled') : _('Disabled'), cal.tableEnabled ? 'good' : '')]
		]),
		E('h4', { class: 'ft-note', style: 'font-weight:700;margin-top:12px' }, [_('ADC Polynomial Coefficients (0x40 ~ 0x5F)')]),
		E('div', { class: 'ft-table-wrap' }, [
			E('table', { class: 'ft-table' }, [
				E('thead', {}, [E('tr', {}, [
					E('th', {}, [_('Channel')]), E('th', {}, [_('Offset')]), E('th', {}, ['N / D / O']), E('th', {}, [_('Simulated')])
				])]),
				E('tbody', {}, [
					[_('Primary Temp'), '0x40/42/44', cal.tempPrimary, (cal.sim.temp != null ? cal.sim.temp + ' °C' : '—')],
					[_('Alt Temp (≤ %d °C)').format(cal.tempThreshold), '0x58/5A/5C', cal.tempAlt, _('Threshold %d °C').format(cal.tempThreshold)],
					[_('Supply Voltage (Vcc)'), '0x46/48/4A', cal.voltage, (cal.sim.vcc != null ? cal.sim.vcc + ' V' : '—')],
					[_('Laser Bias'), '0x4C/4E/50', cal.bias, (cal.sim.bias != null ? cal.sim.bias + ' mA' : '—')],
					[_('TX Power'), '0x52/54/56', cal.txPower, (cal.sim.tx != null ? cal.sim.tx + ' dBm' : '—')]
				].map(function(r) {
					return E('tr', {}, [
						E('td', {}, [r[0]]),
						E('td', { class: 'ft-mono' }, [r[1]]),
						E('td', { class: 'ft-mono' }, [r[2].n + ' / ' + r[2].d + ' / ' + r[2].o]),
						E('td', { class: 'ft-mono' }, [r[3]])
					]);
				}))
			])
		]),
		E('h4', { class: 'ft-note', style: 'font-weight:700;margin-top:12px' }, [_('BOSA Register Table (0x00 ~ 0x37; 0x27 is hardware latch)')]),
		renderRegGrid(cal.registers)
	]);
}

function createCalibrationPanel(platform, initialInfo, initialStatus) {
	var info = initialInfo;
	var status = initialStatus;
	var isTyfza1 = (platform && platform.platform_id === 'tianyi-tyfza1') ||
		(info && info.factory_table && info.factory_table.source === 'nvmem:bosa_olt_calibration');
	var mount = E('div', {});
	var busy = false;
	var msgText = '';
	var msgTone = 'info';
	var hmSubTab = 'overview';
	var uploadedBuf = null;
	var parsedUpload = null;
	var uploadFileName = '';

	function refreshInfo() {
		return Promise.all([
			fttr.api.getCalibration(),
			fttr.api.getStatus().catch(function() { return status; })
		]).then(function(res) {
			info = res[0];
			status = res[1];
			draw();
		});
	}

	function confirmApply() {
		if (busy || !L.hasViewPermission()) return;
		ui.showModal(_('Reapply Optical Calibration'), [
			E('p', {}, [_('Applying BOSA calibration temporarily stops ONU service, disables 1490 nm downstream transmission, verifies the live chip signature, writes the checked I2C sequence, and restores saved optical settings. The factory partition is never modified.')]),
			E('div', { class: 'right' }, [
				E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Cancel')]),
				' ',
				E('button', {
					type: 'button',
					class: 'btn cbi-button cbi-button-apply',
					click: function() {
						ui.hideModal();
						busy = true;
						msgTone = 'info';
						msgText = _('Applying optical calibration through checked I2C transactions…');
						draw();
						fttr.api.applyCalibration().then(function(started) {
							return fttr.waitForJob(started, { pollFn: fttr.api.jobResult, timeoutMs: 90000 });
						}).then(function(res) {
							return refreshInfo().then(function() {
								if (res && res.success === false)
									throw new Error(res.error || _('Calibration apply reported failure.'));
								msgTone = 'good';
								msgText = _('Optical calibration verified and applied successfully.');
							});
						}).catch(function(err) {
							msgTone = 'danger';
							msgText = err && err.message ? err.message : String(err);
							return refreshInfo().catch(function() {});
						}).finally(function() {
							busy = false;
							draw();
						});
					}
				}, [_('Confirm & Apply')])
			])
		]);
	}

	function draw() {
		if (!info) {
			mount.replaceChildren(fttr.card(_('Optical Calibration'), fttr.badge(_('Unavailable'), 'warn'), [
				E('p', { class: 'ft-note' }, [_('Calibration data is unavailable from the FTTR backend.')])
			]));
			return;
		}
		var tr = (status && status.optical_transceiver) || {};

		/* Profile A: TYFZA1 / AN4475-G2 opaque factory table */
		if (info.factory_table) {
			var tbl = info.factory_table;
			var app = info.application || {};
			var chipLabel = isTyfza1 ? fttr.tyfza1ChipLabel(tbl.chip_id) : (tbl.chip_id != null ? ('0x' + Number(tbl.chip_id).toString(16)) : '—');
			var profileBadge = isTyfza1 && tr.model ? (tr.model + ' Factory') : (info.profile || 'factory');
			fttr.setChildren(mount, [
				E('div', { class: 'ft-grid' }, [
					fttr.card(_('BOSA Chip Discriminator'), fttr.badge(tbl.valid ? _('Checksum Valid') : _('Invalid'), tbl.valid ? 'good' : 'danger'), [
						E('div', { class: 'ft-kpi' }, [chipLabel]),
						E('p', { class: 'ft-note ft-mono' }, [tbl.source + ' @ 0x' + Number(tbl.offset || 0).toString(16)])
					]),
					fttr.card(_('Hardware Application'), fttr.badge(app.applied ? _('Applied') : _('Not Applied'), app.applied ? 'good' : 'warn'), [
						E('div', { class: 'ft-kpi' }, [_('%d I2C writes').format(app.register_writes || 0)]),
						fttr.meterBar(app.register_writes || 0, Math.max(1, tbl.payload_bytes || 128), app.applied ? 'good' : 'warn'),
						E('p', { class: 'ft-note' }, [app.live_signature_verified ? _('Live chip signature verified') : _('Signature not verified')])
					]),
					fttr.card(_('Payload Size'), fttr.badge(profileBadge, 'info'), [
						E('div', { class: 'ft-kpi' }, [(tbl.payload_bytes || 0) + ' / ' + (tbl.size || 0) + ' B']),
						E('p', { class: 'ft-note' }, [isTyfza1 ? _('Factory NVMEM table with XOR checksum') : _('Factory calibration table')])
					]),
					fttr.card(_('Live Calibrated TX'), fttr.badge(tr.model || 'BOSA', tr.calibration_applied ? 'good' : ''), [
						E('div', { class: 'ft-kpi' }, [fttr.formatPower(tr.tx_power_dbm)]),
						E('p', { class: 'ft-note ft-mono' }, [
							_('Temp %s · Vcc %s · Bias %s').format(
								tr.temperature_celsius != null ? (Number(tr.temperature_celsius).toFixed(1) + ' °C') : '—',
								tr.vcc_voltage != null ? (Number(tr.vcc_voltage).toFixed(2) + ' V') : '—',
								tr.laser_bias_current_ma != null ? (Number(tr.laser_bias_current_ma).toFixed(1) + ' mA') : '—'
							)
						])
					])
				]),
				msgText ? E('div', { class: 'ft-alert is-' + msgTone }, [msgText]) : null,
				(tbl.error || app.error) ? E('div', { class: 'ft-alert is-warn' }, [tbl.error || app.error]) : null,
				fttr.card(
					isTyfza1 ? _('Tianyi TYFZA1 Factory Optical Calibration Metadata') : _('Factory Optical Calibration Metadata'),
					fttr.badge(app.applied ? _('Active in Hardware') : _('Pending'), app.applied ? 'good' : 'warn'),
					[
						E('p', { class: 'ft-note', style: 'margin-bottom:10px' }, [
							isTyfza1
								? _('TYFZA1 uses the board\'s original read-only factory BOSA calibration table (GN25L99 / UX3326S / TSO40201) from nvmem:bosa_olt_calibration. Manual HM2004 coefficient uploads do not apply to this hardware.')
								: _('This platform uses the board\'s original factory BOSA calibration table.')
						]),
						fttr.kvRows([
							[_('Source'), E('code', { class: 'ft-mono' }, [tbl.source + ' @ 0x' + Number(tbl.offset || 0).toString(16)])],
							[_('Chip discriminator'), E('code', { class: 'ft-mono' }, [chipLabel])],
							[_('Table / payload size'), (tbl.size || 0) + ' / ' + (tbl.payload_bytes || 0) + ' bytes'],
							[_('Header & checksum'), tbl.valid ? fttr.badge(_('Valid'), 'good') : fttr.badge(_('Invalid'), 'danger')],
							[_('Table SHA-256'), fttr.renderHash(tbl.sha256)],
							[_('Applied SHA-256'), fttr.renderHash(app.sha256)],
							[_('Live chip signature verified'), app.live_signature_verified ? fttr.badge(_('Yes'), 'good') : fttr.badge(_('No'), 'warn')],
							[_('Completed register writes'), String(app.register_writes || 0)],
							[_('Applied at'), fttr.formatDate(app.applied_unix)]
						]),
						E('div', { class: 'ft-actions-row' }, [
							E('button', {
								type: 'button',
								class: 'btn cbi-button',
								disabled: busy ? '' : null,
								click: function() {
									busy = true; draw();
									refreshInfo().finally(function() { busy = false; draw(); });
								}
							}, [_('Refresh')]),
							info.can_apply ? E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-apply',
								disabled: (busy || !tbl.valid || !L.hasViewPermission()) ? '' : null,
								click: confirmApply
							}, [busy ? _('Applying…') : _('Reapply Factory Calibration')]) : null
						])
					]
				)
			]);
			return;
		}

		/* Profile B: HM2004 calibration workbench (source selector + 288B/56B upload + parameter inspector) */
		var st = info.state || {};
		var activeParsed = info.data_base64 ? parseHm2004Buf(base64ToBuf(info.data_base64), info.sha256 || '') : null;
		var factoryParsed = (info.factory && info.factory.data_base64) ? parseHm2004Buf(base64ToBuf(info.factory.data_base64), info.factory.sha256 || '') : null;

		var subTabs = E('div', { class: 'ft-tabs' }, [
			['overview', _('Overview & Control')],
			['params', _('Calibration Parameters')],
			['upload', _('Upload Calibration (.bin)')]
		].map(function(t) {
			return E('button', {
				type: 'button',
				class: 'ft-tab' + (hmSubTab === t[0] ? ' is-active' : ''),
				click: function() { hmSubTab = t[0]; draw(); }
			}, [t[1]]);
		}));

		var bodyNode;
		if (hmSubTab === 'overview') {
			var srcSel = E('select', { class: 'cbi-input-select' }, [
				E('option', { value: 'auto' }, ['auto (' + _('Auto detection order') + ')']),
				E('option', { value: 'factory' }, ['factory (' + _('Factory partition only') + ')']),
				E('option', { value: 'firmware' }, ['firmware (' + _('/lib/firmware file only') + ')']),
				E('option', { value: 'builtin' }, ['builtin (' + _('Built-in defaults only') + ')'])
			]);
			srcSel.value = st.selected || 'auto';
			bodyNode = E('div', {}, [
				fttr.card(_('Calibration Source Selection'), fttr.badge(st.pending ? _('Pending apply') : _('In sync'), st.pending ? 'warn' : 'good'), [
					E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
						srcSel,
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-action',
							disabled: (busy || !L.hasViewPermission()) ? '' : null,
							click: function() {
								busy = true; draw();
								fttr.api.selectCalibration(srcSel.value).then(function(next) { info = next; msgTone = 'good'; msgText = _('Calibration source saved.'); }).catch(function(err) {
									msgTone = 'danger'; msgText = err && err.message ? err.message : String(err);
								}).finally(function() { busy = false; draw(); });
							}
						}, [_('Save Source Selection')]),
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-apply',
							disabled: (busy || !L.hasViewPermission()) ? '' : null,
							click: confirmApply
						}, [_('Apply Selected Calibration')]),
						E('button', {
							type: 'button',
							class: 'btn cbi-button',
							disabled: busy ? '' : null,
							click: function() { busy = true; draw(); refreshInfo().finally(function() { busy = false; draw(); }); }
						}, [_('Refresh')])
					])
				]),
				E('div', { class: 'ft-grid-2' }, [
					fttr.card(_('Last Initialized Version'), fttr.badge(st.hardware_applied ? _('Hardware applied') : _('Not applied'), st.hardware_applied ? 'good' : 'warn'), [
						st.active ? fttr.kvRows([
							[_('Source'), E('code', { class: 'ft-mono' }, [fttr.text(st.active.source)])],
							[_('Data size'), String(st.active.size) + ' B'],
							[_('Raw SHA-256'), fttr.renderHash(st.active.raw_sha256)],
							[_('Effective SHA-256'), fttr.renderHash(st.active.effective_sha256)]
						]) : E('p', { class: 'ft-note' }, [_('Unavailable')])
					]),
					fttr.card(_('Candidate (Next Enable / Apply)'), fttr.badge(st.pending ? _('Pending') : _('Matches Active'), st.pending ? 'warn' : 'good'), [
						st.candidate ? fttr.kvRows([
							[_('Source'), E('code', { class: 'ft-mono' }, [fttr.text(st.candidate.source)])],
							[_('Data size'), String(st.candidate.size) + ' B'],
							[_('Raw SHA-256'), fttr.renderHash(st.candidate.raw_sha256)],
							[_('Effective SHA-256'), fttr.renderHash(st.candidate.effective_sha256)]
						]) : E('p', { class: 'ft-note' }, [st.candidate_error || _('Unavailable')])
					])
				])
			]);
		} else if (hmSubTab === 'params') {
			var pCards = [];
			if (activeParsed) pCards.push(renderParsedCard(activeParsed, _('Active / Candidate Calibration Parameters')));
			if (factoryParsed) pCards.push(renderParsedCard(factoryParsed, _('Factory Partition Parameters (0x2200)')));
			bodyNode = pCards.length ? E('div', {}, pCards) : fttr.card(_('Calibration Parameters'), fttr.badge(_('Unavailable'), ''), [
				E('p', { class: 'ft-note' }, [_('No parsed calibration binary available.')])
			]);
		} else {
			var fileInp = E('input', {
				type: 'file',
				accept: '.bin,application/octet-stream',
				change: function(ev) {
					var f = ev.target.files && ev.target.files[0];
					uploadedBuf = null; parsedUpload = null; uploadFileName = f ? f.name : '';
					if (!f) { draw(); return; }
					f.arrayBuffer().then(function(buf) {
						return computeSha256(buf).then(function(hex) {
							var parsed = parseHm2004Buf(buf, hex);
							if (!parsed) {
								msgTone = 'danger';
								msgText = _('Invalid calibration file: expected exactly 288 bytes (or 56 register bytes).');
							} else {
								uploadedBuf = buf;
								parsedUpload = parsed;
								msgTone = 'good';
								msgText = _('Parsed %s (%d bytes) successfully. Verify below and click Upload.').format(f.name, parsed.size);
							}
							draw();
						});
					});
				}
			});
			bodyNode = E('div', {}, [
				fttr.card(_('Upload Calibration Binary (/lib/firmware/modified_UX3326.bin)'), fttr.badge('288 B / 56 B', 'info'), [
					E('div', { class: 'ft-toolbar' }, [
						fileInp,
						E('button', {
							type: 'button',
							class: 'btn cbi-button cbi-button-apply',
							disabled: (busy || !uploadedBuf || !parsedUpload || !L.hasViewPermission()) ? '' : null,
							click: function() {
								if (!uploadedBuf) return;
								busy = true; msgTone = 'info'; msgText = _('Uploading calibration binary…'); draw();
								fttr.api.saveCalibration(bufToBase64(uploadedBuf)).then(function(res) {
									msgTone = 'good';
									msgText = _('Saved calibration binary (SHA-256: %s).').format(res.sha256 || '—');
									return refreshInfo();
								}).catch(function(err) {
									msgTone = 'danger'; msgText = err && err.message ? err.message : String(err);
								}).finally(function() { busy = false; draw(); });
							}
						}, [_('Upload & Save')])
					])
				]),
				parsedUpload ? renderParsedCard(parsedUpload, _('Upload Preview: %s').format(uploadFileName)) : null
			]);
		}

		fttr.setChildren(mount, [subTabs, msgText ? E('div', { class: 'ft-alert is-' + msgTone }, [msgText]) : null, bodyNode]);
	}

	draw();
	return {
		element: mount,
		updateStatus: function(nextStatus) {
			if (nextStatus) { status = nextStatus; if (!busy && info && info.factory_table) draw(); }
		}
	};
}

return baseclass.extend({
	createCalibrationPanel: createCalibrationPanel
});
