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

return view.extend({
	statusBodyEl: null,
	panelUrlInputEl: null,
	panelBtnEl: null,
	panelHintEl: null,
	actionMsgEl: null,
	panelUserEdited: false,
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
		this.actionMsgEl.style.display = 'block';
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

	syncPanelHref: function() {
		if (!this.panelUrlInputEl || !this.panelBtnEl) return;
		var val = (this.panelUrlInputEl.value || '').trim();
		if (/^https?:\/\//i.test(val)) {
			this.panelBtnEl.href = val;
			this.panelBtnEl.style.opacity = '';
		} else {
			this.panelBtnEl.href = '#';
			this.panelBtnEl.style.opacity = '0.6';
		}
	},

	updatePanelSection: function(st) {
		if (!this.panelUrlInputEl || !this.panelHintEl) return;
		var autoUrl = buildPanelUrl(st);
		if (!this.panelUserEdited) {
			this.panelUrlInputEl.value = autoUrl;
		}
		this.syncPanelHref();

		this.panelHintEl.style.color = '';
		var sum = st && st.active_summary;
		if (sum && sum.api_port) {
			var rawApiHost = (sum.api_host || '').trim();
			if (rawApiHost === '127.0.0.1') {
				this.panelHintEl.style.color = '#e67e22';
				this.panelHintEl.textContent = _('Note: API listen is 127.0.0.1; use 0.0.0.0 for LAN access');
			} else if (!st.running) {
				this.panelHintEl.textContent = _('Service is stopped. Start the service before opening the panel.');
			} else {
				this.panelHintEl.textContent = '';
			}
		} else if (sum && sum.clash_port) {
			var rawHost = (sum.clash_host || '').trim();
			if (rawHost === '127.0.0.1') {
				this.panelHintEl.style.color = '#e67e22';
				this.panelHintEl.textContent = _('Note: external_controller is 127.0.0.1; use 0.0.0.0 for LAN access');
			} else if (!st.running) {
				this.panelHintEl.textContent = _('Service is stopped. Start the service before opening the panel.');
			} else {
				this.panelHintEl.textContent = '';
			}
		} else if (!st.running) {
			this.panelHintEl.textContent = _('Service is stopped. Start the service before opening the panel.');
		} else {
			this.panelHintEl.textContent = _('No panel config detected in profile; using official panel by default.');
		}
		this.panelHintEl.style.display = this.panelHintEl.textContent ? 'block' : 'none';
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

		this.statusBodyEl.innerHTML = '';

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
			self.statusBodyEl.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'style': 'width:28%;font-weight:bold;' }, r[0]),
				E('td', { 'class': 'td left' }, r[1])
			]));
		});

		this.updatePanelSection(st);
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
		this.actionMsgEl = E('div', { 'style': 'display:none;margin-top:8px;font-size:12px;' });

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

		this.panelUrlInputEl = E('input', {
			'id': 'wrtbox-panel-url',
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:100%;max-width:520px;box-sizing:border-box;',
			'placeholder': 'http://' + window.location.hostname + ':9191/dashboard/#/groups',
			'input': function() {
				self.panelUserEdited = (self.panelUrlInputEl.value || '').trim() !== '';
				self.syncPanelHref();
			}
		});

		this.panelHintEl = E('div', { 'style': 'display:none;margin-top:4px;font-size:12px;opacity:0.85;' });

		this.panelBtnEl = E('a', {
			'id': 'wrtbox-panel-btn',
			'class': 'cbi-button cbi-button-action wrtbox-btn',
			'href': '#',
			'target': '_blank',
			'rel': 'noopener noreferrer',
			'style': 'text-decoration:none;white-space:nowrap;',
			'mousedown': function() {
				self.syncPanelHref();
			},
			'click': function(ev) {
				var val = (self.panelUrlInputEl.value || '').trim();
				if (!/^https?:\/\//i.test(val)) {
					ev.preventDefault();
					self.panelHintEl.style.display = 'block';
					self.panelHintEl.style.color = '#c0392b';
					self.panelHintEl.textContent = _('Please enter a valid http:// or https:// panel URL.');
					self.panelUrlInputEl.focus();
					return;
				}
				self.panelBtnEl.href = val;
			}
		}, _('Open Panel'));

		var panelBodyEl = E('tbody', {}, [
			E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left', 'style': 'width:28%;font-weight:bold;' }, _('Panel URL')),
				E('td', { 'class': 'td left' }, [
					this.panelUrlInputEl,
					this.panelHintEl
				])
			])
		]);

		var statusTableEl = E('table', { 'class': 'table', 'id': 'wrtbox-status-table' }, [
			this.statusBodyEl,
			panelBodyEl
		]);

		this.renderStatusNodes(st);

		poll.add(function() {
			return self.refreshStatus();
		}, 5);

		return E('div', { 'class': 'cbi-map' }, [
			styleEl,
			E('h2', {}, 'WrtBox'),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Status')),
				statusTableEl,
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
					this.serviceBtns.start,
					this.serviceBtns.stop,
					this.serviceBtns.restart,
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
