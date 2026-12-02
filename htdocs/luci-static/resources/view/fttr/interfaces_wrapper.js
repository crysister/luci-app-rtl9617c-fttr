'use strict';
'require baseclass';
'require network';
'require ui';

var FTTR_PORT_RE = /^fttr\d+$/;
var mutating = false;

function extractFttrPortName(container) {
	if (!container || container.classList.contains('fttr-port-group'))
		return null;
	var rows = container.querySelectorAll('.cbi-tooltip .nowrap');
	for (var i = 0; i < rows.length; i++) {
		var last = rows[i].lastChild;
		if (last && last.nodeType === 3) {
			var txt = last.nodeValue.trim();
			if (FTTR_PORT_RE.test(txt))
				return txt;
		}
	}
	return null;
}

function buildFttrGroupBadge(items) {
	var sorted = items.slice().sort(function(a, b) {
		var na = parseInt(a.name.replace(/\D+/g, ''), 10) || 0;
		var nb = parseInt(b.name.replace(/\D+/g, ''), 10) || 0;
		return na - nb;
	});

	var upNames = [];
	var rxBytes = 0, rxPkts = 0, txBytes = 0, txPkts = 0;

	for (var i = 0; i < sorted.length; i++) {
		var name = sorted[i].name;
		var dev = null;
		try {
			dev = network.instantiateDevice(name);
		} catch (e) {}

		var img = sorted[i].el.querySelector('img');
		var iconUp = Boolean(img && img.getAttribute('src') && img.getAttribute('src').indexOf('_disabled.svg') < 0);
		var isUp = dev ? Boolean(dev.isUp() && dev.getCarrier()) : iconUp;

		if (isUp)
			upNames.push(name);

		if (dev) {
			rxBytes += Number(dev.getRXBytes() || 0);
			rxPkts  += Number(dev.getRXPackets() || 0);
			txBytes += Number(dev.getTXBytes() || 0);
			txPkts  += Number(dev.getTXPackets() || 0);
		}
	}

	var anyUp = upNames.length > 0;
	var firstName = sorted[0].name;
	var lastName = sorted[sorted.length - 1].name;
	var rangeLabel = firstName === lastName ? firstName : ('%s–%s'.format(firstName, lastName));
	var activeLabel = upNames.length
		? (upNames.length <= 6
			? upNames.join(', ')
			: '%s +%d'.format(upNames.slice(0, 6).join(', '), upNames.length - 6))
		: _('none');
	var iconSrc = L.resource('icons/vlan%s.svg').format(anyUp ? '' : '_disabled');

	return E('span', { 'class': 'cbi-tooltip-container fttr-port-group' }, [
		E('span', {
			'style': 'display:inline-flex;align-items:center;gap:4px;vertical-align:middle;margin:0 4px 0 1px;padding:0 5px 0 2px;border-radius:4px;border:1px solid rgba(128,128,128,.35);background:rgba(128,128,128,.12)'
		}, [
			E('img', { 'class': 'middle', 'src': iconSrc }),
			E('small', { 'style': 'font-weight:600;line-height:1.2;white-space:nowrap' }, [
				'FTTR %d/%d'.format(upNames.length, sorted.length)
			])
		]),
		E('span', { 'class': 'cbi-tooltip ifacebadge large' }, [
			E('img', { 'src': iconSrc }),
			ui.itemlist(E('span', { 'class': 'left' }), [
				_('Type'),      _('FTTR Sub-Gateways (%d ports)').format(sorted.length),
				_('Device'),    rangeLabel,
				_('Connected'), '%d / %d (%s)'.format(upNames.length, sorted.length, activeLabel),
				_('RX'),        '%.2mB (%d %s)'.format(rxBytes, rxPkts, _('Pkts.')),
				_('TX'),        '%.2mB (%d %s)'.format(txBytes, txPkts, _('Pkts.'))
			])
		])
	]);
}

function collapseFttrPorts(root) {
	if (!root || mutating)
		return;

	var bodies = root.querySelectorAll('.ifacebox-body > span');
	if (!bodies.length)
		return;

	mutating = true;
	try {
		for (var i = 0; i < bodies.length; i++) {
			var span = bodies[i];
			var children = span.children;
			var fttrItems = [];

			for (var j = 0; j < children.length; j++) {
				var ch = children[j];
				if (!ch.classList || !ch.classList.contains('cbi-tooltip-container'))
					continue;
				var portName = extractFttrPortName(ch);
				if (portName)
					fttrItems.push({ name: portName, el: ch });
			}

			if (fttrItems.length < 2)
				continue;

			var groupBadge = buildFttrGroupBadge(fttrItems);
			span.insertBefore(groupBadge, fttrItems[0].el);
			for (var k = 0; k < fttrItems.length; k++) {
				if (fttrItems[k].el.parentNode === span)
					span.removeChild(fttrItems[k].el);
			}
		}
	} finally {
		mutating = false;
	}
}

function attachObserver() {
	var vp = document.getElementById('view');
	if (!vp || vp.__fttrPortsObserved)
		return;
	vp.__fttrPortsObserved = true;

	collapseFttrPorts(vp);

	if (typeof MutationObserver === 'function') {
		var observer = new MutationObserver(function() {
			collapseFttrPorts(vp);
		});
		observer.observe(vp, { childList: true, subtree: true });
	}
}

return baseclass.extend({
	__init__: function() {
		attachObserver();
		/* Invoke via window.L (not LuCI.prototype.require from 'require' header)
		 * so L.itemlist / L.showModal / L.showTooltip bound on window.L remain intact. */
		(window.L || L).require('view.network.interfaces').catch(function(err) {
			L.error(err);
		});
	},
	render: function() {}
});
