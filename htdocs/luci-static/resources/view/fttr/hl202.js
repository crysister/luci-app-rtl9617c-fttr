'use strict';
'require view';
'require ui';
'require fttr.common as fttr';

return view.extend({
	load: function() {
		return Promise.all([
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			fttr.api.hl202List().catch(function() { return { devices: [], sources: [] }; })
		]);
	},

	render: function(initial) {
		fttr.ensureCss();
		var platform = initial[0];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var devices = (initial[1] && initial[1].devices) || [];
		var sources = (initial[1] && initial[1].sources) || [];
		var activeTab = 'report';

		var devSel = E('select', { class: 'cbi-input-select', style: 'min-width:260px' });
		var refreshBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action ft-btn-sm' }, [_('Refresh Devices')]);
		var statusNote = E('span', { class: 'ft-note' });
		var summaryMount = E('div', { class: 'ft-grid' });
		var tabsMount = E('div', {});
		var reportOut = E('pre', { class: 'ft-pre' }, [_('Select an MQTT-ready HL202 device and click Read MQTT Report.')]);
		var accountsMount = E('div', {}, [E('p', { class: 'ft-note' }, [_('Click Load Accounts to query HL202 local accounts over MQTT.')])]);
		var cmdInput = E('textarea', {
			class: 'cbi-input-textarea ft-mono',
			style: 'width:100%;min-height:96px;padding:8px 10px;border-radius:6px;border:1px solid var(--ft-border-2);background:var(--ft-surface-2);color:var(--ft-text)',
			placeholder: 'uname -a'
		});
		var cmdOut = E('pre', { class: 'ft-pre' }, [_('Command output will appear here.')]);
		var sourcesPre = E('pre', { class: 'ft-pre' }, [JSON.stringify(sources, null, 2)]);

		function selectedTarget() {
			var dev = devices.find(function(d) { return d.optical_sn === devSel.value; });
			if (!dev || !dev.can_execute || !dev.mqtt) return null;
			return {
				optical_sn: dev.optical_sn,
				onu_id: dev.onu_id,
				binding_generation: dev.mqtt.binding_generation
			};
		}

		var reportBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button cbi-button-action ft-btn-sm',
			click: function() {
				var target = selectedTarget();
				if (!target) return;
				reportOut.textContent = _('Reading HL202 MQTT report…');
				fttr.api.hl202Report(target).then(function(started) {
					return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
				}).then(function(res) {
					reportOut.textContent = JSON.stringify(res, null, 2);
				}).catch(function(err) {
					reportOut.textContent = err && err.message ? err.message : String(err);
				});
			}
		}, [_('Read MQTT Report')]);

		var accountsBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button cbi-button-action ft-btn-sm',
			click: function() {
				var target = selectedTarget();
				if (!target) return;
				accountsMount.replaceChildren(E('p', { class: 'ft-note' }, [_('Loading accounts…')]));
				fttr.api.hl202AccountsStart(target).then(function(started) {
					return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
				}).then(function(res) {
					accountsMount.replaceChildren(E('pre', { class: 'ft-pre' }, [JSON.stringify(res, null, 2)]));
				}).catch(function(err) {
					accountsMount.replaceChildren(E('div', { class: 'ft-alert is-danger' }, [err && err.message ? err.message : String(err)]));
				});
			}
		}, [_('Load Accounts')]);

		var execBtn = E('button', {
			type: 'button',
			class: 'btn cbi-button cbi-button-apply ft-btn-sm',
			click: function() {
				var target = selectedTarget();
				if (!target || !L.hasViewPermission()) return;
				var script = (cmdInput.value || '').trim();
				if (!script) return;
				cmdOut.textContent = _('Executing command over MQTT…');
				fttr.api.hl202ExecStart(target, script, 15).then(function(started) {
					return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
				}).then(function(res) {
					cmdOut.textContent = JSON.stringify(res, null, 2);
				}).catch(function(err) {
					cmdOut.textContent = err && err.message ? err.message : String(err);
				});
			}
		}, [_('Execute Command')]);

		var panels = {
			report: fttr.card(_('MQTT Telemetry Report'), fttr.badge('MQTT', 'info'), [
				E('div', { class: 'ft-toolbar' }, [reportBtn]),
				reportOut
			]),
			accounts: fttr.card(_('HL202 User Accounts'), fttr.badge('MQTT', 'info'), [
				E('div', { class: 'ft-toolbar' }, [accountsBtn]),
				accountsMount
			]),
			console: fttr.card(_('Raw Command Console'), fttr.badge(_('Authenticated'), 'warn'), [
				cmdInput,
				E('div', { class: 'ft-toolbar', style: 'margin-top:8px' }, [execBtn]),
				cmdOut
			]),
			sources: fttr.card(_('MQTT Source Identity Observations'), fttr.badge(_('%d sources').format(sources.length), 'info'), [
				sourcesPre
			])
		};

		function switchTab(id) {
			activeTab = id;
			Object.keys(panels).forEach(function(k) { panels[k].style.display = k === id ? '' : 'none'; });
			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, [
				['report', _('MQTT Report')],
				['accounts', _('Accounts')],
				['console', _('Command Console')],
				['sources', _('MQTT Sources')]
			].map(function(t) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === t[0] ? ' is-active' : ''),
					click: function() { switchTab(t[0]); }
				}, [t[1]]);
			})));
		}

		function syncSelection() {
			var dev = devices.find(function(d) { return d.optical_sn === devSel.value; });
			var ready = Boolean(dev && dev.can_execute && dev.mqtt);
			reportBtn.disabled = !ready;
			accountsBtn.disabled = !ready;
			execBtn.disabled = !ready || !L.hasViewPermission();
			if (!dev) {
				summaryMount.replaceChildren(fttr.card(_('HL202 Sub-Gateways'), fttr.badge(_('None detected'), ''), [
					E('p', { class: 'ft-note' }, [_('No H3C HL202 optical sub-gateways are currently online or configured on this controller.')])
				]));
				return;
			}
			summaryMount.replaceChildren(
				fttr.card(_('Selected HL202'), fttr.badge(dev.model || 'HL202', 'info'), [
					E('div', { class: 'ft-kpi' }, [fttr.text(dev.optical_sn)]),
					E('p', { class: 'ft-note ft-mono' }, ['ONU-ID ' + dev.onu_id])
				]),
				fttr.card(_('Optical State'), fttr.badge(dev.optical_online ? _('Online') : _('Offline'), dev.optical_online ? 'good' : 'danger'), [
					E('div', { class: 'ft-kpi' }, [dev.optical_online ? _('O5 Active') : _('Offline')]),
					E('p', { class: 'ft-note' }, [_('Optical registration state')])
				]),
				fttr.card(_('MQTT Binding'), fttr.badge(ready ? _('MQTT Ready') : _('Unavailable'), ready ? 'good' : 'warn'), [
					E('div', { class: 'ft-kpi' }, [ready ? ('gen ' + dev.mqtt.binding_generation) : '—']),
					E('p', { class: 'ft-note' }, [ready ? _('Commands and telemetry unlocked') : _('Waiting for unambiguous MQTT binding')])
				])
			);
		}

		function rebuildList() {
			var prev = devSel.value;
			devSel.replaceChildren.apply(devSel, devices.map(function(d) {
				return E('option', { value: d.optical_sn }, [
					(d.model || 'HL202') + ' / ' + d.optical_sn + ' (ONU ' + d.onu_id + ') — ' +
					(d.can_execute ? _('MQTT ready') : _('MQTT unavailable'))
				]);
			}));
			if (devices.some(function(d) { return d.optical_sn === prev; }))
				devSel.value = prev;
			sourcesPre.textContent = JSON.stringify(sources, null, 2);
			statusNote.textContent = devices.length
				? _('%d HL202 device(s) discovered.').format(devices.length)
				: _('No HL202 devices found.');
			syncSelection();
		}

		devSel.addEventListener('change', syncSelection);
		refreshBtn.addEventListener('click', function() {
			refreshBtn.disabled = true;
			fttr.api.hl202List().then(function(res) {
				devices = (res && res.devices) || [];
				sources = (res && res.sources) || [];
				rebuildList();
			}).catch(function(err) {
				statusNote.textContent = err && err.message ? err.message : String(err);
			}).finally(function() {
				refreshBtn.disabled = false;
			});
		});

		rebuildList();
		switchTab('report');

		var mount = E('div', {}, [
			fttr.card(_('Device Selection'), fttr.badge(_('%d online').format(devices.length), devices.length ? 'good' : ''), [
				E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [devSel, refreshBtn, statusNote])
			]),
			summaryMount,
			tabsMount,
			panels.report,
			panels.accounts,
			panels.console,
			panels.sources
		]);

		return fttr.setupLivePage(
			_('HL202 Sub-Gateway Management'),
			_('MQTT telemetry reports, account management, and command console for H3C HL202 optical sub-gateways.'),
			mount,
			null,
			null,
			{ eyebrow: isTyfza1 ? _('RTL9617C / FTTR · HL202 Console') : _('FTTR · HL202 Console') }
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
