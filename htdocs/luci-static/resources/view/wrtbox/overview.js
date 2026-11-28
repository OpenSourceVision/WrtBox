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
	var sum = (st && st.active_summary) || {};
	if (sum.api_port) {
		var rawApiHost = (sum.api_host || '').trim();
		var apiHost = (!rawApiHost || rawApiHost === '0.0.0.0' || rawApiHost === '::' || rawApiHost === '[::]' || rawApiHost === '127.0.0.1')
			? window.location.hostname
			: rawApiHost.replace(/^\[|\]$/g, '');
		var apiPort = sum.api_port;
		var apiSecret = sum.api_secret || '';
		return 'http://' + apiHost + ':' + apiPort + '/dashboard/'
			+ (apiSecret ? ('?secret=' + encodeURIComponent(apiSecret)) : '')
			+ '#/groups';
	}

	if (sum.clash_port) {
		var rawHost = (sum.clash_host || '').trim();
		var host = (!rawHost || rawHost === '0.0.0.0' || rawHost === '::' || rawHost === '[::]' || rawHost === '127.0.0.1')
			? window.location.hostname
			: rawHost.replace(/^\[|\]$/g, '');
		var port = sum.clash_port;
		var secret = sum.clash_secret || '';
		var url = 'http://' + host + ':' + port + '/ui/';
		if (secret) {
			url += '?hostname=' + encodeURIComponent(host)
				+ '&port=' + encodeURIComponent(String(port))
				+ '&secret=' + encodeURIComponent(secret);
		}
		return url;
	}

	return 'http://' + window.location.hostname + ':9191/dashboard/#/groups';
}

function getPanelHint(st) {
	var sum = st && st.active_summary;
	if (sum && sum.api_port) {
		var rawApiHost = (sum.api_host || '').trim();
		if (rawApiHost === '127.0.0.1') {
			return { text: _('Note: API listen is 127.0.0.1; use 0.0.0.0 for LAN access'), color: '#e67e22' };
		}
		if (!st.running) {
			return { text: _('Service is stopped. Start the service before opening the panel.'), color: '' };
		}
		return null;
	}
	if (sum && sum.clash_port) {
		var rawHost = (sum.clash_host || '').trim();
		if (rawHost === '127.0.0.1') {
			return { text: _('Note: external_controller is 127.0.0.1; use 0.0.0.0 for LAN access'), color: '#e67e22' };
		}
		if (!st.running) {
			return { text: _('Service is stopped. Start the service before opening the panel.'), color: '' };
		}
		return null;
	}
	if (!st || !st.running) {
		return { text: _('Service is stopped. Start the service before opening the panel.'), color: '' };
	}
	return { text: _('No panel config detected in profile; using official panel by default.'), color: '' };
}

