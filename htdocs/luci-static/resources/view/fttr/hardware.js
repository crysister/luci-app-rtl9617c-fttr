'use strict';
'require view';
'require fttr.common as fttr';
'require fttr.widgets as widgets';
'require fttr.calibration-panel as calPanel';

function renderDdmiMeasurements(tr) {
	var m = (tr && tr.measurements) || {};
	var rows = [
		[_('Temperature'), tr && tr.temperature_celsius != null ? (Number(tr.temperature_celsius).toFixed(2) + ' °C') : '—', m.temperature_celsius],
		[_('Supply Voltage (Vcc)'), tr && tr.vcc_voltage != null ? (Number(tr.vcc_voltage).toFixed(4) + ' V') : '—', m.vcc_voltage],
		[_('Laser Bias Current'), tr && tr.laser_bias_current_ma != null ? (Number(tr.laser_bias_current_ma).toFixed(2) + ' mA') : '—', m.laser_bias_current_ma],
		[_('TX Optical Power'), fttr.formatPower(tr && tr.tx_power_dbm), m.tx_power_dbm]
	];
	return E('div', { class: 'ft-table-wrap' }, [
		E('table', { class: 'ft-table' }, [
			E('thead', {}, [E('tr', {}, [
				E('th', {}, [_('Channel')]),
				E('th', {}, [_('Calibrated Value')]),
				E('th', {}, [_('Raw Hex')]),
				E('th', {}, [_('Source Register')]),
				E('th', {}, [_('Age')])
			])]),
			E('tbody', {}, rows.map(function(r) {
				var meta = r[2] || {};
				return E('tr', {}, [
					E('td', {}, [E('strong', {}, [r[0]])]),
					E('td', { class: 'ft-mono' }, [r[1]]),
					E('td', { class: 'ft-mono' }, [fttr.text(meta.raw)]),
					E('td', { class: 'ft-wrap ft-mono', style: 'color:var(--ft-muted)' }, [fttr.text(meta.source || meta.reason)]),
					E('td', { class: 'ft-mono' }, [meta.age_seconds != null ? fttr.formatAge(meta.age_seconds) : '—'])
				]);
			}))
		])
	]);
}

function renderFecPmTable(onus) {
	var list = onus || [];
	if (!list.length)
		return E('p', { class: 'ft-note' }, [_('No online ONUs reporting OMCI FEC PM intervals.')]);
	return E('div', { class: 'ft-table-wrap' }, [
		E('table', { class: 'ft-table' }, [
			E('thead', {}, [E('tr', {}, [
				E('th', {}, [_('ONU')]),
				E('th', {}, [_('Corrected Bytes')]),
				E('th', {}, [_('Corrected Codewords')]),
				E('th', {}, [_('Uncorrectable Codewords')]),
				E('th', {}, [_('Total Codewords')]),
				E('th', {}, [_('FEC Seconds')]),
				E('th', {}, [_('Sample Age')])
			])]),
			E('tbody', {}, list.map(function(o) {
				var pm = (o.fec && o.fec.downstream_pm) || {};
				var meas = (o.fec && o.fec.measurement) || {};
				var model = (o.identity && o.identity.equipment_id) || o.model || o.serial_number;
				var uncorr = Number(pm.uncorrectable_code_words || 0);
				return E('tr', {}, [
					E('td', {}, [E('strong', {}, [model]), ' ', E('code', { class: 'ft-mono' }, [o.serial_number])]),
					E('td', { class: 'ft-mono' }, [fttr.text(pm.corrected_bytes)]),
					E('td', { class: 'ft-mono' }, [fttr.text(pm.corrected_code_words)]),
					E('td', { class: 'ft-mono' }, [uncorr > 0 ? fttr.badge(String(uncorr), 'danger') : String(uncorr)]),
					E('td', { class: 'ft-mono' }, [fttr.text(pm.total_code_words)]),
					E('td', { class: 'ft-mono' }, [fttr.text(pm.fec_seconds)]),
					E('td', { class: 'ft-mono' }, [meas.age_seconds != null ? fttr.formatAge(meas.age_seconds) : '—'])
				]);
			}))
		])
	]);
}

