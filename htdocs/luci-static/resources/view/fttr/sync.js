'use strict';
'require view';
'require ui';
'require fttr.common as fttr';
'require fttr.mib as mib';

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
				E('th', {}, [_('Updated')]),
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
					E('td', { class: 'ft-mono' }, [fttr.formatDate(it.updated_at)]),
					E('td', { class: 'ft-wrap' }, [
						it.reason ? E('div', { class: 'ft-note', style: 'margin:0' }, [it.reason]) : null
					].concat(changes))
				]);
			}))
		])
	]);
}

function renderBridgeRulesCard(title, obj, kind) {
	if (!obj) return null;
	var rules = obj.rules || [];
	return fttr.card(title, fttr.stateBadge(obj.state || (obj.enabled ? 'enabled' : 'disabled')), [
		fttr.kvRows([
			[_('Enabled'), obj.enabled ? fttr.badge(_('Enabled'), 'good') : fttr.badge(_('Disabled'), '')],
			[_('LAN origin'), fttr.text(obj.lan_origin)],
			[_('Active rules'), String(obj.active_rules || 0)],
			kind === 'mqtt' ? [_('Broker listen'), E('code', { class: 'ft-mono' }, [fttr.text(obj.broker_listen)])] : null,
			kind === 'acs' ? [_('Path mode'), E('code', { class: 'ft-mono' }, [fttr.text(obj.path_mode)])] : null,
			kind === 'acs' ? [_('Management gateway (Opt 3)'), obj.management_gateway ? _('Enabled') : _('Disabled')] : null
		]),
		obj.error ? E('div', { class: 'ft-alert is-danger', style: 'margin-top:8px' }, [obj.error]) :
			(obj.reason ? E('p', { class: 'ft-note', style: 'margin-top:6px' }, [obj.reason]) : null),
		rules.length ? E('details', { style: 'margin-top:8px' }, [
			E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('Active redirect rules (%d)').format(rules.length)]),
			E('pre', { class: 'ft-pre' }, [JSON.stringify(rules, null, 2)])
		]) : null
	]);
}

