'use strict';
'require view';
'require ui';
'require fttr.common as fttr';
'require fttr.mib as mib';
'require fttr.widgets as widgets';
'require fttr.hl202-panel as hl202Panel';

function renderAcsWake(wake) {
	if (!wake || !wake.state) return null;
	var hints = {
		default_credentials_unavailable: _('No verified default credentials. Turn off backend defaults and enter this device\'s existing Connection Request credentials.'),
		missing_credentials: _('Enter this device\'s Connection Request username and password in its CWMP settings.'),
		authentication_rejected: _('The device returned 401 after Digest authentication. Check its Connection Request username and password.'),
		digest_challenge_unavailable: _('The device returned 401 without a usable Digest challenge. Check the Connection Request port and Digest support.'),
		invalid_url: _('The device did not advertise a usable Connection Request URL matching its Inform source.'),
		http_rejected: _('The device rejected the Connection Request.'),
		unauthenticated: _('The device replied without Digest authentication. Active wake-up is unverified.'),
		transport_error: _('Could not complete the Connection Request. Check the management network and port.'),
		response_too_large: _('The Connection Request HTTP response exceeded the size limit.'),
		requesting: _('Sending Connection Request…'),
		waiting_callback: _('HTTP request accepted; waiting for Event 6 Inform.'),
		callback_not_observed: _('HTTP request accepted, but no Event 6 Inform was observed. Periodic Inform may still be working.'),
		callback_observed: _('HTTP request accepted and Event 6 Inform observed.')
	};
	var isInfo = ['requesting', 'waiting_callback', 'callback_observed'].indexOf(wake.state) >= 0;
	var needsCfg = ['default_credentials_unavailable', 'missing_credentials', 'authentication_rejected'].indexOf(wake.state) >= 0;
	return E('div', { class: 'ft-alert ' + (isInfo ? 'is-info' : 'is-warn'), style: 'margin-top:8px' }, [
		E('strong', {}, [_('ACS Connection Request: ')]),
		hints[wake.state] || wake.state,
		(wake.http_status != null && wake.state !== 'authentication_rejected' && wake.state !== 'digest_challenge_unavailable')
			? (' (HTTP ' + wake.http_status + ')') : '',
		needsCfg ? ' ' : null,
		needsCfg ? E('a', { href: L.url('admin', 'network', 'fttr', 'config') }, [_('Open FTTR configuration') + ' →']) : null
	]);
}

function renderItemsTable(items) {
	var list = items || [];
	if (!list.length)
		return E('p', { class: 'ft-note' }, [_('No desired provisioning items configured for this device.')]);
	return E('div', { class: 'ft-table-wrap' }, [
		E('table', { class: 'ft-table' }, [
			E('thead', {}, [E('tr', {}, [
				E('th', {}, [_('Item')]),
				E('th', {}, [_('Type')]),
				E('th', {}, [_('State')]),
				E('th', {}, [_('Freshness')]),
				E('th', {}, [_('Updated / Task')]),
				E('th', {}, [_('Details / Changes')])
			])]),
			E('tbody', {}, list.map(function(it) {
				var changes = (it.changes || []).map(function(c) {
					return E('div', { class: 'ft-mono', style: 'font-size:11px' }, [c.name + ' = ' + c.desired]);
				});
				return E('tr', {}, [
					E('td', {}, [E('strong', {}, [fttr.text(it.name || it.id)])]),
					E('td', {}, [fttr.badge(fttr.text(it.service_type || it.kind), 'info')]),
					E('td', {}, [fttr.stateBadge(it.state)]),
					E('td', {}, [
						it.current_revision ? fttr.badge(_('Current rev'), 'info') : fttr.badge(_('Previous rev'), ''),
						' ',
						it.management_fresh ? fttr.badge(_('Fresh'), 'good') : fttr.badge(_('Stale'), 'warn')
					]),
					E('td', { class: 'ft-mono' }, [
						fttr.formatDate(it.updated_at),
						it.task_id != null ? E('div', { style: 'margin-top:2px' }, [fttr.badge(_('Task #%s').format(String(it.task_id)), '')]) : null
					]),
					E('td', { class: 'ft-wrap' }, [
						it.reason ? E('div', { class: 'ft-note', style: 'margin:0' }, [it.reason]) : null
					].concat(changes))
				]);
			}))
		])
	]);
}

