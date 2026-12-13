'use strict';
'require baseclass';
'require ui';
'require fttr.common as fttr';

function jsonStr(v) {
	return JSON.stringify(v, null, 2);
}

function valueText(v) {
	if (v === null || v === undefined)
		return _('Conflicting values; inspect observations');
	switch (v.type) {
		case 'unsigned':
		case 'signed':
		case 'decimal':
		case 'text':
			return fttr.text(v.value);
		case 'octets':
			return fttr.text(v.hex);
		case 'table_length':
			return fttr.text(v.bytes);
		default:
			return fttr.text(v.value != null ? v.value : JSON.stringify(v));
	}
}

function refNode(def) {
	var ref = def && def.reference;
	if (ref && ref.url && String(ref.url).indexOf('https://github.com/opencord/omci-lib-go/') === 0) {
		return E('a', { href: ref.url, target: '_blank', rel: 'noopener noreferrer' }, [ref.id]);
	}
	return E('span', { class: 'ft-note' }, ['—']);
}

function jsonPreview(report) {
	return jsonStr({
		schema_version: report.schema_version,
		reference_version: report.reference_version,
		onu_id: report.onu_id,
		uploaded_complete: report.uploaded_complete,
		expected_records: report.expected_records,
		received_records: report.received_records,
		decoded_records: report.decoded_records,
		partial_records: report.partial_records,
		basic_records: report.basic_records,
		tables_requested: report.tables_requested,
		tables_collected: report.tables_collected,
		class_count: (report.classes || []).length,
		classes: (report.classes || []).slice(0, 25),
		record_count: (report.records || []).length,
		table_count: (report.tables || []).length,
		diagnostics_count: (report.diagnostics || []).length
	});
}