return view.extend({
	load: function() {
		return Promise.all([
			fttr.api.getPlatformInfo().catch(function() { return null; }),
			fttr.api.getSync().catch(function() { return null; }),
			fttr.api.getStatus().catch(function() { return null; }),
			fttr.api.configCheck().catch(function(e) { return { error: String(e) }; })
		]);
	},

	render: function(initial) {
		fttr.ensureCss();
		var platform = initial[0];
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';

		var kpiMount = E('div', { class: 'ft-grid' });
		var actionsMount = E('div', {});
		var mgmtMount = E('div', {});
		var devicesMount = E('div', {});
		var bridgesMount = E('div', { class: 'ft-grid-2' });
		var busy = false;
		var feedbackEl = E('span', { class: 'ft-note' });
		var latestRefresh = null;

		function runSync(action, target, management, label) {
			if (busy || !L.hasViewPermission()) return;
			busy = true;
			feedbackEl.textContent = label + '…';
			fttr.api.sync(action, target || null, Boolean(management), null).then(function(res) {
				feedbackEl.textContent = (res && res.message) || _('%s completed.').format(label);
				if (latestRefresh) return latestRefresh();
			}).catch(function(err) {
				feedbackEl.textContent = _('%s failed: %s').format(label, err && err.message ? err.message : String(err));
			}).finally(function() {
				busy = false;
			});
		}

		function renderAll(data) {
			var syncData = data.sync || {};
			var status = data.status || {};
			var check = data.check || {};
			var mgmt = syncData.management_network || {};
			var devices = syncData.devices || [];
			var onlineOnus = status.sub_gateways || [];
			var readyDevs = devices.filter(function(d) {
				return d.provisioning && (d.provisioning.state === 'completed' || d.provisioning.state === 'verified');
			}).length;
			var desired = mgmt.desired || {};
			var applied = mgmt.applied || {};

			kpiMount.replaceChildren(
				fttr.card(_('Provisioning Engine'), fttr.badge(syncData.enabled ? _('Enabled') : _('Disabled'), syncData.enabled ? 'good' : ''), [
					E('div', { class: 'ft-kpi' }, [fttr.text(syncData.mode || 'manual').toUpperCase()]),
					E('p', { class: 'ft-note ft-mono' }, [_('Revision: %s').format(fttr.text(syncData.revision))])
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
				fttr.card(_('Managed Sub-Gateways'), fttr.badge(_('%d ready').format(readyDevs), readyDevs ? 'good' : 'info'), [
					E('div', { class: 'ft-kpi' }, [String(devices.length)]),
					fttr.meterBar(readyDevs, Math.max(1, devices.length), 'good'),
					E('p', { class: 'ft-note' }, [_('Enrolled devices tracked by CWMP/OMCI sync')])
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
			actionsMount.replaceChildren(
				fttr.card(_('Synchronization Controls'), fttr.badge(syncData.config_load ? syncData.config_load.state : 'ready', 'info'), [
					check.error ? E('div', { class: 'ft-alert is-danger' }, [String(check.error)]) : null,
					syncData.error ? E('div', { class: 'ft-alert is-danger' }, [String(syncData.error)]) : null,
					E('div', { class: 'ft-toolbar', style: 'margin-bottom:0' }, [
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', disabled: !canWrite, click: function() { runSync('plan', null, false, _('Planning sync')); } }, [_('Plan Differences')]),
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply', disabled: !canWrite, click: function() { runSync('apply', null, false, _('Applying differences')); } }, [_('Apply Differences')]),
						E('button', { type: 'button', class: 'btn cbi-button cbi-button-positive', disabled: !canWrite, click: function() { runSync('apply', null, true, _('Applying management network')); } }, [_('Apply Management Network')]),
						E('button', { type: 'button', class: 'btn cbi-button', disabled: !canWrite, click: function() { runSync('retry', null, false, _('Retrying failed tasks')); } }, [_('Retry Pending')]),
						feedbackEl
					])
				])
			);

			mgmtMount.replaceChildren(
				fttr.card(_('Isolated TR-069 Management Bridge Details'), fttr.stateBadge(mgmt.state || 'disabled'), [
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
					mgmt.error ? E('div', { class: 'ft-alert is-danger', style: 'margin-top:8px' }, [mgmt.error]) : null
				])
			);

			if (!devices.length) {
				devicesMount.replaceChildren(fttr.card(_('Enrolled Devices'), fttr.badge(_('None'), ''), [
					E('p', { class: 'ft-note' }, [_('No sub-gateways enrolled in UCI yet. Add a device under FTTR Configuration → Devices & Groups.')])
				]));
			} else {
				devicesMount.replaceChildren.apply(devicesMount, devices.map(function(dev) {
					var boot = dev.acs_bootstrap || {};
					var prov = dev.provisioning || {};
					var omciMgmt = dev.omci_management || {};
					var liveOnu = onlineOnus.find(function(o) { return o.serial_number === dev.optical_sn; });
					return fttr.card(
						(dev.name || dev.optical_sn || dev.device) + ' · ' + fttr.text(dev.optical_sn),
						E('div', { style: 'display:flex;gap:6px;flex-wrap:wrap' }, [
							fttr.stateBadge(dev.management && dev.management.state),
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
							boot.reason ? E('div', { class: 'ft-alert is-warn' }, [boot.reason]) : null,
							prov.reason ? E('p', { class: 'ft-note' }, [prov.reason]) : null,
							(boot.manual_steps && boot.manual_steps.length) ? E('details', { style: 'margin:6px 0 10px' }, [
								E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [_('Management setup / reachability guidance')]),
								E('ol', { class: 'ft-note', style: 'padding-left:20px' }, boot.manual_steps.map(function(st) { return E('li', {}, [st]); }))
							]) : null,
							renderItemsTable(prov.items),
							E('div', { class: 'ft-actions-row' }, [
								E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-apply ft-btn-sm',
									disabled: !canWrite,
									click: function() { runSync('apply', dev.device, false, _('Applying to %s').format(dev.name || dev.device)); }
								}, [_('Apply Device')]),
								E('button', {
									type: 'button',
									class: 'btn cbi-button ft-btn-sm',
									disabled: !canWrite,
									click: function() { runSync('reset', dev.device, false, _('Resetting %s').format(dev.name || dev.device)); }
								}, [_('Reset State')]),
								liveOnu ? E('button', {
									type: 'button',
									class: 'btn cbi-button cbi-button-action ft-btn-sm',
									click: function() { mib.showOnuDetails(liveOnu, 'basic'); }
								}, [_('Inspect ONU / MIB')]) : null
							])
						]
					);
				}));
			}

			bridgesMount.replaceChildren(
				renderBridgeRulesCard(_('Arbitrary-IP ACS Redirect Bridge'), syncData.acs_bridge, 'acs'),
				renderBridgeRulesCard(_('Bridge-Mode MQTT Redirect'), syncData.mqtt_bridge, 'mqtt')
			);
		}

		var liveMount = E('div', {}, [kpiMount, actionsMount, mgmtMount, devicesMount, bridgesMount]);

		return fttr.setupLivePage(
			_('FTTR Configuration Synchronization'),
			_('Live CWMP TR-069 bootstrap, isolated br-tr069 management bridge state, and per-device OMCI/Wi-Fi provisioning status.'),
			liveMount,
			renderAll,
			null,
			{
				eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Synchronization') : _('FTTR · Synchronization'),
				interval: 4,
				initialData: { sync: initial[1], status: initial[2], check: initial[3] },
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