function renderBridgeCard(title, obj, kind) {
	if (!obj) return null;
	var rules = obj.rules || [];
	var nftText = '';
	if (rules.length) {
		if (kind === 'mqtt') {
			nftText = 'table bridge fttr_mqtt_redirect\n' +
				rules.map(function(r) { return '  ' + (r.bridge_rule || ''); }).join('\n') +
				'\n\ntable ip fttr_mqtt_redirect\n' +
				rules.map(function(r) { return '  ' + (r.ip_rule || ''); }).join('\n');
		} else {
			var bLines = [], iLines = [];
			rules.forEach(function(r) {
				(r.bridge_rules || []).forEach(function(l) { bLines.push('  ' + l); });
				(r.ip_rules || []).forEach(function(l) { iLines.push('  ' + l); });
			});
			nftText = [
				bLines.length ? ('table bridge fttr_acs_redirect\n' + bLines.join('\n')) : '',
				iLines.length ? ('table ip fttr_acs_redirect\n' + iLines.join('\n')) : ''
			].filter(Boolean).join('\n\n');
		}
	}

	return fttr.card(title, fttr.stateBadge(obj.state || (obj.enabled ? 'enabled' : 'disabled')), [
		fttr.kvRows([
			[_('Enabled'), obj.enabled ? fttr.badge(_('Enabled'), 'good') : fttr.badge(_('Disabled'), '')],
			[_('LAN origin'), fttr.text(obj.lan_origin)],
			[_('Active rules'), String(obj.active_rules || 0)],
			kind === 'mqtt' ? [_('Broker listen'), E('code', { class: 'ft-mono' }, [fttr.text(obj.broker_listen)])] : null,
			kind === 'mqtt' && obj.upstream_gateway ? [_('Upstream gateway'), E('code', { class: 'ft-mono' }, [obj.upstream_gateway])] : null,
			kind === 'acs' ? [_('Path mode'), E('code', { class: 'ft-mono' }, [fttr.text(obj.path_mode)])] : null,
			kind === 'acs' ? [_('Management gateway (Opt 3)'), obj.management_gateway ? _('Enabled') : _('Disabled')] : null,
			kind === 'acs' && obj.lan_listen ? [_('LAN ACS listener'), E('code', { class: 'ft-mono' }, [obj.lan_listen])] : null,
			kind === 'acs' && obj.management_listen ? [_('Management ACS listener'), E('code', { class: 'ft-mono' }, [obj.management_listen])] : null
		]),
		obj.error ? E('div', { class: 'ft-alert is-danger', style: 'margin-top:8px' }, [obj.error]) :
			(obj.reason ? E('p', { class: 'ft-note', style: 'margin-top:6px' }, [obj.reason]) : null),
		rules.length ? E('details', { style: 'margin-top:8px' }, [
			E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Active redirect rules (%d) & nftables').format(rules.length)]),
			nftText ? E('pre', { class: 'ft-pre' }, [nftText]) : null,
			E('pre', { class: 'ft-pre' }, [JSON.stringify(rules, null, 2)])
		]) : null
	]);
}

