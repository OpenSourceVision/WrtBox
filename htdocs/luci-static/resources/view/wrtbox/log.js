'use strict';
'require view';
'require rpc';
'require poll';

var callGetLogs = rpc.declare({ object: 'luci.wrtbox', method: 'get_logs', params: ['type'] });
var callClearLogs = rpc.declare({ object: 'luci.wrtbox', method: 'clear_logs', params: ['type'] });

return view.extend({
	currentType: 'service',
	logBoxEl: null,

	load: function() { return callGetLogs(this.currentType); },

	refreshLogs: function() {
		var self = this;
		if (!this.logBoxEl) return Promise.resolve();
		return callGetLogs(this.currentType).then(function(res) {
			var txt = (res && res.content) ? res.content : _('No log entries available.');
			self.logBoxEl.value = txt;
			self.logBoxEl.scrollTop = self.logBoxEl.scrollHeight;
		});
	},

	render: function(initial) {
		var self = this;
		this.logBoxEl = E('textarea', { 'id': 'wrtbox-log-viewer', 'class': 'cbi-input-textarea', 'readonly': 'readonly', 'rows': '24', 'wrap': 'off' },
			(initial && initial.content) ? initial.content : _('No log entries available.'));

		var clearBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-negative', 'hidden': true,
			'click': function() { callClearLogs('tasks').then(function() { self.refreshLogs(); }); }
		}, _('Clear'));

		var typeSelect = E('select', { 'class': 'cbi-input-select', 'change': function(ev) {
			self.currentType = ev.target.value;
			clearBtn.hidden = self.currentType !== 'tasks';
			self.refreshLogs();
		} }, [E('option', { 'value': 'service' }, _('Core Log')), E('option', { 'value': 'tasks' }, _('Plugin Log'))]);

		poll.add(function() { return self.refreshLogs(); }, 4);

		return E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('Logs')),
			E('div', { 'class': 'cbi-section' }, [
				E('h3', {}, _('Log Viewer')),
				E('div', { 'class': 'cbi-section-node' }, [
					typeSelect, ' ',
					E('button', { 'type': 'button', 'class': 'cbi-button cbi-button-action', 'click': function() { self.refreshLogs(); } }, _('Refresh')), ' ',
					clearBtn,
					this.logBoxEl
				])
			])
		]);
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
