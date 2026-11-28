'use strict';
'require view';
'require rpc';
'require poll';

var callGetStatus = rpc.declare({
	object: 'luci.wrtbox',
	method: 'get_status'
});

var callServiceAction = rpc.declare({
	object: 'luci.wrtbox',
	method: 'service_action',
	params: ['action']
});

function formatBytesKB(kb) {
	if (kb == null || isNaN(kb)) return '-';
	if (kb >= 1024 * 1024) return (kb / (1024 * 1024)).toFixed(2) + ' GB';
	if (kb >= 1024) return (kb / 1024).toFixed(1) + ' MB';
	return kb + ' KB';
}

function buildPanelUrl(st) {
	if (!st || !st.running || !st.active_summary || !st.active_summary.clash_port) {
		return null;
	}
	var rawHost = (st.active_summary.clash_host || '').trim();
	var host = (!rawHost || rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '[::]' || rawHost === '127.0.0.1')
		? window.location.hostname
		: rawHost.replace(/^\[|\]$/g, '');
	var port = st.active_summary.clash_port;
	var secret = st.active_summary.clash_secret || '';
	var hasLocalUi = !!(st.active_summary.clash_ui && st.active_summary.clash_ui.trim());

	if (hasLocalUi) {
		var localUrl = 'http://' + host + ':' + port + '/ui/';
		if (secret) {
			localUrl += '?hostname=' + encodeURIComponent(host)
				+ '&port=' + encodeURIComponent(String(port))
				+ '&secret=' + encodeURIComponent(secret);
		}
		return localUrl;
	}

	var officialUrl = 'http://yacd.metacubex.one/?hostname=' + encodeURIComponent(host)
		+ '&port=' + encodeURIComponent(String(port));
	if (secret) {
		officialUrl += '&secret=' + encodeURIComponent(secret);
	}
	return officialUrl;
}