function buildMibBrowser(report) {
	var recordsByEntity = {};
	(report.records || []).forEach(function(rec) {
		var key = rec.class_id + ':' + rec.entity_id;
		if (!recordsByEntity[key]) recordsByEntity[key] = [];
		recordsByEntity[key].push(rec);
	});
	var classes = report.classes || [];
	var selectedId = classes.length ? classes[0].class_id : null;
	var contentEl = E('div', { class: 'ft-mib-content' });
	var listEl = E('div', { class: 'ft-mib-list' });
	var searchInput = E('input', {
		type: 'search',
		class: 'cbi-input-text',
		style: 'width:100%',
		placeholder: _('Search ME name or Class ID…')
	});
	var buttons = {};

	function selectClass(classId) {
		selectedId = classId;
		Object.keys(buttons).forEach(function(id) {
			buttons[id].classList.toggle('is-active', Number(id) === classId);
		});
		var entities = (report.entities || []).filter(function(ent) { return ent.class_id === classId; });
		if (!entities.length) {
			contentEl.replaceChildren(E('p', { class: 'ft-note' }, [_('No entities recorded for this ME class.')]));
			return;
		}
		var nodes = entities.map(function(ent, idx) {
			var attrs = ent.attributes || [];
			var tables = (report.tables || []).filter(function(t) {
				return t.class_id === classId && t.entity_id === ent.entity_id;
			});
			var bodyChildren = [];
			if (attrs.length) {
				bodyChildren.push(E('div', { class: 'ft-table-wrap', style: 'margin-top:8px' }, [
					E('table', { class: 'ft-table' }, [
						E('thead', {}, [E('tr', {}, [
							E('th', {}, [_('Attribute')]),
							E('th', {}, [_('Type')]),
							E('th', {}, [_('Value')]),
							E('th', {}, [_('Definition')])
						])]),
						E('tbody', {}, attrs.map(function(a) {
							return E('tr', {}, [
								E('td', { class: 'ft-wrap' }, [a.definition ? a.definition.name : '—']),
								E('td', {}, [E('code', { class: 'ft-mono' }, [a.definition ? a.definition.kind : '—'])]),
								E('td', { class: 'ft-wrap' }, [
									E('span', { class: 'ft-mono' }, [valueText(a.value)]),
									(a.observations && a.observations.length) ? E('details', { style: 'margin-top:4px' }, [
										E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('Raw observations')]),
										E('pre', { class: 'ft-pre' }, [jsonStr(a.observations)])
									]) : null
								]),
								E('td', {}, [refNode(a.definition)])
							]);
						}))
					])
				]));
			} else {
				bodyChildren.push(E('p', { class: 'ft-note', style: 'margin-top:6px' }, [_('Basic display only; raw records are preserved.')]));
			}
			tables.forEach(function(tbl) {
				var rules = tbl.vlan_rules || [];
				var tBody = [];
				if (rules.length) {
					tBody.push(E('div', { class: 'ft-table-wrap', style: 'margin-top:6px' }, [
						E('table', { class: 'ft-table' }, [
							E('thead', {}, [E('tr', {}, [
								E('th', {}, [_('Outer filter (P/VID/TPID)')]),
								E('th', {}, [_('Inner filter (P/VID/TPID)')]),
								E('th', {}, [_('EtherType')]),
								E('th', {}, [_('Remove tags')]),
								E('th', {}, [_('Outer treatment')]),
								E('th', {}, [_('Inner treatment')])
							])]),
							E('tbody', {}, rules.map(function(r) {
								return E('tr', {}, [
									E('td', { class: 'ft-mono' }, [r.filter_outer_priority + ' / ' + r.filter_outer_vid + ' / ' + r.filter_outer_tpid_dei]),
									E('td', { class: 'ft-mono' }, [r.filter_inner_priority + ' / ' + r.filter_inner_vid + ' / ' + r.filter_inner_tpid_dei]),
									E('td', { class: 'ft-mono' }, [fttr.text(r.filter_ethertype)]),
									E('td', { class: 'ft-mono' }, [fttr.text(r.tags_to_remove)]),
									E('td', { class: 'ft-mono' }, [r.treatment_outer_priority + ' / ' + r.treatment_outer_vid + ' / ' + r.treatment_outer_tpid_dei]),
									E('td', { class: 'ft-mono' }, [r.treatment_inner_priority + ' / ' + r.treatment_inner_vid + ' / ' + r.treatment_inner_tpid_dei])
								]);
							}))
						])
					]));
				}
				tBody.push(E('pre', { class: 'ft-pre' }, [jsonStr(rules.length ? rules : tbl.rows)]));
				bodyChildren.push(E('details', { style: 'margin-top:8px' }, [
					E('summary', { class: 'ft-note', style: 'cursor:pointer;font-weight:600' }, [
						(tbl.attribute ? tbl.attribute.name : _('Table')) + ' · ' +
						(tbl.collected ? (_('%d rows').format((tbl.rows || []).length)) : fttr.text(tbl.error))
					])
				].concat(tBody)));
			});
			bodyChildren.push(E('details', { style: 'margin-top:8px' }, [
				E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('Records / diagnostics')]),
				E('pre', { class: 'ft-pre' }, [jsonStr({
					diagnostics: ent.diagnostics || [],
					records: recordsByEntity[classId + ':' + ent.entity_id] || []
				})])
			]));
			var det = E('details', { class: 'ft-mib-ent' }, [
				E('summary', {}, [
					E('span', {}, [
						E('strong', {}, [fttr.text(ent.name)]),
						' ',
						E('span', { class: 'ft-note ft-mono' }, [_('Entity %d (0x%s)').format(ent.entity_id, ent.entity_id.toString(16))])
					]),
					fttr.badge(fttr.text(ent.support), ent.support === 'decoded' ? 'good' : 'info')
				]),
				E('div', {}, bodyChildren)
			]);
			if (idx === 0) det.open = true;
			return det;
		});
		contentEl.replaceChildren.apply(contentEl, nodes);
	}

	function renderList() {
		var q = (searchInput.value || '').trim().toLowerCase();
		buttons = {};
		var filtered = classes.filter(function(c) {
			return (String(c.class_id) + ' ' + (c.name || '')).toLowerCase().indexOf(q) >= 0;
		});
		if (!filtered.length) {
			listEl.replaceChildren(E('p', { class: 'ft-note', style: 'padding:8px' }, [_('No matching ME classes')]));
			return;
		}
		listEl.replaceChildren.apply(listEl, filtered.map(function(c) {
			var btn = E('button', {
				type: 'button',
				class: 'ft-mib-cls' + (c.class_id === selectedId ? ' is-active' : ''),
				click: function() { selectClass(c.class_id); }
			}, [
				E('span', { class: 'ft-mono' }, [String(c.class_id)]),
				E('span', { class: 'ft-mib-cls-name', title: c.name || _('Unknown class') }, [c.name || _('Unknown class')]),
				E('span', { class: 'ft-note ft-mono' }, [String(c.entities)])
			]);
			buttons[c.class_id] = btn;
			return btn;
		}));
	}

	searchInput.addEventListener('input', renderList);
	renderList();
	if (selectedId != null) selectClass(selectedId);

	return E('div', { class: 'ft-mib-browser' }, [
		E('div', { class: 'ft-mib-sidebar' }, [searchInput, listEl]),
		contentEl
	]);
}

