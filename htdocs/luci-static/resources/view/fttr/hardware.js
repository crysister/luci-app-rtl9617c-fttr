'use strict';
'require view';
'require fttr.common as fttr';
'require fttr.widgets as widgets';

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
		return Promise.all([
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			fttr.api.getStatus().catch(function() { return null; }),
			fttr.api.opticalStatus().catch(function() { return null; }),
			fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
			fttr.api.getRtl9617cPeStatus().catch(function() { return null; })
		]);
	},

	render: function(initial) {
		fttr.ensureCss();
		var platform = initial[0];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var tip = fttr.createTooltip();

		var activeTab = 'controller';
		var opticalCtrl = widgets.createOpticalControl(platform);
		var fpgaPanel = (platform && platform.operations && platform.operations.fpga_diagnostics)
			? widgets.createFpgaSampler(platform) : null;

		var kpiMount = E('div', { class: 'ft-grid' });
		var tabsMount = E('div', {});
		var controllerMount = E('div', {});
		var offloadMount = E('div', {});
		var onuMount = E('div', {});
		var fpgaMount = E('div', {}, fpgaPanel ? [fpgaPanel] : []);
		var latest = null;

		function switchTab(id) {
			activeTab = id;
			controllerMount.style.display = id === 'controller' ? '' : 'none';
			offloadMount.style.display = id === 'offload' ? '' : 'none';
			onuMount.style.display = id === 'onus' ? '' : 'none';
			fpgaMount.style.display = id === 'fpga' ? '' : 'none';
			if (latest) renderTabs(latest);
		}

		function renderTabs(data) {
			var defs = [
				['controller', _('Controller & BOSA DDMI')]
			];
			if (isTyfza1 || data.ponStatus || data.peStatus)
				defs.push(['offload', _('RTL9617C Offload & PE')]);
			defs.push(['onus', _('Sub-Gateways & FEC PM')]);
			if (fpgaPanel)
				defs.push(['fpga', _('FPGA Diagnostics')]);

			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, defs.map(function(d) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === d[0] ? ' is-active' : ''),
					click: function() { switchTab(d[0]); }
				}, [d[1]]);
			})));
		}

		function renderAll(data) {
			latest = data;
			var status = data.status || {};
			var optical = data.optical || null;
			var ponStatus = data.ponStatus || null;
			var peStatus = data.peStatus || null;
			var tr = status.optical_transceiver || {};
			var onus = status.sub_gateways || [];
			var online = onus.filter(function(o) { return o.state === 'o5_operation'; });
			var ipc = status.ipc || {};
			var jobs = status.jobs || {};

			if (optical) opticalCtrl.update(optical);

			var kpiCards = [
				fttr.card(_('Optical Transceiver (BOSA)'), fttr.badge(tr.calibration_applied ? _('Calibrated') : _('Uncalibrated'), tr.calibration_applied ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [fttr.text(tr.model)]),
					E('p', { class: 'ft-note ft-mono' }, [
						_('TX %s · %s/%s nm · %s/%s Gbps').format(
							fttr.formatPower(tr.tx_power_dbm),
							fttr.text(tr.wavelength_tx_nm), fttr.text(tr.wavelength_rx_nm),
							tr.phy_rate_downlink_gbps != null ? Number(tr.phy_rate_downlink_gbps).toFixed(3) : '—',
							tr.phy_rate_uplink_gbps != null ? Number(tr.phy_rate_uplink_gbps).toFixed(3) : '—'
						)
					])
				]),
				fttr.card(_('PON MAC & FPGA Owner'), fttr.badge(status.fpga_status === 'ready' ? _('Ready') : fttr.text(status.fpga_status), status.fpga_status === 'ready' ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [(optical && optical.tx_enabled) ? _('1490 nm TX On') : _('TX Off')]),
					E('p', { class: 'ft-note' }, [
						_('Actor: %s · Discovery: %s').format(
							fttr.text(optical && optical.actor_state),
							(optical && optical.discovery_active) ? _('Active') : _('Inactive')
						)
					])
				]),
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
			}

			kpiMount.replaceChildren.apply(kpiMount, kpiCards);
			renderTabs(data);

			controllerMount.replaceChildren(
				E('div', { class: 'ft-grid-2' }, [
					fttr.card(_('BOSA DDMI Live Telemetry & Provenance'), fttr.badge(tr.tx_enabled ? _('TX Active') : _('TX Disabled'), tr.tx_enabled ? 'good' : 'warn'), [
						renderDdmiMeasurements(tr),
						tr.calibration_sha256 ? E('p', { class: 'ft-note ft-mono', style: 'margin-top:10px' }, [
							_('Calibration SHA-256: %s').format(tr.calibration_sha256)
						]) : null
					]),
					fttr.card(_('Platform & Downstream Bridge'), fttr.badge(platform ? (platform.vendor + ' ' + platform.model) : 'FTTR', 'info'), [
						fttr.kvRows([
							[_('Platform ID'), E('code', { class: 'ft-mono' }, [fttr.text(platform && platform.platform_id)])],
							[_('Logical ONU slots'), String((platform && platform.onus && platform.onus.length) || 0)],
							[_('Calibration profile'), E('code', { class: 'ft-mono' }, [fttr.text(platform && platform.operations && platform.operations.calibration_profile)])],
							[_('Downstream FEC support'), (platform && platform.operations && platform.operations.downstream_fec) ? _('Supported') : _('Hardware auto / unsupported')],
							[_('Downstream bridge'), E('code', { class: 'ft-mono' }, [fttr.text(status.downstream && status.downstream.bridge)])],
							[_('Bridge state'), (status.downstream && status.downstream.bridge_available) ? fttr.badge(_('Available'), 'good') : fttr.badge(_('Waiting'), 'warn')]
						])
					])
				]),
				opticalCtrl.element
			);

			offloadMount.replaceChildren(widgets.renderRtl9617cOffload(ponStatus, peStatus, tip));

			onuMount.replaceChildren(
				fttr.card(_('Registered Sub-Gateways'), fttr.badge(_('%d online').format(online.length), online.length ? 'good' : ''), [
					widgets.renderOnuTable(onus)
				]),
				fttr.card(_('Downstream OMCI FEC Performance Monitoring (15-min interval)'), fttr.badge('G.988 ME 312', 'info'), [
					renderFecPmTable(onus)
				]),
				fttr.card(_('Logical Switch Ports'), fttr.badge(_('%d ports').format((status.switch_ports || []).length), 'info'), [
					widgets.renderPortMatrix(status.switch_ports, status.downstream, onus, tip)
				])
			);
		}

		var liveMount = E('div', {}, [kpiMount, tabsMount, controllerMount, offloadMount, onuMount, fpgaMount]);
		switchTab('controller');

		return fttr.setupLivePage(
			_('FTTR Hardware & Offload Studio'),
			isTyfza1
				? _('Controller BOSA DDMI registers, RTL9617C L3FE flow offload, Taroko PE coprocessors, OMCI FEC PM, and live Pango P2GL FPGA register diagnostics.')
				: _('Controller transceiver telemetry, optical hardware controls, OMCI FEC monitoring, and FPGA register diagnostics.'),
			liveMount,
			renderAll,
			null,
			{
				eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Hardware Diagnostics') : _('FTTR · Hardware Diagnostics'),
				interval: 3,
				initialData: {
					status: initial[1],
					optical: initial[2],
					ponStatus: initial[3],
					peStatus: initial[4]
				},
				fetcher: function() {
					return Promise.all([
						fttr.api.getStatus(),
						fttr.api.opticalStatus().catch(function() { return null; }),
						fttr.api.getRtl9617cPonStatus().catch(function() { return null; }),
						fttr.api.getRtl9617cPeStatus().catch(function() { return null; })
					]).then(function(res) {
						return { status: res[0], optical: res[1], ponStatus: res[2], peStatus: res[3] };
					});
				}
			}
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
