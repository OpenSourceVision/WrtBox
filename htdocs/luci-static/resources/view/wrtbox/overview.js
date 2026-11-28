'use strict';
'require view';
'require rpc';
'require ui';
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

var callCheckCoreUpdate = rpc.declare({
	object: 'luci.wrtbox',
	method: 'check_core_update',
	params: ['channel']
});

var callInstallCore = rpc.declare({
	object: 'luci.wrtbox',
	method: 'install_core',
	params: ['channel', 'tag']
});

var callGetCoreTask = rpc.declare({
	object: 'luci.wrtbox',
	method: 'get_core_task'
});

var callSaveCdn = rpc.declare({
	object: 'luci.wrtbox',
	method: 'save_cdn',
	params: ['enabled', 'url', 'fallback']
});

var callTestCdn = rpc.declare({
	object: 'luci.wrtbox',
	method: 'test_cdn',
	params: ['url']
});

var CDN_PRESETS = [
	'https://gh-proxy.com/',
	'https://ghfast.top/',
	'https://mirror.ghproxy.com/'
];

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
	var url = 'http://' + host + ':' + port + '/ui/';
	if (st.active_summary.clash_secret) {
		url += '?hostname=' + encodeURIComponent(host)
			+ '&port=' + encodeURIComponent(String(port))
			+ '&secret=' + encodeURIComponent(st.active_summary.clash_secret);
	}
	return url;
}