function isOnuRebootEligible(onu, platform) {
	if (!platform || String(platform.vendor || '').toLowerCase() !== 'fiberhome')
		return false;
	if (!onu || !onu.identity_current || onu.identity == null)
		return false;
	if (!onu.serial_number || !String(onu.serial_number).trim().length)
		return false;
	var gen = onu.business_status && onu.business_status.generation;
	return typeof gen === 'number' && isFinite(gen) && Math.floor(gen) === gen && gen > 0;
}

function parseRebootReply(value) {
	if (value && typeof value === 'object' && 'status' in value) {
		var st = String(value.status);
		if (['success', 'not_sent', 'rejected', 'unknown'].indexOf(st) >= 0) {
			var res = { status: st };
			if (typeof value.error === 'string' && value.error)
				res.error = value.error;
			return res;
		}
	}
	return { status: 'unknown' };
}

function rebootResultText(reply) {
	var detail = reply && reply.error ? (' ' + reply.error) : '';
	switch (reply && reply.status) {
		case 'success':
			return _('The reboot request was accepted.') + detail;
		case 'not_sent':
			return _('The reboot request was not sent.') + detail;
		case 'rejected':
			return _('The reboot request was rejected.') + detail;
		default:
			return _('The reboot result is unknown. Do not retry blindly; check the ONU status first.') + detail;
	}
}

function openOnuRebootModal(onu, platform) {
	if (!isOnuRebootEligible(onu, platform))
		return;
	var target = {
		onu_id: onu.onu_id,
		serial: onu.serial_number,
		generation: onu.business_status.generation
	};
	var busy = false;
	var resultEl = E('div', { role: 'status', style: 'display:none;margin-top:8px' });
	var confirmBtn = E('button', {
		type: 'button',
		class: 'btn cbi-button cbi-button-negative',
		click: function() {
			if (busy) return;
			busy = true;
			confirmBtn.disabled = true;
			resultEl.style.display = '';
			resultEl.className = 'ft-alert is-info';
			resultEl.textContent = _('Sending ONU reboot request…');
			fttr.api.onuReboot(target.onu_id, target.serial, target.generation).then(function(started) {
				return fttr.waitForJob(started, { timeoutMs: 60000 });
			}).then(function(raw) {
				var reply = parseRebootReply(raw);
				resultEl.textContent = rebootResultText(reply);
				resultEl.className = 'ft-alert ' + (reply.status === 'success' ? 'is-good' : 'is-warn');
			}).catch(function(err) {
				resultEl.textContent = _('The reboot result is unknown. Do not retry blindly; check the ONU status first.') + ' ' + (err && err.message ? err.message : String(err));
				resultEl.className = 'ft-alert is-warn';
			}).finally(function() {
				busy = false;
				confirmBtn.disabled = true;
			});
		}
	}, [_('Reboot now')]);

	ui.showModal(_('Confirm ONU reboot'), [
		E('div', { class: 'ft-modal' }, [
			E('p', {}, [_('This will reboot the ONU and interrupt all services using it.')]),
			fttr.kvRows([
				[_('Target SN'), E('code', { class: 'ft-mono' }, [target.serial])],
				[_('ONU ID'), String(target.onu_id)],
				[_('Registration generation'), String(target.generation)]
			]),
			E('div', { class: 'ft-alert is-warn', style: 'margin-top:10px' }, [
				_('Business service will be interrupted during reboot. The request is sent once only; do not blindly retry if its result is unknown.')
			]),
			resultEl,
			E('div', { style: 'display:flex;justify-content:flex-end;gap:8px;margin-top:12px' }, [
				E('button', { type: 'button', class: 'btn cbi-button', click: ui.hideModal }, [_('Cancel')]),
				confirmBtn
			])
		])
	]);
}

