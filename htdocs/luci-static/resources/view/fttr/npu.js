'use strict';
'require view';
'require fttr.common as fttr';

return view.extend({
	load: function() {
		return fttr.api.getPlatformInfo().catch(function() { return null; }).then(function(platform) {
			var supported = Boolean(platform && platform.operations && platform.operations.npu_offload);
			if (!supported)
				return { platform: platform, supported: false, npu: null };
			return fttr.api.npuStatus().catch(function() { return null; }).then(function(npu) {
				return { platform: platform, supported: true, npu: npu };
			});
		});
	},

	render: function(ctx) {
		fttr.ensureCss();
		var platform = ctx.platform;
		var isTyfza1 = platform && platform.platform_id === 'tianyi-tyfza1';

		if (!ctx.supported) {
			var infoCard = fttr.card(
				isTyfza1 ? _('RTL9617C Hardware Offload Architecture') : _('NPU Hardware Offload'),
				fttr.badge(isTyfza1 ? _('RTL9617C L3FE + PE') : _('Not Applicable'), 'info'),
				[
					E('p', { class: 'ft-note', style: 'font-size:13px' }, [
						isTyfza1
							? _('Airoha NPU acceleration does not apply to Realtek RTL9617C (Tianyi TYFZA1). Hardware forwarding on this SoC is provided by the RTL9617C L3FE/L2FE ASIC flow engine and Taroko PE0/PE1 coprocessors.')
							: _('NPU hardware acceleration is not compiled or unsupported on this target.')
					]),
					isTyfza1 ? E('div', { class: 'ft-actions-row' }, [
						E('a', { class: 'btn cbi-button cbi-button-action', href: L.url('admin', 'network', 'fttr', 'hardware') }, [_('Open FTTR Hardware & Offload Studio') + ' →']),
						E('a', { class: 'btn cbi-button', href: L.url('admin', 'network', 'rtl9617c_pe') }, [_('Open PE Coprocessor Dashboard') + ' →']),
						E('a', { class: 'btn cbi-button', href: L.url('admin', 'network', 'rtl9617c_offload') }, [_('Open Hardware Offload') + ' →'])
					]) : null
				]
			);
			return fttr.setupLivePage(
				_('NPU Offload'),
				_('Platform-aware hardware acceleration overview.'),
				infoCard,
				null,
				null,
				{ eyebrow: isTyfza1 ? _('RTL9617C / Tianyi TYFZA1 · Offload') : _('FTTR · NPU') }
			);
		}

		/* NPU-capable target (e.g. Airoha AN7581) live status & toggles */
		var mount = E('div', {});
		function renderNpu(npu) {
			if (!npu || !npu.supported) {
				mount.replaceChildren(fttr.card(_('NPU Status'), fttr.badge(_('Unavailable'), 'warn'), [
					E('p', { class: 'ft-note' }, [_('Live NPU telemetry is currently unavailable.')])
				]));
				return;
			}
			var flows = npu.bound_flows || [];
			mount.replaceChildren(
				E('div', { class: 'ft-grid' }, [
					fttr.card(_('NPU Engine'), fttr.badge(npu.engine_attached ? _('Attached') : _('Detached'), npu.engine_attached ? 'good' : 'warn'), [
						E('div', { class: 'ft-kpi' }, [npu.bridge_offload_enabled ? _('Enabled') : _('Disabled')]),
						E('p', { class: 'ft-note' }, [_('Bridge: %s').format(fttr.text(npu.bridge))])
					]),
					fttr.card(_('Bound PPE Flows'), fttr.badge(_('%d total FOE').format(npu.total_entries || 0), 'info'), [
						E('div', { class: 'ft-kpi' }, [String(npu.bound_entries || 0)]),
						E('p', { class: 'ft-note' }, [_('Active ports: %s').format((npu.active_ports || []).join(', ') || _('None'))])
					])
				]),
				fttr.card(_('Active Bound Hardware Flows'), fttr.badge(_('%d entries').format(flows.length), 'info'), [
					flows.length ? E('div', { class: 'ft-table-wrap' }, [
						E('table', { class: 'ft-table' }, [
							E('thead', {}, [E('tr', {}, [
								E('th', {}, [_('Index')]),
								E('th', {}, [_('Type')]),
								E('th', {}, [_('Original')]),
								E('th', {}, [_('Translated')]),
								E('th', {}, [_('VLAN')])
							])]),
							E('tbody', {}, flows.slice(0, 100).map(function(f) {
								return E('tr', {}, [
									E('td', { class: 'ft-mono' }, [String(f.index)]),
									E('td', {}, [fttr.text(f.pkt_type)]),
									E('td', { class: 'ft-mono' }, [fttr.text(f.orig_tuple)]),
									E('td', { class: 'ft-mono' }, [fttr.text(f.new_tuple)]),
									E('td', { class: 'ft-mono' }, [fttr.text(f.vlan)])
								]);
							}))
						])
					]) : E('p', { class: 'ft-note' }, [_('No bound hardware flows in this snapshot.')])
				])
			);
		}

		return fttr.setupLivePage(
			_('NPU Hardware Acceleration'),
			_('Airoha PPE/NPU offload admission and bound hardware flow telemetry.'),
			mount,
			renderNpu,
			null,
			{
				eyebrow: _('FTTR · NPU Acceleration'),
				interval: 3,
				initialData: ctx.npu,
				fetcher: fttr.api.npuStatus
			}
		);
	},

	handleSave: null,
	handleSaveApply: null,
	handleReset: null
});