return view.extend({
	taskPollTimer: null,
	latestRelease: null,

	load: function() {
		return Promise.all([
			callGetStatus(),
			callGetCoreTask()
		]);
	},

	getCdnPayload: function() {
		var preset = document.getElementById('wrtbox-cdn-preset');
		var input = document.getElementById('wrtbox-cdn-input');
		var fb = document.getElementById('wrtbox-cdn-fallback');
		var enabled = preset && preset.value !== '__direct__' ? '1' : '0';
		var url = input ? (input.value || '').trim() : '';
		var fallback = fb && !fb.checked ? '0' : '1';
		return { enabled: enabled, url: url, fallback: fallback };
	},

	saveCdnSettings: function() {
		var p = this.getCdnPayload();
		return callSaveCdn(p.enabled, p.url, p.fallback);
	},

	handleTestCdn: function() {
		var self = this;
		var infoEl = document.getElementById('wrtbox-cdn-result');
		var p = this.getCdnPayload();
		if (p.enabled !== '1' || !p.url) {
			if (infoEl) infoEl.textContent = _('Direct mode selected.');
			return Promise.resolve();
		}
		if (infoEl) infoEl.textContent = _('Testing...');
		return this.saveCdnSettings().then(function() {
			return callTestCdn(p.url);
		}).then(function(res) {
			if (!infoEl) return;
			if (res && res.ok) {
				infoEl.style.color = '#27ae60';
				infoEl.textContent = _('OK (HTTP %d, %d ms)').format(res.http_code, res.latency_ms);
			} else {
				infoEl.style.color = '#c0392b';
				infoEl.textContent = (res && res.error) || _('Failed');
			}
		});
	},

	handleServiceAction: function(action) {
		var self = this;
		return callServiceAction(action).then(function(res) {
			if (res && res.ok) {
				ui.addNotification(null, E('p', _('Service action "%s" executed.').format(action)), 'info');
			} else {
				ui.addNotification(null, E('p', _('Service action "%s" failed: %s').format(action, (res && res.error) || 'unknown')), 'danger');
			}
			return self.refreshStatus();
		}).catch(function(err) {
			ui.addNotification(null, E('p', _('RPC error: %s').format(err.message || err)), 'danger');
		});
	},

	handleCheckUpdate: function(channel) {
		var self = this;
		var infoEl = document.getElementById('wrtbox-update-info');
		if (infoEl) {
			infoEl.innerHTML = '';
			infoEl.appendChild(E('span', { 'class': 'spinning' }, _('Checking...')));
		}

		return this.saveCdnSettings().then(function() {
			return callCheckCoreUpdate(channel);
		}).then(function(res) {
			if (!infoEl) return;
			infoEl.innerHTML = '';
			if (!res || !res.ok) {
				infoEl.appendChild(E('span', { 'style': 'color:#c0392b;' }, _('Check failed: %s').format((res && res.error) || 'unknown')));
				return;
			}
			self.latestRelease = res;
			var badge = res.prerelease
				? E('span', { 'style': 'background:#e67e22;color:#fff;padding:2px 6px;border-radius:3px;font-size:11px;margin-left:6px;' }, _('Testing'))
				: E('span', { 'style': 'background:#27ae60;color:#fff;padding:2px 6px;border-radius:3px;font-size:11px;margin-left:6px;' }, _('Stable'));

			infoEl.appendChild(E('div', {}, [
				E('strong', {}, _('Latest: ')),
				E('code', {}, res.tag),
				badge,
				E('div', { 'style': 'margin-top:4px;font-size:12px;opacity:0.85;' },
					'%s (%s)'.format(res.asset_name, res.source || 'github'))
			]));

			var installBtn = document.getElementById('wrtbox-install-btn');
			if (installBtn) {
				installBtn.disabled = false;
				installBtn.textContent = _('Install (%s)').format(res.tag);
			}
		}).catch(function(err) {
			if (infoEl) {
				infoEl.innerHTML = '';
				infoEl.appendChild(E('span', { 'style': 'color:#c0392b;' }, err.message || String(err)));
			}
		});
	},

	handleInstallCore: function(channel) {
		var self = this;
		var tag = (this.latestRelease && this.latestRelease.tag) ? this.latestRelease.tag : '';
		return this.saveCdnSettings().then(function() {
			return callInstallCore(channel, tag);
		}).then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', _('Failed to start core update: %s').format((res && res.error) || 'unknown')), 'danger');
				return;
			}
			self.startTaskPolling();
		}).catch(function(err) {
			ui.addNotification(null, E('p', _('RPC error: %s').format(err.message || err)), 'danger');
		});
	},

	startTaskPolling: function() {
		var self = this;
		if (this.taskPollTimer) clearInterval(this.taskPollTimer);

		var updateUI = function() {
			callGetCoreTask().then(function(task) {
				var box = document.getElementById('wrtbox-task-progress');
				if (!box) return;
				if (task.status === 'idle' && !task.message) {
					box.style.display = 'none';
					return;
				}
				box.style.display = 'block';
				var barColor = task.status === 'error' ? '#c0392b' : (task.status === 'success' ? '#27ae60' : '#2980b9');
				box.innerHTML = '';
				box.appendChild(E('div', { 'style': 'margin-top:8px;' }, [
					E('div', { 'style': 'background:#e0e0e0;border-radius:4px;overflow:hidden;height:8px;margin-bottom:6px;' }, [
						E('div', { 'style': 'height:100%;transition:width 0.3s;width:' + (task.progress || 0) + '%;background:' + barColor + ';' })
					]),
					E('div', { 'style': 'font-size:12px;' }, task.message || '')
				]));

				if (task.status === 'success' || task.status === 'error') {
					clearInterval(self.taskPollTimer);
					self.taskPollTimer = null;
					self.refreshStatus();
				}
			});
		};

		updateUI();
		this.taskPollTimer = setInterval(updateUI, 1500);
	},

	updatePanelButton: function(st) {
		var btn = document.getElementById('wrtbox-panel-btn');
		if (!btn) return;
		var url = buildPanelUrl(st);
		if (url) {
			btn.href = url;
			btn.removeAttribute('aria-disabled');
			btn.style.pointerEvents = '';
			btn.style.opacity = '';
			btn.title = url;
		} else {
			btn.removeAttribute('href');
			btn.setAttribute('aria-disabled', 'true');
			btn.style.pointerEvents = 'none';
			btn.style.opacity = '0.45';
			btn.title = st.running
				? _('clash_api is not configured in the active profile')
				: _('Service is not running');
		}
	},

	renderStatusNodes: function(st) {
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

		var container = document.getElementById('wrtbox-status-table');
		if (container) {
			container.innerHTML = '';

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

			rows.forEach(function(r) {
				container.appendChild(E('tr', { 'class': 'tr' }, [
					E('td', { 'class': 'td left', 'style': 'width:28%;font-weight:bold;' }, r[0]),
					E('td', { 'class': 'td left' }, r[1])
				]));
			});
		}

		this.updatePanelButton(st);
	},

	refreshStatus: function() {
		var self = this;
		return callGetStatus().then(function(st) {
			self.renderStatusNodes(st);
		});
	},

	render: function(data) {
		var self = this;
		var st = data[0] || {};
		var task = data[1] || {};

		var currentCdnUrl = st.cdn_url || 'https://gh-proxy.com/';
		var presetVal = '__custom__';
		if (st.cdn_enabled === false) {
			presetVal = '__direct__';
		} else if (CDN_PRESETS.indexOf(currentCdnUrl) >= 0) {
			presetVal = currentCdnUrl;
		}

		var cdnInput = E('input', {
			'id': 'wrtbox-cdn-input',
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:240px;',
			'placeholder': 'https://gh-proxy.com/',
			'value': currentCdnUrl,
			'disabled': presetVal === '__direct__' ? '' : null,
			'change': function() {
				var sel = document.getElementById('wrtbox-cdn-preset');
				if (sel && CDN_PRESETS.indexOf(this.value.trim()) < 0 && sel.value !== '__direct__') {
					sel.value = '__custom__';
				}
				self.saveCdnSettings();
			}
		});

		var cdnPreset = E('select', {
			'id': 'wrtbox-cdn-preset',
			'class': 'cbi-input-select',
			'change': function() {
				if (this.value === '__direct__') {
					cdnInput.disabled = true;
				} else {
					cdnInput.disabled = false;
					if (this.value !== '__custom__') {
						cdnInput.value = this.value;
					}
				}
				self.saveCdnSettings();
			}
		}, [
			E('option', { 'value': '__direct__', 'selected': presetVal === '__direct__' ? '' : null }, _('Direct (No CDN)')),
			E('option', { 'value': 'https://gh-proxy.com/', 'selected': presetVal === 'https://gh-proxy.com/' ? '' : null }, 'gh-proxy.com'),
			E('option', { 'value': 'https://ghfast.top/', 'selected': presetVal === 'https://ghfast.top/' ? '' : null }, 'ghfast.top'),
			E('option', { 'value': 'https://mirror.ghproxy.com/', 'selected': presetVal === 'https://mirror.ghproxy.com/' ? '' : null }, 'mirror.ghproxy.com'),
			E('option', { 'value': '__custom__', 'selected': presetVal === '__custom__' ? '' : null }, _('Custom'))
		]);

		var cdnFallback = E('input', {
			'id': 'wrtbox-cdn-fallback',
			'type': 'checkbox',
			'checked': st.cdn_fallback !== false ? '' : null,
			'change': function() { self.saveCdnSettings(); }
		});

		var viewNode = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, 'WrtBox'),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Status')),
				E('table', { 'class': 'table', 'id': 'wrtbox-status-table' }),
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
					E('button', {
						'class': 'cbi-button cbi-button-positive',
						'click': function() { self.handleServiceAction('start'); }
					}, _('Start')),
					E('button', {
						'class': 'cbi-button cbi-button-negative',
						'click': function() { self.handleServiceAction('stop'); }
					}, _('Stop')),
					E('button', {
						'class': 'cbi-button cbi-button-apply',
						'click': function() { self.handleServiceAction('restart'); }
					}, _('Restart')),
					E('a', {
						'id': 'wrtbox-panel-btn',
						'class': 'cbi-button cbi-button-action',
						'target': '_blank',
						'rel': 'noopener noreferrer'
					}, _('Open Panel'))
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Core Management')),
				E('div', { 'class': 'cbi-section-node' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Channel')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('select', { 'class': 'cbi-input-select', 'id': 'wrtbox-channel-select' }, [
								E('option', { 'value': 'stable', 'selected': st.core_channel !== 'prerelease' ? '' : null }, _('Stable')),
								E('option', { 'value': 'prerelease', 'selected': st.core_channel === 'prerelease' ? '' : null }, _('Testing'))
							]),
							' ',
							E('button', {
								'class': 'cbi-button cbi-button-action',
								'click': function() {
									var sel = document.getElementById('wrtbox-channel-select');
									self.handleCheckUpdate(sel ? sel.value : 'stable');
								}
							}, _('Check')),
							' ',
							E('button', {
								'id': 'wrtbox-install-btn',
								'class': 'cbi-button cbi-button-apply',
								'click': function() {
									var sel = document.getElementById('wrtbox-channel-select');
									self.handleInstallCore(sel ? sel.value : 'stable');
								}
							}, st.core_exists ? _('Update Core') : _('Install Core'))
						])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('CDN Acceleration')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;' }, [
								cdnPreset,
								cdnInput,
								E('button', {
									'class': 'cbi-button cbi-button-action',
									'click': function() { self.handleTestCdn(); }
								}, _('Test')),
								E('label', { 'style': 'display:inline-flex;align-items:center;gap:4px;margin-left:6px;font-size:12px;' }, [
									cdnFallback,
									_('Direct fallback')
								])
							]),
							E('div', { 'id': 'wrtbox-cdn-result', 'style': 'margin-top:4px;font-size:12px;' })
						])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Version Info')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('div', { 'id': 'wrtbox-update-info' }, _('Click "Check" to query the latest release.')),
							E('div', { 'id': 'wrtbox-task-progress', 'style': 'display:none;' })
						])
					])
				])
			])
		]);

		setTimeout(function() {
			self.renderStatusNodes(st);
			if (task && task.status === 'running') {
				self.startTaskPolling();
			}
		}, 0);

		poll.add(function() {
			return self.refreshStatus();
		}, 5);

		return viewNode;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