function createOnuRebootButton(onu, platform, extraClass) {
	var eligible = isOnuRebootEligible(onu, platform);
	var permitted = false;
	var checking = true;
	var btn = E('button', {
		type: 'button',
		class: 'btn cbi-button ' + (extraClass || 'ft-btn-sm'),
		disabled: '',
		click: function(ev) {
			if (ev && ev.stopPropagation) ev.stopPropagation();
			if (checking || !permitted || !eligible) return;
			openOnuRebootModal(onu, platform);
		}
	}, [_('Reboot')]);

	function syncBtn() {
		btn.disabled = checking || !permitted || !eligible;
		btn.title = !eligible
			? _('Reboot is available only for FiberHome ONUs with a current identity and registration generation.')
			: (!permitted ? _('Write permission is required to reboot an ONU.') : '');
	}

	fttr.api.sessionAccess('ubus', 'fttr', 'onu_reboot').then(function(access) {
		permitted = access === true;
	}).catch(function() {
		permitted = false;
	}).finally(function() {
		checking = false;
		syncBtn();
	});

	syncBtn();
	return btn;
}

function reportedPasswordNode(value, missingLabel) {
	if (value == null)
		return missingLabel;
	return E('details', {}, [
		E('summary', { style: 'cursor:pointer' }, [_('Reveal password')]),
		E('code', { class: 'ft-mono', style: 'white-space:pre-wrap' }, [String(value)])
	]);
}

