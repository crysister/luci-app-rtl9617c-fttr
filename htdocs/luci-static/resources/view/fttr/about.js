'use strict';
'require view';
'require fttr.common as fttr';

function reposFor(isTyfza1) {
	if (isTyfza1) {
		return [
			{
				category: _('Firmware'),
				tone: 'warn',
				title: _('RTL9617C ImmortalWrt'),
				repo: 'crysister/rtl9617c-immortalwrt',
				url: 'https://github.com/crysister/rtl9617c-immortalwrt',
				desc: _('ImmortalWrt firmware repository for Realtek RTL9617C (Taurus) platforms including Tianyi TYFZA1.')
			},
			{
				category: _('Upstream SoC'),
				tone: '',
				title: _('RTL9617C OpenWrt'),
				repo: 'lyq1996/rtl9617c-openwrt',
				url: 'https://github.com/lyq1996/rtl9617c-openwrt',
				desc: _('Upstream Realtek RTL9617C OpenWrt target, kernel drivers, L3FE/PE hardware acceleration, and board support.')
			},
			{
				category: _('Packages'),
				tone: 'info',
				title: _('RTL9617C Packages Feed'),
				repo: 'crysister/rtl9617c-packages',
				url: 'https://github.com/crysister/rtl9617c-packages',
				desc: _('OpenWrt package feed bundling FTTR, PON, PE coprocessor, Smart QoS v2, and system management packages.')
			},
			{
				category: _('Backend'),
				tone: 'info',
				title: _('OpenWrt FTTR Daemon'),
				repo: 'LazuliKao/openwrt-fttr',
				url: 'https://github.com/LazuliKao/openwrt-fttr',
				desc: _('FTTR controller daemon, Pango FPGA OLT driver, OMCI & CWMP TR-069 provisioning backend, and fttrctl CLI utility.')
			},
			{
				category: _('Frontend'),
				tone: 'good',
				title: _('LuCI FTTR Visual Cockpit (RTL9617C)'),
				repo: 'crysister/luci-app-rtl9617c-fttr',
				url: 'https://github.com/crysister/luci-app-rtl9617c-fttr',
				desc: _('Zero-build native LuCI data-visualization interface adapted for RTL9617C / TYFZA1, based on upstream LazuliKao/luci-app-fttr.')
			}
		];
	}
	return [
		{
			category: _('Firmware'),
			tone: 'warn',
			title: _('PONWrt Firmware'),
			repo: 'pbs05/ponwrt',
			url: 'https://github.com/pbs05/ponwrt',
			desc: _('OpenWrt firmware distribution tailored for PON / FTTR gateway devices.')
		},
		{
			category: _('Backend'),
			tone: 'info',
			title: _('OpenWrt FTTR Daemon'),
			repo: 'LazuliKao/openwrt-fttr',
			url: 'https://github.com/LazuliKao/openwrt-fttr',
			desc: _('FTTR controller daemon, OMCI & CWMP TR-069 provisioning backend service, and fttrctl CLI utility.')
		},
		{
			category: _('Frontend'),
			tone: 'good',
			title: _('LuCI FTTR App'),
			repo: 'LazuliKao/luci-app-fttr',
			url: 'https://github.com/LazuliKao/luci-app-fttr',
			desc: _('LuCI web management application for FTTR network monitoring, device configuration, and optical calibration.')
		}
	];
}

