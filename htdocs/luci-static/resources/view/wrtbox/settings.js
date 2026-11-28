'use strict';
'require view';
'require form';
'require rpc';

var callSyncCron = rpc.declare({
	object: 'luci.wrtbox',
	method: 'sync_cron'
});

return view.extend({
	render: function() {
		var m, s, o;

		m = new form.Map('wrtbox', _('WrtBox Settings'));

		s = m.section(form.NamedSection, 'main', 'main', _('Runtime Settings'));
		s.anonymous = true;
		s.addremove = false;

		s.tab('general', _('General'));
		s.tab('core', _('Core'));
		s.tab('sub', _('Subscription'));

		o = s.taboption('general', form.Flag, 'enabled', _('Enable Service'));
		o.rmempty = false;

		o = s.taboption('general', form.Flag, 'fw4_auto_tun', _('Auto-Allow TUN Interface (fw4)'),
			_('Automatically add nftables accept rules (inet wrtbox_tun) when the active configuration uses a tun inbound.'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('general', form.Flag, 'auto_clash_api', _('Inject Clash API if Missing'),
			_('Inject experimental.clash_api automatically when absent from the active JSON configuration.'));
		o.default = '0';
		o.rmempty = false;

		o = s.taboption('general', form.Value, 'clash_api_port', _('Clash API Port'));
		o.datatype = 'port';
		o.default = '9090';
		o.depends('auto_clash_api', '1');

		o = s.taboption('general', form.Value, 'clash_api_secret', _('Clash API Secret'));
		o.password = true;
		o.optional = true;
		o.depends('auto_clash_api', '1');

		/* Core Tab */
		o = s.taboption('core', form.Value, 'core_path', _('Core Binary Path'),
			_('Independent installation path for sing-box. Does not overwrite /usr/bin/sing-box.'));
		o.value('/usr/libexec/wrtbox/sing-box', '/usr/libexec/wrtbox/sing-box (' + _('Flash') + ')');
		o.value('/tmp/wrtbox/sing-box', '/tmp/wrtbox/sing-box (' + _('RAM') + ')');
		o.value('/opt/wrtbox/sing-box', '/opt/wrtbox/sing-box (' + _('External') + ')');
		o.default = '/usr/libexec/wrtbox/sing-box';
		o.rmempty = false;

		o = s.taboption('core', form.ListValue, 'core_channel', _('Release Channel'));
		o.value('stable', _('Stable'));
		o.value('prerelease', _('Testing'));
		o.default = 'stable';

		o = s.taboption('core', form.Flag, 'core_auto_update', _('Auto-Update Core'));
		o.default = '0';

		o = s.taboption('core', form.Value, 'core_update_cron', _('Cron Schedule'));
		o.default = '0 4 * * 1';
		o.depends('core_auto_update', '1');

		/* Subscription Tab */
		o = s.taboption('sub', form.Flag, 'sub_auto_update', _('Auto-Update Subscriptions'));
		o.default = '0';

		o = s.taboption('sub', form.Value, 'sub_update_cron', _('Cron Schedule'));
		o.default = '0 5 * * *';
		o.depends('sub_auto_update', '1');

		o = s.taboption('sub', form.Value, 'sub_user_agent', _('User-Agent'));
		o.default = 'sing-box';

		return m.render();
	},

	handleSaveApply: function(ev, mode) {
		return this.super('handleSaveApply', [ev, mode]).then(function() {
			return callSyncCron();
		});
	}
});