function renderBearersCard(bearers) {
	if (!bearers) return null;
	var rows = bearers.bearers || [];
	return E('details', { open: true, style: 'margin-top:8px' }, [
		E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [
			_('OpenWrt OMCI bearers (%d)').format(rows.length)
		]),
		E('div', { class: 'ft-pill-cloud', style: 'margin:6px 0' }, [
			fttr.stateBadge(bearers.status || 'unknown'),
			fttr.badge(_('Verified: %s').format(bearers.verified ? _('Yes') : _('No')), bearers.verified ? 'good' : 'warn'),
			bearers.pending_cleanup ? fttr.badge(_('Pending cleanup'), 'warn') : null
		]),
		rows.length ? E('div', { class: 'ft-table-wrap' }, [
			E('table', { class: 'ft-table' }, [
				E('thead', {}, [E('tr', {}, [
					E('th', {}, [_('Service')]),
					E('th', {}, [_('VLAN')]),
					E('th', {}, [_('Scope')]),
					E('th', {}, [_('Bridge')]),
					E('th', {}, [_('VPORT')]),
					E('th', {}, [_('GEM')]),
					E('th', {}, [_('Verified')])
				])]),
				E('tbody', {}, rows.map(function(b) {
					return E('tr', {}, [
						E('td', { class: 'ft-mono' }, [fttr.text(b.service_id)]),
						E('td', { class: 'ft-mono' }, [fttr.text(b.vid)]),
						E('td', {}, [fttr.text(b.scope)]),
						E('td', { class: 'ft-mono' }, [fttr.text(b.bridge)]),
						E('td', { class: 'ft-mono' }, [fttr.text(b.vport)]),
						E('td', { class: 'ft-mono' }, [fttr.text(b.gem_id)]),
						E('td', {}, [b.verified ? fttr.badge(_('Yes'), 'good') : fttr.badge(_('No'), 'warn')])
					]);
				}))
			])
		]) : E('p', { class: 'ft-note' }, [_('No OpenWrt OMCI bearers recorded yet.')])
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
				fttr.api.getCapabilities().catch(function() { return null; }),
				fttr.api.getSync().catch(function() { return null; }),
				fttr.api.getStatus().catch(function() { return null; }),
				fttr.api.configCheck().catch(function(e) { return { error: String(e) }; })
			]);
		});
	},

	render: function(initial) {
		fttr.ensureCss();
		if (initial && initial.missingNode)
			return fttr.renderMissingNodePanel(_('Devices & Sync Hub'));
		var svcState = initial[0] || { known: false, enabled: true, running: true };
		var platform = initial[1];
		var caps = initial[2];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';

		if (svcState.known && !svcState.running) {
			return fttr.setupLivePage(
				_('Devices & Sync Hub'),
				_('Sub-gateway inventory, TR-069 CWMP synchronization, and OMCI diagnostics.'),
				fttr.renderStoppedPanel(svcState, function() { window.location.reload(); }),
				null,
				null,
				{
					eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Devices & Sync') : _('FTTR · Devices & Sync'),
					extraControls: [
						function() {
							return fttr.createMasterSwitch(svcState, { onDone: function() { window.location.reload(); } });
						}
					]
				}
			);
		}

		var showHl202 = Boolean(caps && caps.pages && caps.pages.hl202);
		var tip = fttr.createTooltip();

		var allowedTabs = showHl202 ? ['sync', 'onus', 'hl202'] : ['sync', 'onus'];
		var activeTab = fttr.initialTabFromHash(allowedTabs, 'sync');

		var kpiMount = E('div', { class: 'ft-grid' });
		var tabsMount = E('div', {});
		var syncMount = E('div', {});
		var onusMount = E('div', {});
		var hl202Ctrl = showHl202 ? hl202Panel.createHl202Panel() : null;
		var hl202Mount = E('div', {}, hl202Ctrl ? [hl202Ctrl.element] : []);

		var busy = false;
		var feedbackEl = E('span', { class: 'ft-note' });
		var targetSel = E('select', { class: 'cbi-input-select', 'aria-label': _('Sync target') });
		var latestRefresh = null;
		var latestData = null;

		function switchTab(id) {
			activeTab = id;
			fttr.setTabHash(id);
			syncMount.style.display = id === 'sync' ? '' : 'none';
			onusMount.style.display = id === 'onus' ? '' : 'none';
			hl202Mount.style.display = id === 'hl202' ? '' : 'none';
			renderTabs();
		}

		function renderTabs() {
			var defs = [
				['sync', _('CWMP & Config Sync')],
				['onus', _('Online ONUs & Ports')]
			];
			if (showHl202) defs.push(['hl202', _('HL202 Console')]);
			tabsMount.replaceChildren(E('div', { class: 'ft-tabs' }, defs.map(function(d) {
				return E('button', {
					type: 'button',
					class: 'ft-tab' + (activeTab === d[0] ? ' is-active' : ''),
					click: function() { switchTab(d[0]); }
				}, [d[1]]);
			})));
		}

		function runSync(action, target, label) {
			if (busy || !L.hasViewPermission()) return;
			busy = true;
			feedbackEl.textContent = label + '…';
			fttr.api.sync(action, target || 'all', null, null).then(function(res) {
				feedbackEl.textContent = (res && (res.message || res.status)) || _('%s completed.').format(label);
				if (latestRefresh) return latestRefresh();
			}).catch(function(err) {
				feedbackEl.textContent = _('%s failed: %s').format(label, err && err.message ? err.message : String(err));
			}).finally(function() {
				busy = false;
			});
		}

		function confirmResetDevice(dev) {
			ui.showModal(_('Reset Synchronization State'), [
				E('p', {}, [_('Clear old tasks and managed-object records for %s (%s) after a factory reset? The next preview or apply reads the device again.').format(dev.name || dev.device, dev.optical_sn || '—')]),
				E('div', { class: 'right' }, [
					E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Cancel')]),
					' ',
					E('button', {
						type: 'button',
						class: 'btn cbi-button cbi-button-negative',
						click: function() {
							ui.hideModal();
							runSync('reset', dev.device, _('Resetting %s').format(dev.name || dev.device));
						}
					}, [_('Confirm Reset')])
				])
			]);
		}

		function renderAll(data) {
			latestData = data;
			var syncData = data.sync || {};
			var status = data.status || {};
			var check = data.check || {};
			var mgmt = syncData.management_network || {};
			var devices = syncData.devices || [];
			var pending = syncData.pending_devices || [];
			var onlineOnus = status.sub_gateways || [];
			var o5Onus = onlineOnus.filter(function(o) { return o.state === 'o5_operation'; });
			var slotsTotal = (platform && platform.onus && platform.onus.length) || (status.switch_ports && status.switch_ports.length) || 16;
			var readyDevs = devices.filter(function(d) {
				return d.provisioning && (d.provisioning.state === 'completed' || d.provisioning.state === 'verified');
			}).length;
			var desired = mgmt.desired || {};
			var applied = mgmt.applied || {};

			/* Preserve target selector options cleanly */
			var prevTarget = targetSel.value || 'all';
			targetSel.replaceChildren.apply(targetSel, [E('option', { value: 'all' }, [_('All enrolled devices')])].concat(
				devices.map(function(d) {
					return E('option', { value: d.device }, [(d.name || d.optical_sn || d.device) + ' (' + (d.optical_sn || d.device) + ')']);
				})
			));
			if (prevTarget === 'all' || devices.some(function(d) { return d.device === prevTarget; }))
				targetSel.value = prevTarget;

			kpiMount.replaceChildren(
				fttr.card(_('Provisioning Engine'), fttr.badge(syncData.enabled ? _('Enabled') : _('Disabled'), syncData.enabled ? 'good' : ''), [
					E('div', { class: 'ft-kpi' }, [fttr.text(syncData.mode || 'manual').toUpperCase()]),
					E('p', { class: 'ft-note ft-mono' }, [_('Revision: %s · Triggers: %d').format(fttr.text(syncData.revision), (syncData.triggers || []).length)])
				]),
				fttr.card(_('Management Network (br-tr069)'), fttr.stateBadge(mgmt.state || 'disabled'), [
					E('div', { class: 'ft-kpi' }, [fttr.text(applied.address || desired.address || '—')]),
					E('p', { class: 'ft-note ft-mono' }, [
						_('VLAN: %s · DHCP: %s').format(
							((applied.vlan || desired.vlan || []).join(', ')) || '—',
							(applied.dhcp_enabled || desired.dhcp_enabled) ? _('On') : _('Off')
						)
					])
				]),
				fttr.card(_('Online & Managed ONUs'), fttr.badge(_('%d ready').format(readyDevs), readyDevs ? 'good' : 'info'), [
					E('div', { class: 'ft-kpi' }, [o5Onus.length + ' O5 · ' + devices.length + ' ' + _('enrolled')]),
					fttr.meterBar(o5Onus.length, Math.max(1, slotsTotal), o5Onus.length ? 'good' : 'info'),
					E('p', { class: 'ft-note' }, [_('%d / %d optical slots active').format(o5Onus.length, slotsTotal)])
				]),
				fttr.card(_('ACS & MQTT Bridges'), fttr.badge(check.error ? _('Check warning') : _('Config OK'), check.error ? 'warn' : 'good'), [
					E('div', { class: 'ft-kpi' }, [
						_('%d rules').format(((syncData.acs_bridge && syncData.acs_bridge.active_rules) || 0) + ((syncData.mqtt_bridge && syncData.mqtt_bridge.active_rules) || 0))
					]),
					E('p', { class: 'ft-note' }, [
						_('ACS: %s · MQTT: %s').format(
							fttr.stateMeta((syncData.acs_bridge && syncData.acs_bridge.state) || 'disabled').label,
							fttr.stateMeta((syncData.mqtt_bridge && syncData.mqtt_bridge.state) || 'disabled').label
						)
					])
				])
			);

			var canWrite = L.hasViewPermission();
			var mgmtPlan = mgmt.plan || [];
			var controlsCard = fttr.card(_('Synchronization Controls'), fttr.badge(syncData.config_load ? syncData.config_load.state : 'ready', 'info'), [
				check.error ? E('div', { class: 'ft-alert is-danger' }, [String(check.error)]) : null,
				syncData.error ? E('div', { class: 'ft-alert is-danger' }, [String(syncData.error)]) : null,
				E('div', { class: 'ft-toolbar' }, [
					targetSel,
					E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', disabled: !canWrite ? '' : null, click: function() { runSync('plan', targetSel.value, _('Planning sync')); } }, [_('Plan Differences')]),
					E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply', disabled: (!canWrite || !syncData.enabled) ? '' : null, click: function() { runSync('apply', targetSel.value, _('Applying differences')); } }, [_('Apply Differences')]),
					E('button', { type: 'button', class: 'btn cbi-button', disabled: (!canWrite || !syncData.enabled) ? '' : null, click: function() { runSync('reconcile', targetSel.value, _('Reconciling devices')); } }, [_('Reconcile')]),
					E('button', { type: 'button', class: 'btn cbi-button', disabled: !canWrite ? '' : null, click: function() { runSync('retry', targetSel.value, _('Retrying pending tasks')); } }, [_('Retry Pending')])
				]),
				E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
					E('button', { type: 'button', class: 'btn cbi-button', disabled: !canWrite ? '' : null, click: function() { runSync('management_plan', 'all', _('Planning management network')); } }, [_('Plan Management Network')]),
					E('button', { type: 'button', class: 'btn cbi-button cbi-button-positive', disabled: !canWrite ? '' : null, click: function() { runSync('management_apply', 'all', _('Applying management network')); } }, [_('Apply Management Network')]),
					feedbackEl
				])
			]);

			var mgmtCard = fttr.card(_('Isolated TR-069 Management Bridge (br-tr069)'), fttr.stateBadge(mgmt.state || 'disabled'), [
				E('div', { class: 'ft-grid-2', style: 'margin-bottom:0' }, [
					fttr.kvRows([
						[_('Bridge interface'), E('code', { class: 'ft-mono' }, ['br-tr069'])],
						[_('Desired IPv4/prefix'), E('code', { class: 'ft-mono' }, [fttr.text(desired.address)])],
						[_('ACS URL'), E('code', { class: 'ft-mono' }, [fttr.text(desired.acs_url)])],
						[_('Management VLANs'), E('code', { class: 'ft-mono' }, [(desired.vlan || []).join(', ') || '—'])]
					]),
					fttr.kvRows([
						[_('Applied version'), E('code', { class: 'ft-mono' }, [fttr.text(mgmt.applied_version)])],
						[_('Desired version'), E('code', { class: 'ft-mono' }, [fttr.text(mgmt.desired_version)])],
						[_('OMCI management state'), syncData.omci_management ? fttr.stateBadge(syncData.omci_management.state) : '—'],
						[_('Ready'), mgmt.ready ? fttr.badge(_('Ready'), 'good') : fttr.badge(_('Not ready'), 'warn')]
					])
				]),
				mgmt.error ? E('div', { class: 'ft-alert is-danger', style: 'margin-top:8px' }, [mgmt.error]) : null,
				mgmtPlan.length ? E('details', { open: true, style: 'margin-top:8px' }, [
					E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Planned management network changes (%d)').format(mgmtPlan.length)]),
					E('pre', { class: 'ft-pre' }, [JSON.stringify(mgmtPlan, null, 2)])
				]) : null
			]);

			var pendingCard = pending.length ? fttr.card(_('Unenrolled / Pending Devices'), fttr.badge(_('%d detected').format(pending.length), 'warn'), [
				E('pre', { class: 'ft-pre' }, [JSON.stringify(pending, null, 2)])
			]) : null;

			var devCards = !devices.length
				? [fttr.card(_('Enrolled Devices'), fttr.badge(_('None'), ''), [
					E('p', { class: 'ft-note' }, [_('No sub-gateways enrolled in UCI yet. Add a device under Configuration → Devices & Groups.')])
				])]
				: devices.map(function(dev) {
					var boot = dev.acs_bootstrap || {};
					var prov = dev.provisioning || {};
					var omciMgmt = dev.omci_management || {};
					var liveOnu = onlineOnus.find(function(o) { return o.serial_number === dev.optical_sn; });
					var opActive = ['completed', 'not_started', 'interrupted', 'disabled'].indexOf(prov.state) < 0;
					var bizEn = dev.provisioning_adapter !== 'none';
					var nowSec = Math.floor(Date.now() / 1000);
					var retryIn = (prov.next_retry_at && prov.next_retry_at > nowSec) ? (prov.next_retry_at - nowSec) : null;

					return fttr.card(
						(dev.name || dev.optical_sn || dev.device) + ' · ' + fttr.text(dev.optical_sn),
						E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [
							fttr.stateBadge(dev.management && dev.management.state),
							dev.mqtt ? fttr.stateBadge(dev.mqtt.state) : null,
							fttr.stateBadge(prov.state)
						]),
						[
							E('div', { class: 'ft-grid-3' }, [
								fttr.kvRows([
									[_('Group / Template'), (dev.group_name || dev.group || '—') + ' / ' + (dev.template_name || dev.template || '—')],
									[_('OMCI adapter'), E('code', { class: 'ft-mono' }, [fttr.text(dev.omci_adapter)])],
									[_('ACS bootstrap'), E('code', { class: 'ft-mono' }, [fttr.text(dev.bootstrap_adapter)])],
									[_('Provisioning'), E('code', { class: 'ft-mono' }, [fttr.text(dev.provisioning_adapter)])]
								]),
								fttr.kvRows([
									[_('ACS bootstrap state'), fttr.stateBadge(boot.state || 'disabled')],
									[_('OMCI management'), fttr.stateBadge(omciMgmt.state || 'not_verified')],
									[_('Local ACS listener'), E('code', { class: 'ft-mono' }, [boot.listener && boot.listener.listen ? (boot.listener.listen + (boot.listener.path || '')) : '—'])],
									[_('Last Inform'), fttr.formatDate(boot.last_inform)]
								]),
								fttr.kvRows([
									[_('CWMP ID'), E('code', { class: 'ft-mono' }, [fttr.text(dev.management && dev.management.cwmp_id)])],
									[_('Optical online'), (dev.management && dev.management.optical_online) ? fttr.badge(_('Online'), 'good') : fttr.badge(_('Offline'), 'warn')],
									[_('Wi-Fi sync'), fttr.stateBadge(dev.wifi_sync || 'disabled')],
									[_('OMCI auth'), dev.omci_auth ? fttr.stateBadge(dev.omci_auth.state) : '—']
								])
							]),
							renderAcsWake(dev.management && dev.management.acs_wake),
							boot.reason ? E('div', { class: 'ft-alert is-warn', style: 'margin-top:8px' }, [boot.reason]) : null,
							boot.state === 'awaiting_apply' ? E('div', { class: 'ft-alert is-warn', style: 'display:flex;align-items:center;flex-wrap:wrap;gap:10px' }, [
								E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-positive ft-btn-sm',
									disabled: !canWrite ? '' : null,
									click: function() { runSync('management_apply', 'all', _('Authorizing management settings')); }
								}, [_('Authorize and apply management settings')]),
								E('span', { class: 'ft-note', style: 'margin:0' }, [_('Authorizes recovery of child ACS settings after management drift or service restart.')])
							]) : null,
							[boot.last_error, boot.link_identity_error, boot.persistence_error, boot.listener && boot.listener.error, boot.endpoint_notice].filter(Boolean).map(function(err) {
								return E('div', { class: 'ft-alert is-danger' }, [err]);
							})[0] || null,
							(boot.manual_steps && boot.manual_steps.length) ? E('details', { style: 'margin:6px 0 10px' }, [
								E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Management setup / reachability guidance')]),
								E('ol', { class: 'ft-note', style: 'padding-left:20px' }, boot.manual_steps.map(function(st) { return E('li', {}, [st]); }))
							]) : null,
							prov.reconcile_reason ? E('div', { class: 'ft-alert is-info' }, [prov.reconcile_reason]) : null,
							(prov.operation_error || prov.error) ? E('div', { class: 'ft-alert is-danger' }, [String(prov.operation_error || prov.error)]) : null,
							(prov.pending_cleanup || prov.effect_uncertain) ? E('div', { class: 'ft-pill-cloud', style: 'margin-bottom:8px' }, [
								prov.pending_cleanup ? fttr.badge(_('Pending cleanup'), 'warn') : null,
								prov.effect_uncertain ? fttr.badge(_('Effect uncertain'), 'warn') : null
							]) : null,
							prov.operation_id ? E('p', { class: 'ft-note ft-mono' }, [
								_('Operation: %s (%s) · Started: %s · Attempts: %d').format(
									fttr.text(prov.operation_id), fttr.text(prov.mode), fttr.formatDate(prov.started_at), prov.attempts || 0
								) + (retryIn ? (' · ' + _('Next retry in %ds').format(retryIn)) : '')
							]) : null,
							prov.cwmp_contract ? E('div', { class: 'ft-pill-cloud', style: 'margin-bottom:8px' }, [
								fttr.badge(_('Contract: %s').format(fttr.text(prov.cwmp_contract.contract)), 'info'),
								fttr.stateBadge(prov.cwmp_contract.state),
								prov.cwmp_contract.capabilities && prov.cwmp_contract.capabilities.wan ? fttr.badge('WAN: ' + prov.cwmp_contract.capabilities.wan, '') : null,
								prov.cwmp_contract.capabilities && prov.cwmp_contract.capabilities.wlan ? fttr.badge('WLAN: ' + prov.cwmp_contract.capabilities.wlan, '') : null
							]) : null,
							prov.reason ? E('p', { class: 'ft-note' }, [prov.reason]) : null,
							renderItemsTable(prov.items),
							renderBearersCard(prov.bearers),
							(prov.preflight || prov.checklist) ? E('details', { style: 'margin-top:8px' }, [
								E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('OpenWrt OMCI preflight & checklist')]),
								E('pre', { class: 'ft-pre' }, [JSON.stringify({
									preflight: prov.preflight || null,
									checklist: prov.checklist || null
								}, null, 2)])
							]) : null,
							dev.mqtt_bridge && dev.mqtt_bridge.state !== 'disabled' ? E('details', { style: 'margin-top:8px' }, [
								E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Bridge-mode MQTT access (%s)').format(fttr.stateMeta(dev.mqtt_bridge.state).label)]),
								fttr.kvRows([
									[_('Access mode'), E('code', { class: 'ft-mono' }, [fttr.text(dev.mqtt_bridge.mode)])],
									[_('Optical port'), E('code', { class: 'ft-mono' }, [fttr.text(dev.mqtt_bridge.interface)])],
									[_('Client IP / MAC'), E('code', { class: 'ft-mono' }, [fttr.text(dev.mqtt_bridge.client_ip) + ' · ' + fttr.text(dev.mqtt_bridge.client_mac)])],
									[_('Telemetry verified'), dev.mqtt_bridge.telemetry_verified ? fttr.badge(_('Verified'), 'good') : fttr.badge(_('Unverified'), 'warn')]
								])
							]) : null,
							E('div', { class: 'ft-actions-row' }, [
								E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-apply ft-btn-sm',
									disabled: (!canWrite || opActive || !syncData.enabled || !bizEn) ? '' : null,
									click: function() { runSync('apply', dev.device, _('Syncing %s').format(dev.name || dev.device)); }
								}, [_('Sync Now')]),
								E('button', {
									type: 'button',
									class: 'btn cbi-button ft-btn-sm',
									disabled: !canWrite ? '' : null,
									click: function() { confirmResetDevice(dev); }
								}, [_('Reset State')]),
								liveOnu ? E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-action ft-btn-sm',
									click: function() { mib.showOnuDetails(liveOnu, 'basic', platform); }
								}, [_('Inspect ONU / MIB')]) : null
							])
						]
					);
				});

			var bridgesGrid = E('div', { class: 'ft-grid-2' }, [
				renderBridgeCard(_('Arbitrary-IP ACS Redirect Bridge'), syncData.acs_bridge, 'acs'),
				renderBridgeCard(_('Bridge-Mode MQTT Redirect'), syncData.mqtt_bridge, 'mqtt')
			]);

			syncMount.replaceChildren.apply(syncMount, [controlsCard, mgmtCard, pendingCard].filter(Boolean).concat(devCards).concat([bridgesGrid]));

			onusMount.replaceChildren(
				fttr.card(_('Registered Optical Sub-Gateways'), fttr.badge(_('%d online').format(o5Onus.length), o5Onus.length ? 'good' : ''), [
					widgets.renderOnuTable(onlineOnus, { platform: platform })
				]),
				fttr.card(_('Logical FTTR Port Matrix (fttr1–fttr%d)').format((status.switch_ports || []).length || slotsTotal), fttr.badge(_('%d UP').format(o5Onus.length), 'info'), [
					widgets.renderPortMatrix(status.switch_ports, status.downstream, onlineOnus, tip, platform)
				])
			);
		}

		var liveMount = E('div', {}, [kpiMount, tabsMount, syncMount, onusMount, hl202Mount]);
		switchTab(activeTab);

		return fttr.setupLivePage(
			_('FTTR Devices & Synchronization'),
			_('Unified sub-gateway inventory, CWMP TR-069 & br-tr069 synchronization, OMCI/MIB inspection, and HL202 management.'),
			liveMount,
			renderAll,
			null,
			{
				eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Devices & Sync') : _('FTTR · Devices & Sync'),
				interval: 4,
				initialData: { sync: initial[3], status: initial[4], check: initial[5] },
				fetcher: function() {
					return Promise.all([
						fttr.api.getSync(),
						fttr.api.getStatus().catch(function() { return null; }),
						fttr.api.configCheck().catch(function(e) { return { error: String(e) }; })
					]).then(function(r) {
						return { sync: r[0], status: r[1], check: r[2] };
					});
				},
				extraControls: [
					function(refreshFn) {
						latestRefresh = refreshFn;
						return E('a', { class: 'btn cbi-button', href: L.url('admin', 'network', 'fttr', 'config') }, [_('Edit Configuration') + ' →']);
					}
				]
			}
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