function showOnuDetails(onu, initialTab, platform) {
	fttr.ensureCss();
	var closed = false;
	var busy = false;
	var report = null;
	var downloadUrl = null;
	var activeTab = initialTab || 'basic';

	var model = (onu.identity && onu.identity.equipment_id) || onu.model || _('Sub-gateway');
	var dp = onu.data_path || {};
	var mgmt = onu.management || {};
	var auth = onu.omci_auth;
	var zone = fttr.opticalZone(onu.optical_rx_power_dbm);

	var basicPanel = E('div', { class: 'ft-grid-2' }, [
		fttr.card(_('Device Identification'), fttr.stateBadge(onu.state), [
			fttr.kvRows([
				[_('Vendor'), onu.vendor],
				[_('Model'), model],
				[_('Optical serial'), E('code', { class: 'ft-mono' }, [fttr.text(onu.serial_number)])],
				[_('ONU ID'), onu.onu_id],
				[_('Hardware version'), (onu.identity && onu.identity.hardware_version) || onu.hardware_version],
				[_('Firmware / Images'), (onu.identity && onu.identity.software_images && onu.identity.software_images.length) ? onu.identity.software_images.join(', ') : onu.firmware_version],
				[_('OMCC version'), onu.identity && onu.identity.omcc_version != null ? E('code', { class: 'ft-mono' }, ['0x' + onu.identity.omcc_version.toString(16)]) : '—'],
				[_('Uptime'), onu.uptime_seconds != null ? fttr.formatUptime(onu.uptime_seconds) : '—']
			])
		]),
		fttr.card(_('Optical & Data Path'), fttr.badge(zone.label, zone.tone), [
			fttr.kvRows([
				[_('Business phase'), onu.business_status ? fttr.stateBadge(onu.business_status.phase) : '—'],
				[_('PON mode'), onu.pon_mode ? E('code', { class: 'ft-mono' }, [onu.pon_mode]) : '—'],
				[_('Receive optical power'), fttr.formatPower(onu.optical_rx_power_dbm)],
				[_('Transmit optical power'), fttr.formatPower(onu.optical_tx_power_dbm)],
				[_('Equalization delay (EqD)'), onu.equalization_delay_bits != null ? E('code', { class: 'ft-mono' }, [onu.equalization_delay_bits + ' bits']) : '—'],
				[_('Data interface'), dp.interface ? E('code', { class: 'ft-mono' }, [dp.interface]) : '—'],
				[_('GEM ports'), (dp.gem_ports && dp.gem_ports.length) ? E('code', { class: 'ft-mono' }, [dp.gem_ports.map(function(g) { return '0x' + Number(g).toString(16).padStart(3, '0'); }).join(', ')]) : '—'],
				[_('Traffic (RX / TX)'), fttr.formatBytes(dp.rx_bytes) + ' / ' + fttr.formatBytes(dp.tx_bytes)],
				[_('Hardware offload'), fttr.hasOffloadData(dp.offload) ? fttr.formatOffload(dp.offload) : '—']
			])
		]),
		fttr.card(_('Management & Provisioning'), fttr.stateBadge(mgmt.state || 'disabled'), [
			fttr.kvRows([
				[_('CWMP ID'), mgmt.cwmp_id ? E('code', { class: 'ft-mono' }, [mgmt.cwmp_id]) : '—'],
				[_('Last Inform'), mgmt.last_inform ? (fttr.formatDate(mgmt.last_inform) + (mgmt.age_seconds != null ? ' (' + fttr.formatAge(mgmt.age_seconds) + ')' : '')) : '—'],
				[_('Provisioning'), onu.provisioning ? fttr.stateBadge(onu.provisioning.state) : '—'],
				[_('Wi-Fi sync'), fttr.stateBadge(onu.wifi_sync || 'disabled')],
				[_('Identity age'), onu.identity_age_seconds != null ? fttr.formatAge(onu.identity_age_seconds) : '—']
			])
		]),
		auth ? fttr.card(_('ONU Authentication'), fttr.stateBadge(auth.state), [
			fttr.kvRows([
				[_('Mode'), fttr.badge(fttr.omciAuthModeLabel(auth.mode), auth.mode === 'disabled' ? '' : 'info', auth.mode)],
				[_('Source'), auth.source],
				[_('Backend'), auth.backend ? E('code', { class: 'ft-mono' }, [auth.backend]) : '—'],
				[_('Reported LOID'), auth.reported_loid != null ? E('code', { class: 'ft-mono', style: 'white-space:pre-wrap' }, [auth.reported_loid]) : _('Not read')],
				[_('ONU-reported OMCI password'), reportedPasswordNode(auth.reported_password, _('Not read'))],
				(auth.mode === 'ploam_password' || auth.mode === 'sn_ploam_password' || auth.reported_ploam_password_hex != null)
					? [_('ONU-reported GPON PLOAM password (hex)'), reportedPasswordNode(auth.reported_ploam_password_hex, _('Not received'))]
					: null
			])
		]) : null
	]);

	var mibStatus = E('div', { class: 'ft-alert is-info' }, [_('Read MIB on demand. Results are a snapshot, not live polling.')]);
	var progressWrap = E('div', { style: 'display:none;margin-bottom:10px' });
	var mibResults = E('div', {});
	var rawPre = E('pre', { class: 'ft-pre', style: 'max-height:52vh' }, [_('Run an OMCI / MIB read first to inspect the JSON snapshot.')]);
	var downloadBtn = E('button', {
		type: 'button',
		class: 'btn cbi-button cbi-button-action',
		disabled: true,
		click: function() {
			if (!report) return;
			try {
				var blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
				if (downloadUrl) URL.revokeObjectURL(downloadUrl);
				downloadUrl = URL.createObjectURL(blob);
				var a = document.createElement('a');
				a.href = downloadUrl;
				a.download = 'mib-' + (onu.serial_number || ('onu' + onu.onu_id)) + '.json';
				a.click();
			} catch (err) {
				ui.addNotification(null, E('p', {}, [String(err)]), 'error');
			}
		}
	}, [_('Download full JSON')]);

	var readBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-apply', disabled: !L.hasViewPermission() ? '' : null, click: function() { runMib(false); } }, [_('Read MIB')]);
	var readTablesBtn = E('button', { type: 'button', class: 'btn cbi-button cbi-button-action', disabled: !L.hasViewPermission() ? '' : null, click: function() { runMib(true); } }, [_('Read MIB + VLAN tables')]);

	var mibPanel = E('div', {}, [
		E('div', { class: 'ft-toolbar' }, [
			readBtn,
			readTablesBtn,
			E('span', { class: 'ft-note' }, [_('Collecting VLAN tables queries extended filter tables and takes longer.')])
		]),
		mibStatus,
		progressWrap,
		mibResults
	]);

	var rawPanel = E('div', {}, [
		E('div', { class: 'ft-toolbar' }, [
			downloadBtn,
			E('span', { class: 'ft-note' }, [_('Lightweight summary preview; click Download to save the complete OMCI MIB snapshot.')])
		]),
		rawPre
	]);

	var panels = { basic: basicPanel, mib: mibPanel, raw: rawPanel };
	var tabBtns = {};

	function switchTab(id) {
		activeTab = id;
		Object.keys(panels).forEach(function(k) {
			panels[k].style.display = k === id ? '' : 'none';
			if (tabBtns[k]) tabBtns[k].classList.toggle('is-active', k === id);
		});
	}

	var tabBar = E('div', { class: 'ft-tabs' }, [
		['basic', _('Basic information')],
		['mib', 'OMCI / MIB'],
		['raw', _('Raw JSON')]
	].map(function(item) {
		var b = E('button', {
			type: 'button',
			class: 'ft-tab' + (item[0] === activeTab ? ' is-active' : ''),
			click: function() { switchTab(item[0]); }
		}, [item[1]]);
		tabBtns[item[0]] = b;
		return b;
	}));

	var showReboot = Boolean(platform && String(platform.vendor || '').toLowerCase() === 'fiberhome');
	var modalRoot = E('div', { class: 'ft-modal' }, [
		tabBar,
		basicPanel,
		mibPanel,
		rawPanel,
		E('div', { style: 'display:flex;justify-content:flex-end;gap:8px;padding-top:8px;border-top:1px solid var(--ft-border)' }, [
			showReboot ? createOnuRebootButton(onu, platform, 'cbi-button-negative') : null,
			E('button', {
				type: 'button',
				class: 'btn cbi-button',
				click: function() {
					closed = true;
					if (downloadUrl) URL.revokeObjectURL(downloadUrl);
					ui.hideModal();
				}
			}, [_('Close')])
		])
	]);

	function isActive() {
		return !closed && modalRoot.isConnected;
	}

	function runMib(withTables) {
		if (busy || !L.hasViewPermission()) return;
		busy = true;
		readBtn.disabled = true;
		readTablesBtn.disabled = true;
		progressWrap.style.display = '';
		progressWrap.replaceChildren(fttr.meterBar(5, 100, 'info'));
		mibStatus.className = 'ft-alert is-info';
		mibStatus.textContent = _('Starting OMCI MIB upload…');

		fttr.api.getStatus().then(function(st) {
			var cur = (st.sub_gateways || []).find(function(o) { return o.serial_number === onu.serial_number; });
			if (!cur || cur.state !== 'o5_operation')
				throw new Error(_('Device is offline; reopen details after O5 registration.'));
			return fttr.api.mibStart(cur.onu_id, cur.serial_number, Boolean(withTables)).then(function(started) {
				return fttr.waitForJob(started, {
					pollFn: fttr.api.mibResult,
					isActive: isActive,
					timeoutMs: 140000,
					onProgress: function(p) {
						var pct = p.expected ? Math.min(100, Math.round((p.received / Math.max(1, p.expected)) * 100)) : 20;
						progressWrap.replaceChildren(fttr.meterBar(pct, 100, 'info'));
						mibStatus.textContent = (p.phase === 'tables' ? _('Collecting VLAN tables') :
							p.phase === 'downloading' ? _('Downloading MIB snapshot') : _('Reading OMCI MIB')) +
							(p.expected ? (': ' + p.received + ' / ' + p.expected) : '…');
					}
				});
			});
		}).then(function(snap) {
			if (!snap || !isActive()) return;
			report = snap.report || snap;
			progressWrap.style.display = 'none';
			mibStatus.className = 'ft-alert ' + (report.uploaded_complete ? 'is-good' : 'is-warn');
			mibStatus.replaceChildren(
				fttr.badge('ONU ' + report.onu_id, 'accent'), ' ',
				fttr.badge(report.uploaded_complete ? _('Upload complete') : _('Upload incomplete'), report.uploaded_complete ? 'good' : 'warn'), ' ',
				fttr.badge(_('Records: %d').format(report.received_records || 0), 'info'), ' ',
				fttr.badge(_('Decoded: %d').format(report.decoded_records || 0), 'good'), ' ',
				fttr.badge(report.tables_collected ? _('VLAN tables collected') : _('VLAN tables skipped'), '')
			);
			mibResults.replaceChildren(
				buildMibBrowser(report),
				E('details', { style: 'margin-top:10px' }, [
					E('summary', { class: 'ft-note', style: 'cursor:pointer' }, [_('Upload diagnostics')]),
					E('pre', { class: 'ft-pre' }, [jsonStr(report.diagnostics || [])])
				])
			);
			rawPre.textContent = jsonPreview(report);
			downloadBtn.disabled = false;
		}).catch(function(err) {
			if (!isActive()) return;
			progressWrap.style.display = 'none';
			mibStatus.className = 'ft-alert is-danger';
			mibStatus.textContent = err && err.message ? err.message : String(err);
		}).finally(function() {
			busy = false;
			readBtn.disabled = !L.hasViewPermission();
			readTablesBtn.disabled = !L.hasViewPermission();
		});
	}

	switchTab(activeTab);
	ui.showModal(model + ' · ' + fttr.text(onu.serial_number), [modalRoot]);
}

return baseclass.extend({
	showOnuDetails: showOnuDetails,
	isOnuRebootEligible: isOnuRebootEligible,
	createOnuRebootButton: createOnuRebootButton
});
