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

function formatBytesKB(kb) {
	if (kb == null || isNaN(kb)) return '-';
	if (kb >= 1024 * 1024) return (kb / (1024 * 1024)).toFixed(2) + ' GB';
	if (kb >= 1024) return (kb / 1024).toFixed(1) + ' MB';
	return kb + ' KB';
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
			infoEl.appendChild(E('span', { 'class': 'spinning' }, _('Checking reF1nd/sing-box-releases...')));
		}

		return callCheckCoreUpdate(channel).then(function(res) {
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
				E('strong', {}, _('Latest Release: ')),
				E('code', {}, res.tag),
				badge,
				E('div', { 'style': 'margin-top:4px;font-size:12px;opacity:0.85;' },
					_('Asset: %s | Source: %s').format(res.asset_name, res.source || 'github'))
			]));

			var installBtn = document.getElementById('wrtbox-install-btn');
			if (installBtn) {
				installBtn.disabled = false;
				installBtn.textContent = _('Install / Update (%s)').format(res.tag);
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
		return callInstallCore(channel, tag).then(function(res) {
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

		var clashLink = null;
		if (st.running && st.active_summary && st.active_summary.clash_port) {
			var host = window.location.hostname;
			var clashUrl = 'http://' + host + ':' + st.active_summary.clash_port + '/ui';
			clashLink = E('a', {
				'href': clashUrl,
				'target': '_blank',
				'rel': 'noopener noreferrer',
				'class': 'cbi-button cbi-button-action',
				'style': 'margin-left:8px;'
			}, _('Open Clash UI (:%d)').format(st.active_summary.clash_port));
		}

		var container = document.getElementById('wrtbox-status-table');
		if (!container) return;
		container.innerHTML = '';

		var rows = [
			[_('Service Status'), E('div', {}, [statusBadge, clashLink].filter(Boolean))],
			[_('Core Binary'), E('div', {}, [
				coreBadge,
				E('div', { 'style': 'font-size:12px;opacity:0.8;margin-top:2px;' },
					'%s | %s: %s | %s: %s'.format(st.core_path, _('Arch'), st.arch || '-', _('Free'), formatBytesKB(st.free_kb)))
			])],
			[_('Active Profile'), st.active_profile_name ? E('strong', {}, st.active_profile_name) : E('em', {}, _('None selected'))],
			[_('Detected Modes'), modesEl],
			[_('Outbounds / Rule-Sets'), st.active_summary
				? '%d / %d'.format(st.active_summary.outbounds || 0, st.active_summary.rule_sets || 0)
				: '-']
		];

		rows.forEach(function(r) {
			container.appendChild(E('tr', { 'class': 'tr' }, [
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

	render: function(data) {
		var self = this;
		var st = data[0] || {};
		var task = data[1] || {};

		var viewNode = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('WRTBox - sing-box Community Edition')),
			E('div', { 'class': 'cbi-map-descr' },
				_('Manages independent reF1nd/sing-box-releases core binaries, CDN acceleration, and sing-box JSON configurations.')),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Running Status')),
				E('table', { 'class': 'table', 'id': 'wrtbox-status-table' }),
				E('div', { 'class': 'cbi-page-actions', 'style': 'margin-top:12px;text-align:left;' }, [
					E('button', {
						'class': 'cbi-button cbi-button-positive',
						'click': function() { self.handleServiceAction('start'); }
					}, _('Start')),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-negative',
						'click': function() { self.handleServiceAction('stop'); }
					}, _('Stop')),
					' ',
					E('button', {
						'class': 'cbi-button cbi-button-apply',
						'click': function() { self.handleServiceAction('restart'); }
					}, _('Restart'))
				])
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Core Update (reF1nd/sing-box-releases)')),
				E('div', { 'class': 'cbi-section-node' }, [
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Release Channel')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('select', { 'class': 'cbi-input-select', 'id': 'wrtbox-channel-select' }, [
								E('option', { 'value': 'stable', 'selected': st.core_channel !== 'prerelease' ? '' : null }, _('Stable Release')),
								E('option', { 'value': 'prerelease', 'selected': st.core_channel === 'prerelease' ? '' : null }, _('Testing / Pre-release'))
							]),
							' ',
							E('button', {
								'class': 'cbi-button cbi-button-action',
								'click': function() {
									var sel = document.getElementById('wrtbox-channel-select');
									self.handleCheckUpdate(sel ? sel.value : 'stable');
								}
							}, _('Check Update')),
							' ',
							E('button', {
								'id': 'wrtbox-install-btn',
								'class': 'cbi-button cbi-button-apply',
								'click': function() {
									var sel = document.getElementById('wrtbox-channel-select');
									self.handleInstallCore(sel ? sel.value : 'stable');
								}
							}, st.core_exists ? _('Update Core Now') : _('Download & Install Core'))
						])
					]),
					E('div', { 'class': 'cbi-value' }, [
						E('label', { 'class': 'cbi-value-title' }, _('Update Info')),
						E('div', { 'class': 'cbi-value-field' }, [
							E('div', { 'id': 'wrtbox-update-info' }, _('Click "Check Update" to query the latest version via GitHub / CDN.')),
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