return view.extend({
	load: function() {
		return fttr.checkMissingDeviceTree().then(function(missingNode) {
			if (missingNode)
				return { missingNode: true };
			return Promise.all([
				fttr.getServiceState(),
				fttr.api.getPlatformInfo().catch(function() { return null; }),
				fttr.api.getStatus().catch(function() { return null; }),
				fttr.api.getCalibration().catch(function() { return null; })
			]);
		});
	},

	render: function(initial) {
		fttr.ensureCss();
		if (initial && initial.missingNode)
			return fttr.renderMissingNodePanel(_('Optical & Hardware'));
		var svcState = initial[0] || { known: false, enabled: true, running: true };
		var platform = initial[1];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var initHw = fttr.oltHardwareMeta(platform, initial[2]);

		if (svcState.known && !svcState.running) {
			return fttr.setupLivePage(
				_('Optical & Hardware'),
				initHw.isAsic
					? _('Optical transceiver controls, RTL9617C hardware offload, optical calibration, and UMM1001M ASIC diagnostics.')
					: _('Optical transceiver controls, RTL9617C hardware offload, optical calibration, and FPGA diagnostics.'),
				fttr.renderStoppedPanel(svcState, function() { window.location.reload(); }),
				null,
				null,
				{
					eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Optical & Hardware') : _('FTTR · Optical & Hardware'),
					extraControls: [
						function() {
							return fttr.createMasterSwitch(svcState, { onDone: function() { window.location.reload(); } });
						}
					]
				}
			);
		}

		var supportsNpu = Boolean(platform && platform.operations && platform.operations.npu_offload);
		var supportsFpga = Boolean(platform && platform.operations && platform.operations.fpga_diagnostics);

		var allowedTabs = ['optical', 'offload', 'calibration'];
		if (supportsFpga) allowedTabs.push('fpga');
		var activeTab = fttr.initialTabFromHash(allowedTabs, 'optical');

		var opticalCtrl = widgets.createOpticalControl(platform);
		var npuCtrl = supportsNpu ? widgets.createNpuPanel() : null;
		var calCtrl = calPanel.createCalibrationPanel(platform, initial[3], initial[2]);
		var fpgaEl = supportsFpga ? widgets.createFpgaSampler(platform, initial[2]) : null;
		var latestPayload = {
			status: initial[2],
			optical: null,
			ponStatus: null,
			peStatus: null,
			npuStatus: null
		};
		var pollCount = 0;
		var pageRoot = null;

		var kpiMount = E('div', { class: 'ft-grid' });
		var tabsMount = E('div', {});
		var opticalMount = E('div', {});
		var offloadMount = E('div', {}, npuCtrl ? [npuCtrl.element] : []);
		var calMount = E('div', {}, [calCtrl.element]);
		var fpgaMount = E('div', {}, fpgaEl ? [fpgaEl] : []);

		function switchTab(id) {
			activeTab = id;
			fttr.setTabHash(id);
			opticalMount.style.display = id === 'optical' ? '' : 'none';
			offloadMount.style.display = id === 'offload' ? '' : 'none';
			calMount.style.display = id === 'calibration' ? '' : 'none';
			fpgaMount.style.display = id === 'fpga' ? '' : 'none';
			renderTabs();
		}

		function renderTabs() {
			var hw = fttr.oltHardwareMeta(platform, latestPayload && latestPayload.status);
			var defs = [
				['optical', _('BOSA & Optical')],
				['offload', isTyfza1 ? _('RTL9617C Offload & PE') : (supportsNpu ? _('NPU Acceleration') : _('Hardware Offload'))],
				['calibration', _('Optical Calibration')]
			];
			if (supportsFpga) defs.push(['fpga', hw.diagTab]);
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
			var npuStatus = data.npuStatus || null;
			var tr = status.optical_transceiver || {};
			var onus = status.sub_gateways || [];
			var ipc = status.ipc || {};
			var jobs = status.jobs || {};
			var hw = fttr.oltHardwareMeta(platform, status);
			var txNoEmit = fttr.isTxPowerAbnormal(tr);

			if (optical) opticalCtrl.update(optical);
			calCtrl.updateStatus(status);
			if (npuCtrl && npuStatus) npuCtrl.update(npuStatus);
			renderTabs();

			var txOn = optical ? Boolean(optical.tx_enabled) : (tr.tx_enabled !== false);
			var kpiCards = [
				fttr.card(
					_('Optical Transceiver (BOSA)'),
					txNoEmit
						? fttr.badge(_('No Laser Emission'), 'danger')
						: fttr.badge(tr.calibration_applied ? _('Calibrated') : _('Uncalibrated'), tr.calibration_applied ? 'good' : 'warn'),
					[
						E('div', { class: 'ft-kpi' }, [fttr.text(tr.model)]),
						E('p', { class: 'ft-note ft-mono' }, [
							_('TX %s · %s/%s nm · %s/%s Gbps').format(
								fttr.formatPower(tr.tx_power_dbm),
								fttr.text(tr.wavelength_tx_nm), fttr.text(tr.wavelength_rx_nm),
								tr.phy_rate_downlink_gbps != null ? Number(tr.phy_rate_downlink_gbps).toFixed(3) : '—',
								tr.phy_rate_uplink_gbps != null ? Number(tr.phy_rate_uplink_gbps).toFixed(3) : '—'
							)
						])
					]
				),
				fttr.card(
					hw.isAsic ? _('PON MAC & ASIC Owner') : _('PON MAC & FPGA Owner'),
					fttr.badge(status.fpga_status === 'ready' ? _('Ready') : fttr.text(status.fpga_status), status.fpga_status === 'ready' ? 'good' : 'warn'),
					[
						E('div', { class: 'ft-kpi' }, [
							txNoEmit ? _('TX Gate On · No Emission') : (txOn ? _('1490 nm TX On') : _('TX Off'))
						]),
						E('p', { class: 'ft-note' }, [
							hw.label + ' · ' + (optical
								? _('Actor: %s · Discovery: %s').format(
									fttr.text(optical.actor_state),
									optical.discovery_active ? _('Active') : _('Inactive')
								)
								: _('Loading…'))
						])
					]
				),
				fttr.card(_('Daemon IPC & Job Queue'), fttr.badge(jobs.accepting ? _('Accepting Jobs') : _('Busy'), jobs.accepting ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [_('%d / %d running').format(jobs.running || 0, jobs.running_limit || 4)]),
					fttr.meterBar(jobs.stored || 0, Math.max(1, jobs.stored_limit || 32), 'info'),
					E('p', { class: 'ft-note' }, [
						_('IPC handled: %d · Stored jobs: %d/%d').format(ipc.handled || 0, jobs.stored || 0, jobs.stored_limit || 32)
					])
				])
			];

			if (ponStatus || peStatus) {
				var fe = (ponStatus && ponStatus.fe) || {};
				var cores = (peStatus && peStatus.cores) || [];
				kpiCards.push(fttr.card(_('RTL9617C Offload Engine'), fttr.badge(String(fe.prepared) === '1' ? _('Prepared') : _('Inactive'), String(fe.prepared) === '1' ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [_('%d L3FE flows').format(Number(fe.flows || 0))]),
					fttr.meterBar(Number(fe.flows || 0), Math.max(1, Number(fe.hash_entries || 65536)), 'auto'),
					E('p', { class: 'ft-note' }, [
						_('Bindings: %s · PE cores: %d (%s)').format(fttr.text(fe.bindings), cores.length, fttr.text(peStatus && peStatus.mode))
					])
				]));
			} else if (supportsNpu && npuStatus) {
				var npuLabel = npuStatus.engine_attached
					? (npuStatus.engine_path === 'cpu_direct' ? _('Initialized') : _('Attached'))
					: _('Detached');
				var npuSub = _('Bridge: %s').format(fttr.text(npuStatus.bridge)) +
					(npuStatus.engine_path ? (' · ' + fttr.npuEnginePathLabel(npuStatus.engine_path)) : '');
				kpiCards.push(fttr.card(_('NPU Engine'), fttr.badge(npuLabel, npuStatus.engine_attached ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [_('%d bound flows').format(npuStatus.bound_entries || 0)]),
					E('p', { class: 'ft-note' }, [npuSub])
				]));
			}

			kpiMount.replaceChildren.apply(kpiMount, kpiCards);

			var calProfileRaw = platform && platform.operations && platform.operations.calibration_profile;
			var calProfileLabel = (isTyfza1 && tr.model && calProfileRaw)
				? (tr.model + ' (' + calProfileRaw + ')')
				: fttr.text(calProfileRaw);
			var platformRows = [
				[_('Platform ID'), E('code', { class: 'ft-mono' }, [fttr.text(platform && platform.platform_id)])],
				[_('OLT Hardware Core'), E('span', { style: 'display:inline-flex;align-items:center;gap:6px' }, [
					fttr.badge(hw.coreShort, hw.isAsic ? 'good' : 'info'),
					E('code', { class: 'ft-mono' }, [hw.label])
				])],
				(platform && platform.board_name) ? [_('Board Variant'), E('code', { class: 'ft-mono' }, [platform.board_name])] : null,
				[_('Logical ONU slots'), String((platform && platform.onus && platform.onus.length) || 0)],
				[_('Calibration profile'), E('code', { class: 'ft-mono' }, [calProfileLabel])],
				[_('Downstream FEC support'), (platform && platform.operations && platform.operations.downstream_fec) ? _('Supported') : _('Hardware auto / unsupported')],
				[_('Downstream bridge'), E('code', { class: 'ft-mono' }, [fttr.text(status.downstream && status.downstream.bridge)])],
				[_('Bridge state'), (status.downstream && status.downstream.bridge_available) ? fttr.badge(_('Available'), 'good') : fttr.badge(_('Waiting'), 'warn')]
			];

			fttr.setChildren(opticalMount, [
				txNoEmit ? E('div', { class: 'ft-alert is-danger' }, [
					_('Optical TX gate is enabled, but BOSA (%s) reports no laser emission (TX: %s, Bias: %s mA). Check hardware TX_DIS / laser shutdown status.').format(
						tr.model || 'BOSA',
						fttr.formatPower(tr.tx_power_dbm),
						tr.laser_bias_current_ma != null ? Number(tr.laser_bias_current_ma).toFixed(2) : '—'
					)
				]) : null,
				E('div', { class: 'ft-grid-2' }, [
					fttr.card(
						_('BOSA DDMI Live Telemetry & Provenance'),
						txNoEmit
							? fttr.badge(_('No Laser Emission'), 'danger')
							: fttr.badge(tr.tx_enabled ? _('TX Active') : _('TX Disabled'), tr.tx_enabled ? 'good' : 'warn'),
						[
							renderDdmiMeasurements(tr),
							tr.calibration_sha256 ? E('p', { class: 'ft-note', style: 'margin-top:10px' }, [
								_('Calibration SHA-256: '), fttr.renderHash(tr.calibration_sha256)
							]) : null
						]
					),
					fttr.card(_('Platform & Downstream Bridge'), fttr.badge(platform ? (platform.vendor + ' ' + platform.model) : 'FTTR', 'info'), [
						fttr.kvRows(platformRows)
					])
				]),
				opticalCtrl.element,
				fttr.card(_('Downstream OMCI FEC Performance Monitoring (15-min interval)'), fttr.badge('G.988 ME 312', 'info'), [
					renderFecPmTable(onus)
				])
			]);

			if (!npuCtrl) {
				offloadMount.replaceChildren(widgets.renderRtl9617cOffload(ponStatus, peStatus));
			}
		}

		var liveMount = E('div', {}, [kpiMount, tabsMount, opticalMount, offloadMount, calMount, fpgaMount]);
		switchTab(activeTab);

		pageRoot = fttr.setupLivePage(
			_('FTTR Hardware, Offload & Diagnostics'),
			isTyfza1
				? (initHw.isAsic
					? _('Unified BOSA DDMI & optical control, RTL9617C L3FE/PE offload, TYFZA1 factory calibration, OMCI FEC PM, and UMM1001M ASIC diagnostics.')
					: _('Unified BOSA DDMI & optical control, RTL9617C L3FE/PE offload, TYFZA1 factory calibration, OMCI FEC PM, and FPGA diagnostics.'))
				: _('Unified optical transceiver control, hardware offload, calibration workbench, OMCI FEC monitoring, and FPGA register diagnostics.'),
			liveMount,
			renderAll,
			null,
			{
				eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Hardware Studio') : _('FTTR · Hardware Studio'),
				interval: 3,
				initialData: latestPayload,
				fetcher: function() {
					pollCount++;
					var wantOffload = (activeTab === 'offload') || (pollCount % 4 === 0);
					var tasks = [
						fttr.api.getStatus(),
						wantOffload ? fttr.api.getRtl9617cPonStatus().catch(function() { return latestPayload.ponStatus; }) : Promise.resolve(latestPayload.ponStatus),
						wantOffload ? fttr.api.getRtl9617cPeStatus().catch(function() { return latestPayload.peStatus; }) : Promise.resolve(latestPayload.peStatus)
					];
					if (supportsNpu && wantOffload)
						tasks.push(fttr.api.npuStatus().catch(function() { return latestPayload.npuStatus; }));
					else
						tasks.push(Promise.resolve(latestPayload.npuStatus));
					return Promise.all(tasks).then(function(res) {
						return { status: res[0], optical: latestPayload.optical, ponStatus: res[1], peStatus: res[2], npuStatus: res[3] };
					});
				}
			}
		);

		window.setTimeout(function() {
			if (!pageRoot || !pageRoot.isConnected) return;
			Promise.all([
				fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
				fttr.api.getRtl9617cPeStatus().catch(function() { return null; }),
				supportsNpu ? fttr.api.npuStatus().catch(function() { return null; }) : Promise.resolve(null)
			]).then(function(res) {
				if (!pageRoot || !pageRoot.isConnected) return;
				latestPayload.ponStatus = res[0];
				latestPayload.peStatus = res[1];
				latestPayload.npuStatus = res[2];
				renderAll(latestPayload);
			});
		}, 30);

		window.setTimeout(function() {
			if (!pageRoot || !pageRoot.isConnected) return;
			fttr.api.opticalStatus().then(function(opt) {
				if (!pageRoot || !pageRoot.isConnected || !opt) return;
				latestPayload.optical = opt;
				renderAll(latestPayload);
			}).catch(function() {});
		}, 300);

		return pageRoot;
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
