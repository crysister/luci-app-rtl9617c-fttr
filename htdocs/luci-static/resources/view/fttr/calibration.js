'use strict';
'require view';
'require ui';
'require fttr.common as fttr';

return view.extend({
	load: function() {
		return Promise.all([
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			fttr.api.getCalibration().catch(function() { return null; }),
			fttr.api.getStatus().catch(function() { return null; })
		]);
	},

	render: function(initial) {
		fttr.ensureCss();
		var platform = initial[0];
		var info = initial[1];
		var status = initial[2];
		var isTyfza1 = (platform && platform.platform_id === 'tianyi-tyfza1') ||
			(info && info.factory_table && info.factory_table.source === 'nvmem:bosa_olt_calibration');

		var mount = E('div', {});
		var busy = false;
		var msgText = '';
		var msgTone = 'info';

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

		function doApply() {
			if (busy || !L.hasViewPermission()) return;
			ui.showModal(_('Reapply Factory Optical Calibration'), [
				E('p', {}, [_('Reapplying factory BOSA calibration temporarily stops ONU service, disables 1490 nm downstream transmission, verifies the live BOSA chip signature, writes the checked I2C sequence, and restores saved optical settings. The factory partition is never modified.')]),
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
							msgText = _('Applying factory calibration through checked I2C transactions…');
							draw();
							fttr.api.applyCalibration().then(function(started) {
								return fttr.waitForJob(started, { pollFn: fttr.api.jobResult, timeoutMs: 90000 });
							}).then(function(res) {
								return refreshInfo().then(function() {
									if (res && res.success === false)
										throw new Error(res.error || _('Calibration apply reported failure.'));
									msgTone = 'good';
									msgText = _('Factory calibration verified and applied successfully.');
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
			if (info.factory_table) {
				var tbl = info.factory_table;
				var app = info.application || {};
				var chipLabel = isTyfza1 ? fttr.tyfza1ChipLabel(tbl.chip_id) : (tbl.chip_id != null ? ('0x' + Number(tbl.chip_id).toString(16)) : '—');

				mount.replaceChildren(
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
						fttr.card(_('Payload Size'), fttr.badge(info.profile || 'factory', 'info'), [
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
								[_('Table SHA-256'), E('code', { class: 'ft-mono' }, [fttr.text(tbl.sha256)])],
								[_('Applied SHA-256'), E('code', { class: 'ft-mono' }, [fttr.text(app.sha256)])],
								[_('Live chip signature verified'), app.live_signature_verified ? fttr.badge(_('Yes'), 'good') : fttr.badge(_('No'), 'warn')],
								[_('Completed register writes'), String(app.register_writes || 0)],
								[_('Applied at'), fttr.formatDate(app.applied_unix)]
							]),
							E('div', { class: 'ft-actions-row' }, [
								E('button', {
									type: 'button',
									class: 'btn cbi-button',
									disabled: busy,
									click: function() {
										busy = true;
										draw();
										refreshInfo().finally(function() { busy = false; draw(); });
									}
								}, [_('Refresh')]),
								info.can_apply ? E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-apply',
									disabled: busy || !tbl.valid || !L.hasViewPermission(),
									click: doApply
								}, [busy ? _('Applying…') : _('Reapply Factory Calibration')]) : null
							])
						]
					)
				);
			} else {
				/* Generic / HM2004 source selection profile */
				var sel = E('select', { class: 'cbi-input-select' }, [
					E('option', { value: 'auto' }, ['auto']),
					E('option', { value: 'factory' }, ['factory']),
					E('option', { value: 'firmware' }, ['firmware']),
					E('option', { value: 'builtin' }, ['builtin'])
				]);
				sel.value = (info.state && info.state.selected) || 'auto';
				mount.replaceChildren(
					msgText ? E('div', { class: 'ft-alert is-' + msgTone }, [msgText]) : null,
					fttr.card(_('Optical Calibration Profile'), fttr.badge(fttr.text(info.source || info.profile), 'info'), [
						E('div', { class: 'ft-toolbar' }, [
							sel,
							E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-action',
								disabled: busy || !L.hasViewPermission(),
								click: function() {
									busy = true; draw();
									fttr.api.selectCalibration(sel.value).then(refreshInfo).finally(function() { busy = false; draw(); });
								}
							}, [_('Save Source')]),
							E('button', {
								type: 'button',
								class: 'btn cbi-button cbi-button-apply',
								disabled: busy || !L.hasViewPermission(),
								click: doApply
							}, [_('Apply Calibration')])
						]),
						E('pre', { class: 'ft-pre' }, [JSON.stringify(info, null, 2)])
					])
				);
			}
		}

		draw();
		return fttr.setupLivePage(
			_('Optical Calibration'),
			isTyfza1
				? _('Inspect and verify the Tianyi TYFZA1 board-specific BOSA factory calibration table and live hardware signature.')
				: _('Inspect, select, and reapply optical transceiver calibration data.'),
			mount,
			null,
			null,
			{ eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · BOSA Calibration') : _('FTTR · Optical Calibration') }
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