return view.extend({
	load: function() {
		return fttr.api.getPlatformInfo().catch(function() { return null; });
	},

	render: function(platform) {
		fttr.ensureCss();
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';
		var repos = reposFor(isTyfza1);
		var steps = [
			[
				_('Enable optical transmission'),
				_('On the FTTR Visual Cockpit (Status) page, confirm the optical controller master switch and 1490 nm GPON downstream emission are enabled and BOSA DDMI readings are normal.')
			],
			[
				_('Connect the optical sub-gateway'),
				_('Connect the sub-gateway to the downstream optical splitter and wait for O5 operational status. Keep sub-gateway RX optical power within -8 dBm to -25 dBm (avoid exceeding -3 dBm).')
			],
			[
				_('Enroll device and select adapters'),
				_('Open Configuration → Devices & Groups, add the registered ONU by optical serial number, and pick its OMCI, ACS bootstrap, and provisioning adapters (or keep Allow unsupported ONUs as bridge enabled for G.988 L2 bridging).')
			],
			[
				_('Synchronize and verify'),
				_('Apply the br-tr069 management network and synchronization plan on the Synchronization page, then monitor live throughput, optical budget, and clients in Visual Cockpit or Interactive Topology.')
			]
		];

		var platformStrip = (platform && platform.selection === 'selected') ? E('div', { class: 'ft-grid' }, [
			fttr.card(_('Active Board'), fttr.badge(platform.vendor || 'FTTR', 'info'), [
				E('div', { class: 'ft-kpi' }, [(platform.vendor || '') + ' ' + (platform.model || '')]),
				E('p', { class: 'ft-note ft-mono' }, [fttr.text(platform.platform_id)])
			]),
			fttr.card(_('Logical ONU Capacity'), fttr.badge('GPON OLT', 'good'), [
				E('div', { class: 'ft-kpi' }, [_('%d slots').format((platform.onus || []).length)]),
				E('p', { class: 'ft-note' }, [isTyfza1 ? _('Pango P2GL 2.5G FPGA OLT (fttr1–fttr16)') : _('Logical FTTR ONU ports')])
			]),
			fttr.card(_('SoC Acceleration'), fttr.badge(isTyfza1 ? 'RTL9617C' : _('Platform'), 'accent'), [
				E('div', { class: 'ft-kpi' }, [isTyfza1 ? _('L3FE + Taroko PE') : (platform.operations && platform.operations.npu_offload ? _('NPU Offload') : _('Standard'))]),
				E('p', { class: 'ft-note' }, [isTyfza1 ? _('Realtek RTL9617C (Taurus) · Quad-core Cortex-A55') : _('Platform data path')])
			])
		]) : null;

		var repoCard = fttr.card(
			_('Open-Source Repositories'),
			fttr.badge(_('%d projects').format(repos.length), 'info'),
			[
				E('p', { class: 'ft-note' }, [
					isTyfza1
						? _('Core repositories powering RTL9617C / Tianyi TYFZA1 ImmortalWrt firmware and the Visual FTTR Cockpit.')
						: _('Core open-source repositories powering the FTTR system.')
				]),
				E('div', { class: 'ft-repo-grid' }, repos.map(function(r) {
					return E('div', { class: 'ft-repo-card' }, [
						E('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:8px' }, [
							E('strong', { style: 'font-size:14px' }, [r.title]),
							fttr.badge(r.category, r.tone)
						]),
						E('p', { class: 'ft-note', style: 'margin:0' }, [r.desc]),
						E('div', { class: 'ft-repo-foot' }, [
							E('code', { class: 'ft-mono', style: 'color:var(--ft-muted)' }, [r.repo]),
							E('a', {
								href: r.url,
								target: '_blank',
								rel: 'noopener noreferrer',
								class: 'btn cbi-button cbi-button-action ft-btn-sm'
							}, ['GitHub ↗'])
						])
					]);
				}))
			]
		);

		var guideCard = fttr.card(_('Quick Onboarding Guide'), fttr.badge(_('4 steps'), 'good'), [
			E('ul', { class: 'ft-steps' }, steps.map(function(st, i) {
				return E('li', { class: 'ft-step' }, [
					E('span', { class: 'ft-step-num' }, [String(i + 1)]),
					E('div', {}, [
						E('strong', { style: 'display:block;margin-bottom:3px' }, [st[0]]),
						E('p', { class: 'ft-note', style: 'margin:0' }, [st[1]])
					])
				]);
			}))
		]);

		return fttr.setupLivePage(
			_('About FTTR'),
			isTyfza1
				? _('Open-source Fiber-To-The-Room (FTTR) visual management stack for ImmortalWrt on Realtek RTL9617C (Tianyi TYFZA1).')
				: _('Open-source Fiber-To-The-Room (FTTR) visual management stack for OpenWrt.'),
			E('div', {}, [platformStrip, repoCard, guideCard]),
			null,
			null,
			{ eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · About') : _('FTTR · About') }
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
