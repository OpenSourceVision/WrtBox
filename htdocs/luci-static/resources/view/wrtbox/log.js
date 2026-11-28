'use strict';
'require view';
'require rpc';
'require poll';
'require ui';

var callGetLogs = rpc.declare({
	object: 'luci.wrtbox',
	method: 'get_logs',
	params: ['type']
});

var callClearLogs = rpc.declare({
	object: 'luci.wrtbox',
	method: 'clear_logs',
	params: ['type']
});

return view.extend({
	currentType: 'service',

	load: function() {
		return callGetLogs(this.currentType);
	},

	refreshLogs: function() {
		var pre = document.getElementById('wrtbox-log-viewer');
		if (!pre) return Promise.resolve();
		return callGetLogs(this.currentType).then(function(res) {
			var txt = (res && res.content) ? res.content : _('No log entries available.');
			pre.textContent = txt;
			pre.scrollTop = pre.scrollHeight;
		});
	},

	render: function(initial) {
		var self = this;

		var logBox = E('pre', {
			'id': 'wrtbox-log-viewer',
			'style': 'background:#1e1e1e;color:#d4d4d4;padding:12px;border-radius:4px;height:480px;overflow:auto;font-family:monospace;font-size:12px;white-space:pre-wrap;word-break:break-all;'
		}, (initial && initial.content) ? initial.content : _('No log entries available.'));

		var clearBtn = E('button', {
			'id': 'wrtbox-clear-log-btn',
			'class': 'cbi-button cbi-button-negative',
			'style': 'display:none;',
			'click': function() {
				callClearLogs('tasks').then(function() {
					ui.addNotification(null, E('p', _('Task log cleared.')), 'info');
					self.refreshLogs();
				});
			}
		}, _('Clear Task Log'));

		var viewNode = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('WRTBox Logs')),
			E('div', { 'style': 'margin-bottom:10px;display:flex;gap:8px;align-items:center;' }, [
				E('select', {
					'class': 'cbi-input-select',
					'change': function(ev) {
						self.currentType = ev.target.value;
						clearBtn.style.display = (self.currentType === 'tasks') ? 'inline-block' : 'none';
						self.refreshLogs();
					}
				}, [
					E('option', { 'value': 'service' }, _('Service Runtime Log (logread)')),
					E('option', { 'value': 'tasks' }, _('Core & Subscription Update Log'))
				]),
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': function() { self.refreshLogs(); }
				}, _('Refresh')),
				clearBtn
			]),
			logBox
		]);

		poll.add(function() {
			return self.refreshLogs();
		}, 4);

		return viewNode;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