return view.extend({
	statusTableEl: null,
	panelBtnEl: null,
	actionMsgEl: null,
	panelDisabled: true,

	load: function() {
		return callGetStatus();
	},

	setActionMsg: function(text, isError) {
		if (!this.actionMsgEl) return;
		if (!text) {
			this.actionMsgEl.style.display = 'none';
			this.actionMsgEl.textContent = '';
			return;
		}
		this.actionMsgEl.style.display = 'block';
		this.actionMsgEl.style.color = isError ? '#c0392b' : '#27ae60';
		this.actionMsgEl.textContent = text;
	},

	handleServiceAction: function(action) {
		var self = this;
		this.setActionMsg('');
		return callServiceAction(action).then(function(res) {
			if (!res || !res.ok) {
				self.setActionMsg(_('Action "%s" failed: %s').format(action, (res && res.error) || 'unknown'), true);
			}
			return self.refreshStatus();
		}).catch(function(err) {
			self.setActionMsg(_('RPC error: %s').format(err.message || err), true);
		});
	},

	updatePanelButton: function(st) {
		if (!this.panelBtnEl) return;
		var url = buildPanelUrl(st);
		if (url) {
			this.panelDisabled = false;
			this.panelBtnEl.href = url;
			this.panelBtnEl.removeAttribute('aria-disabled');
			this.panelBtnEl.style.opacity = '';
			this.panelBtnEl.style.cursor = 'pointer';
			var rawHost = (st.active_summary.clash_host || '').trim();
			if (rawHost === '127.0.0.1') {
				this.panelBtnEl.title = _('Note: external_controller is 127.0.0.1; use 0.0.0.0 for LAN access');
			} else {
				this.panelBtnEl.title = url;
			}
		} else {
			this.panelDisabled = true;
			this.panelBtnEl.href = '#';
			this.panelBtnEl.setAttribute('aria-disabled', 'true');
			this.panelBtnEl.style.opacity = '0.45';
			this.panelBtnEl.style.cursor = 'not-allowed';
			this.panelBtnEl.title = st && st.running
				? _('clash_api is not configured in the active profile')
				: _('Service is not running');
		}
	},

	renderStatusNodes: function(st) {
		if (!this.statusTableEl) return;

		var statusBadge = st.running
			? E('span', { 'style': 'color:#27ae60;font-weight:bold;' }, _('Running (PID: %s, RAM: %s)').format(st.pid || '-', formatBytesKB(st.memory_kb)))
			: E('span', { 'style': 'color:#c0392b;font-weight:bold;' }, _('Stopped'));

		var coreBadge = st.core_exists
			? E('span', { 'style': 'color:#27ae60;font-weight:bold;' }, '%s (%s)'.format(st.core_version || st.core_tag || _('Installed'), st.core_channel === 'prerelease' ? _('Testing') : _('Stable')))
			: E('span', { 'style': 'color:#e67e22;font-weight:bold;' }, _('Not Installed'));

		var modesEl = E('span', {}, '-');
		if (st.active_summary && st.active_summary.modes && st.active_summary.modes.length > 0) {
			modesEl = E('span', {}, st.active_summary.modes.map(function(m) {
				return E('span', {
					'style': 'display:inline-block;background:#34495e;color:#fff;padding:2px 8px;border-radius:3px;font-size:12px;margin-right:6px;'
				}, m);
			}));
		}

		this.statusTableEl.innerHTML = '';

		var rows = [
			[_('Service'), statusBadge],
			[_('Core'), E('div', {}, [
				coreBadge,
				E('div', { 'style': 'font-size:12px;opacity:0.8;margin-top:2px;' },
					'%s | %s: %s | %s: %s'.format(st.core_path, _('Arch'), st.arch || '-', _('Free'), formatBytesKB(st.free_kb)))
			])],
			[_('Profile'), st.active_profile_name ? E('strong', {}, st.active_profile_name) : E('em', {}, _('None'))],
			[_('Inbounds'), modesEl],
			[_('Outbounds / Rules'), st.active_summary
				? '%d / %d'.format(st.active_summary.outbounds || 0, st.active_summary.rule_sets || 0)
				: '-']
		];

		var self = this;
		rows.forEach(function(r) {
			self.statusTableEl.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'style': 'width:28%;font-weight:bold;' }, r[0]),
				E('td', { 'class': 'td left' }, r[1])
			]));
		});

		this.updatePanelButton(st);
	},

	refreshStatus: function() {
		var self = this;
		return callGetStatus().then(function(st) {
			self.renderStatusNodes(st);
		});
	},

	render: function(st) {
		var self = this;
		st = st || {};

		this.statusTableEl = E('table', { 'class': 'table', 'id': 'wrtbox-status-table' });
		this.actionMsgEl = E('div', { 'style': 'display:none;margin-top:8px;font-size:12px;' });
		this.panelBtnEl = E('a', {
			'id': 'wrtbox-panel-btn',
			'class': 'cbi-button cbi-button-action',
			'href': '#',
			'target': '_blank',
			'rel': 'noopener noreferrer',
			'click': function(ev) {
				if (self.panelDisabled) {
					ev.preventDefault();
				}
			}
		}, _('Open Panel'));

		this.renderStatusNodes(st);

		poll.add(function() {
			return self.refreshStatus();
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, 'WrtBox'),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Status')),
				this.statusTableEl,
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
					E('button', {
						'type': 'button',
						'class': 'cbi-button cbi-button-positive',
						'click': function() { self.handleServiceAction('start'); }
					}, _('Start')),
					E('button', {
						'type': 'button',
						'class': 'cbi-button cbi-button-negative',
						'click': function() { self.handleServiceAction('stop'); }
					}, _('Stop')),
					E('button', {
						'type': 'button',
						'class': 'cbi-button cbi-button-apply',
						'click': function() { self.handleServiceAction('restart'); }
					}, _('Restart')),
					this.panelBtnEl
				]),
				this.actionMsgEl
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