return view.extend({
	statusBodyEl: null,
	panelBtnEl: null,
	actionMsgEl: null,
	currentPanelUrl: '',
	serviceBusy: false,
	serviceBtns: null,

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
		this.actionMsgEl.style.display = 'inline-block';
		this.actionMsgEl.style.color = isError ? '#c0392b' : '#27ae60';
		this.actionMsgEl.textContent = text;
	},

	setButtonsLoading: function(activeAction) {
		var self = this;
		if (!this.serviceBtns) return;
		var labels = {
			start: { idle: _('Start'), busy: _('Starting...') },
			stop: { idle: _('Stop'), busy: _('Stopping...') },
			restart: { idle: _('Restart'), busy: _('Restarting...') }
		};
		['start', 'stop', 'restart'].forEach(function(act) {
			var btn = self.serviceBtns[act];
			if (!btn) return;
			btn.innerHTML = '';
			if (activeAction) {
				btn.disabled = true;
				if (act === activeAction) {
					btn.classList.add('is-loading');
					btn.appendChild(E('span', { 'class': 'wrtbox-spinner' }));
					btn.appendChild(document.createTextNode(labels[act].busy));
				} else {
					btn.classList.remove('is-loading');
					btn.style.opacity = '0.55';
					btn.textContent = labels[act].idle;
				}
			} else {
				btn.disabled = false;
				btn.style.opacity = '';
				btn.classList.remove('is-loading');
				btn.textContent = labels[act].idle;
			}
		});
	},

	handleServiceAction: function(action) {
		var self = this;
		if (this.serviceBusy) return;
		this.serviceBusy = true;
		this.setActionMsg('');
		this.setButtonsLoading(action);

		return callServiceAction(action).then(function(res) {
			if (!res || !res.ok) {
				self.setActionMsg(_('Action "%s" failed: %s').format(action, (res && res.error) || 'unknown'), true);
			} else {
				var doneLabels = {
					start: _('Service started.'),
					stop: _('Service stopped.'),
					restart: _('Service restarted.')
				};
				self.setActionMsg(doneLabels[action] || _('Done.'), false);
			}
			return self.refreshStatus();
		}).catch(function(err) {
			self.setActionMsg(_('RPC error: %s').format(err && err.message ? err.message : (err || 'unknown')), true);
		}).then(function() {
			self.serviceBusy = false;
			self.setButtonsLoading(null);
		});
	},

	renderStatusNodes: function(st) {
		if (!this.statusBodyEl) return;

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

		var panelUrl = buildPanelUrl(st);
		this.currentPanelUrl = panelUrl;
		if (this.panelBtnEl) {
			this.panelBtnEl.href = panelUrl || '#';
		}

		var hint = getPanelHint(st);
		var panelCellChildren = [
			E('code', { 'style': 'font-size:13px;word-break:break-all;user-select:all;' }, panelUrl)
		];
		if (hint) {
			panelCellChildren.push(E('div', {
				'style': 'font-size:12px;margin-top:3px;' + (hint.color ? ('color:' + hint.color + ';') : 'opacity:0.75;')
			}, hint.text));
		}

		this.statusBodyEl.innerHTML = '';

		var rows = [
			[_('Service Status'), statusBadge],
			[_('Core Version'), E('div', {}, [
				coreBadge,
				E('div', { 'style': 'font-size:12px;opacity:0.8;margin-top:2px;' },
					'%s | %s: %s | %s: %s'.format(st.core_path, _('Arch'), st.arch || '-', _('Free'), formatBytesKB(st.free_kb)))
			])],
			[_('Profile'), st.active_profile_name ? E('strong', {}, st.active_profile_name) : E('em', {}, _('None'))],
			[_('Inbounds'), modesEl],
			[_('Panel URL'), E('div', {}, panelCellChildren)]
		];

		var self = this;
		rows.forEach(function(r) {
			self.statusBodyEl.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'style': 'width:28%;font-weight:bold;' }, r[0]),
				E('td', { 'class': 'td left' }, r[1])
			]));
		});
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

		var styleEl = E('style', {}, [
			'@keyframes wrtbox-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
			'.wrtbox-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; transition: transform 0.12s ease, opacity 0.15s ease; }',
			'.wrtbox-btn:active:not(:disabled) { transform: scale(0.95); }',
			'.wrtbox-btn.is-loading { opacity:0.88; cursor:wait; }',
			'.wrtbox-spinner { width:12px; height:12px; border:2px solid currentColor; border-top-color:transparent; border-radius:50%; display:inline-block; animation:wrtbox-spin 0.7s linear infinite; }'
		].join('\n'));

		this.statusBodyEl = E('tbody', {});
		this.actionMsgEl = E('span', { 'style': 'display:none;font-size:13px;font-weight:normal;' });

		this.serviceBtns = {
			start: E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-positive wrtbox-btn',
				'click': function() { self.handleServiceAction('start'); }
			}, _('Start')),
			stop: E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-negative wrtbox-btn',
				'click': function() { self.handleServiceAction('stop'); }
			}, _('Stop')),
			restart: E('button', {
				'type': 'button',
				'class': 'cbi-button cbi-button-apply wrtbox-btn',
				'click': function() { self.handleServiceAction('restart'); }
			}, _('Restart'))
		};

		this.panelBtnEl = E('a', {
			'id': 'wrtbox-panel-btn',
			'class': 'cbi-button cbi-button-action wrtbox-btn',
			'href': '#',
			'target': '_blank',
			'rel': 'noopener noreferrer',
			'style': 'text-decoration:none;white-space:nowrap;',
			'mousedown': function() {
				if (self.currentPanelUrl) self.panelBtnEl.href = self.currentPanelUrl;
			},
			'click': function(ev) {
				if (!self.currentPanelUrl || !/^https?:\/\//i.test(self.currentPanelUrl)) {
					ev.preventDefault();
					return;
				}
				self.panelBtnEl.href = self.currentPanelUrl;
			}
		}, _('Open Panel'));

		var statusTableEl = E('table', { 'class': 'table', 'id': 'wrtbox-status-table' }, [
			this.statusBodyEl
		]);

		this.renderStatusNodes(st);

		poll.add(function() {
			return self.refreshStatus();
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			styleEl,
			E('h2', {}, 'WrtBox'),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', { 'style': 'display:flex;align-items:center;justify-content:flex-start;gap:12px;flex-wrap:wrap;' }, [
					E('span', {}, _('Status')),
					this.actionMsgEl
				]),
				statusTableEl,
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
					this.serviceBtns.start,
					this.serviceBtns.stop,
					this.serviceBtns.restart,
					this.panelBtnEl
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
