'use strict';
'require baseclass';
'require fttr.common as fttr';

function createHl202Panel() {
	var devices = [];
	var sources = [];
	var activeTab = 'report';

	var devSel = E('select', { class: 'cbi-input-select', style: 'min-width:260px' });
	var refreshBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action ft-btn-sm' }, [_('Refresh Devices')]);
	var statusNote = E('span', { class: 'ft-note' }, [_('Loading HL202 devices…')]);
	var summaryMount = E('div', { class: 'ft-grid' });
	var tabsMount = E('div', {});

	var reportOut = E('pre', { class: 'ft-pre' }, [_('Select an MQTT-ready HL202 device and click Read MQTT Report.')]);
	var accountsMount = E('div', {}, [E('p', { class: 'ft-note' }, [_('Click Load Accounts to manage HL202 local accounts over MQTT.')])]);
	var timeoutInp = E('input', { type: 'number', min: 5, max: 120, value: 15, style: 'width:76px' });
	var cmdInput = E('textarea', {
		class: 'cbi-input-textarea ft-mono',
		style: 'width:100%;min-height:96px;padding:8px 10px;border-radius:6px;border:1px solid var(--ft-border-2);background:var(--ft-surface-2);color:var(--ft-text)',
		placeholder: _('Enter shell commands to execute on selected HL202 (Ctrl+Enter to run)…')
	});
	var cmdOut = E('pre', { class: 'ft-pre' }, [_('Command output will appear here.')]);

	var srcSel = E('select', { class: 'cbi-input-select', style: 'min-width:220px' });
	var srcOut = E('pre', { class: 'ft-pre', style: 'display:none' });
	var sourcesPre = E('pre', { class: 'ft-pre' }, ['[]']);

	function selectedTarget() {
		var dev = devices.find(function(d) { return d.optical_sn === devSel.value; });
		if (!dev || !dev.can_execute || !dev.mqtt) return null;
		return {
			optical_sn: dev.optical_sn,
			onu_id: dev.onu_id,
			binding_generation: dev.mqtt.binding_generation
		};
	}

	function renderAccountRows(target, list) {
		var accounts = Array.isArray(list) ? list : [];
		if (!accounts.length) {
			accountsMount.replaceChildren(E('p', { class: 'ft-note' }, [_('No local accounts returned by HL202.')]));
			return;
		}
		accountsMount.replaceChildren.apply(accountsMount, accounts.map(function(acc) {
			var isAct = Boolean(acc.active);
			var pwInp = E('input', { type: 'password', class: 'cbi-input-text', placeholder: _('New password'), autocomplete: 'new-password', style: 'min-width:150px' });
			var rowMsg = E('span', { class: 'ft-note' });
			var stateBdg = fttr.badge(isAct ? _('Enabled') : _('Disabled'), isAct ? 'good' : '');
			var setPwBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button cbi-button-action ft-btn-sm',
				disabled: !L.hasViewPermission() ? '' : null,
				click: function() {
					var val = pwInp.value || '';
					if (!val) { rowMsg.textContent = _('Enter a non-empty password.'); return; }
					setPwBtn.disabled = true;
					rowMsg.textContent = _('Updating password…');
					fttr.api.hl202AccountUpdate(target, 'account_set_password', acc.entry, val, isAct).then(function(started) {
						return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
					}).then(function() {
						pwInp.value = '';
						rowMsg.textContent = _('Password updated.');
					}).catch(function(err) {
						rowMsg.textContent = err && err.message ? err.message : String(err);
					}).finally(function() { setPwBtn.disabled = !L.hasViewPermission(); });
				}
			}, [_('Set Password')]);

			var toggleBtn = E('button', {
				type: 'button',
				class: 'btn cbi-button ft-btn-sm ' + (isAct ? '' : 'cbi-button-apply'),
				disabled: !L.hasViewPermission() ? '' : null,
				click: function() {
					var nextAct = !isAct;
					toggleBtn.disabled = true;
					rowMsg.textContent = _('Updating account state…');
					fttr.api.hl202AccountUpdate(target, 'account_set_active', acc.entry, '', nextAct).then(function(started) {
						return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
					}).then(function(res) {
						var rb = res && res.accounts && res.accounts.find(function(x) { return x.entry === acc.entry; });
						isAct = rb ? Boolean(rb.active) : nextAct;
						stateBdg.className = 'ft-badge ' + (isAct ? 'ft-good' : '');
						stateBdg.textContent = isAct ? _('Enabled') : _('Disabled');
						toggleBtn.textContent = isAct ? _('Disable') : _('Enable');
						rowMsg.textContent = _('State updated.');
					}).catch(function(err) {
						rowMsg.textContent = err && err.message ? err.message : String(err);
					}).finally(function() { toggleBtn.disabled = !L.hasViewPermission(); });
				}
			}, [isAct ? _('Disable') : _('Enable')]);

			return E('div', { class: 'ft-opt-tile', style: 'margin-bottom:8px' }, [
				E('div', { class: 'ft-opt-head' }, [
					E('strong', {}, [(acc.username || _('Account')) + ' (Entry ' + acc.entry + ')']),
					stateBdg
				]),
				E('div', { class: 'ft-toolbar', style: 'margin-top:6px;margin-bottom:0' }, [pwInp, setPwBtn, toggleBtn, rowMsg])
			]);
		}));
	}

	var reportBtn = E('button', {
		type: 'button',
		class: 'btn cbi-button cbi-button-action ft-btn-sm',
		disabled: !L.hasViewPermission() ? '' : null,
		click: function() {
			var target = selectedTarget();
			if (!target || !L.hasViewPermission()) return;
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
		disabled: !L.hasViewPermission() ? '' : null,
		click: function() {
			var target = selectedTarget();
			if (!target || !L.hasViewPermission()) return;
			accountsMount.replaceChildren(E('p', { class: 'ft-note' }, [_('Loading accounts…')]));
			fttr.api.hl202AccountsStart(target).then(function(started) {
				return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
			}).then(function(res) {
				renderAccountRows(target, res && res.accounts);
			}).catch(function(err) {
				accountsMount.replaceChildren(E('div', { class: 'ft-alert is-danger' }, [err && err.message ? err.message : String(err)]));
			});
		}
	}, [_('Load Accounts')]);

	function runCommand() {
		var target = selectedTarget();
		if (!target || !L.hasViewPermission()) return;
		var script = (cmdInput.value || '').trim();
		if (!script) return;
		var sec = Math.max(5, Math.min(120, Number(timeoutInp.value || 15)));
		cmdOut.textContent = _('Executing command over MQTT…');
		fttr.api.hl202ExecStart(target, script, sec).then(function(started) {
			return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
		}).then(function(res) {
			cmdOut.textContent = JSON.stringify(res, null, 2);
		}).catch(function(err) {
			cmdOut.textContent = err && err.message ? err.message : String(err);
		});
	}

	var execBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply ft-btn-sm', click: runCommand }, [_('Execute Command')]);
	cmdInput.addEventListener('keydown', function(ev) {
		if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); runCommand(); }
	});

	var srcInspectBtn = E('button', {
		type: 'button',
		class: 'btn cbi-button cbi-button-action ft-btn-sm',
		disabled: !L.hasViewPermission() ? '' : null,
		click: function() {
			if (!L.hasViewPermission()) return;
			var src = sources.find(function(s) { return s.mqtt_mac === srcSel.value; });
			if (!src) return;
			srcOut.style.display = '';
			srcOut.textContent = _('Inspecting read-only MQTT source…');
			fttr.api.hl202Report({ mqtt_mac: src.mqtt_mac, binding_generation: src.binding_generation }).then(function(started) {
				return fttr.waitForJob(started, { pollFn: fttr.api.jobResult });
			}).then(function(res) {
				srcOut.textContent = JSON.stringify(res, null, 2);
			}).catch(function(err) {
				srcOut.textContent = err && err.message ? err.message : String(err);
			});
		}
	}, [_('Inspect Source Report (Read-Only)')]);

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
			E('p', { class: 'ft-note' }, [_('Shell executes on the selected ONU. Timeout does not cancel execution. Raw output can contain secrets.')]),
			cmdInput,
			E('div', { class: 'ft-toolbar', style: 'margin-top:8px' }, [
				E('label', { class: 'ft-note', style: 'display:inline-flex;align-items:center;gap:6px;margin:0' }, [_('Timeout (s)'), timeoutInp]),
				execBtn
			]),
			cmdOut
		]),
		sources: fttr.card(_('MQTT Source Identity Observations'), fttr.badge(_('Read-Only'), 'info'), [
			E('div', { class: 'ft-toolbar' }, [srcSel, srcInspectBtn]),
			srcOut,
			E('details', { style: 'margin-top:8px' }, [
				E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('Raw source observations (JSON)')]),
				sourcesPre
			])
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
		var canWrite = L.hasViewPermission();
		reportBtn.disabled = !ready || !canWrite;
		accountsBtn.disabled = !ready || !canWrite;
		execBtn.disabled = !ready || !canWrite;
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

	function reload() {
		refreshBtn.disabled = true;
		return fttr.api.hl202List().then(function(res) {
			devices = (res && res.devices) || [];
			sources = (res && res.sources) || [];
			var prev = devSel.value;
			devSel.replaceChildren.apply(devSel, devices.map(function(d) {
				return E('option', { value: d.optical_sn }, [
					(d.model || 'HL202') + ' / ' + d.optical_sn + ' (ONU ' + d.onu_id + ') — ' +
					(d.can_execute ? _('MQTT ready') : _('MQTT unavailable'))
				]);
			}));
			if (devices.some(function(d) { return d.optical_sn === prev; })) devSel.value = prev;
			srcSel.replaceChildren.apply(srcSel, sources.map(function(s) {
				return E('option', { value: s.mqtt_mac }, [s.mqtt_mac + ' — ' + fttr.text(s.reason)]);
			}));
			srcInspectBtn.disabled = sources.length === 0 || !L.hasViewPermission();
			sourcesPre.textContent = JSON.stringify(sources, null, 2);
			statusNote.textContent = devices.length
				? _('%d HL202 device(s) discovered.').format(devices.length)
				: _('No HL202 devices found.');
			syncSelection();
		}).catch(function(err) {
			statusNote.textContent = err && err.message ? err.message : String(err);
		}).finally(function() {
			refreshBtn.disabled = false;
		});
	}

	devSel.addEventListener('change', syncSelection);
	refreshBtn.addEventListener('click', reload);
	switchTab('report');
	reload();

	var root = E('div', {}, [
		fttr.card(_('HL202 Device Selection'), fttr.badge('H3C HL202', 'info'), [
			E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [devSel, refreshBtn, statusNote])
		]),
		summaryMount,
		tabsMount,
		panels.report,
		panels.accounts,
		panels.console,
		panels.sources
	]);

	return { element: root, reload: reload };
}

return baseclass.extend({
	createHl202Panel: createHl202Panel
});
