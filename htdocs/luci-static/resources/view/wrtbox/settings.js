'use strict';
'require view';
'require form';
'require rpc';
'require ui';

var callTestCdn = rpc.declare({
	object: 'luci.wrtbox',
	method: 'test_cdn',
	params: ['url']
});

var callSyncCron = rpc.declare({
	object: 'luci.wrtbox',
	method: 'sync_cron'
});

return view.extend({
	render: function() {
		var m, s, o;

		m = new form.Map('wrtbox', _('WRTBox Settings'),
			_('Configure independent core installation path, release channel, GitHub CDN acceleration, and runtime options.'));

		/* General Tab */
		s = m.section(form.NamedSection, 'main', 'main', _('General & Runtime'));
		s.anonymous = true;
		s.addremove = false;

		s.tab('general', _('General'));
		s.tab('core', _('Core & Channel'));
		s.tab('cdn', _('GitHub CDN'));
		s.tab('sub', _('Subscription'));

		o = s.taboption('general', form.Flag, 'enabled', _('Enable Service'));
		o.rmempty = false;

		o = s.taboption('general', form.Flag, 'fw4_auto_tun', _('Auto-Allow TUN Interface in Firewall (fw4)'),
			_('When the active sing-box JSON includes a tun inbound, automatically add accept rules in an isolated nftables table (inet wrtbox_tun). Other inbound modes are left untouched.'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('general', form.Flag, 'rewrite_github_cdn', _('Accelerate GitHub URLs Inside Config'),
			_('Automatically apply the configured CDN prefix to github.com / raw.githubusercontent.com URLs inside rule_set, outbound_providers, and external_ui_download_url when activating a profile.'));
		o.default = '1';
		o.rmempty = false;

		o = s.taboption('general', form.Flag, 'auto_clash_api', _('Inject Clash API if Missing'),
			_('Automatically inject experimental.clash_api when the active JSON configuration does not define one.'));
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

		/* Core & Channel Tab */
		o = s.taboption('core', form.Value, 'core_path', _('Independent Core Binary Path'),
			_('Path where the community sing-box binary is stored. Does not overwrite /usr/bin/sing-box. Use /tmp/wrtbox/sing-box on low-flash devices (auto-redownloaded on boot).'));
		o.value('/usr/libexec/wrtbox/sing-box', '/usr/libexec/wrtbox/sing-box (' + _('Persistent Flash') + ')');
		o.value('/tmp/wrtbox/sing-box', '/tmp/wrtbox/sing-box (' + _('Volatile RAM') + ')');
		o.value('/opt/wrtbox/sing-box', '/opt/wrtbox/sing-box (' + _('External Storage') + ')');
		o.default = '/usr/libexec/wrtbox/sing-box';
		o.rmempty = false;

		o = s.taboption('core', form.ListValue, 'core_channel', _('Core Release Channel'),
			_('Select whether core updates track stable releases or testing/alpha pre-releases from reF1nd/sing-box-releases.'));
		o.value('stable', _('Stable Release'));
		o.value('prerelease', _('Testing / Pre-release'));
		o.default = 'stable';

		o = s.taboption('core', form.Flag, 'core_auto_update', _('Enable Scheduled Core Updates'));
		o.default = '0';

		o = s.taboption('core', form.Value, 'core_update_cron', _('Core Update Cron Expression'),
			_('Standard 5-field cron schedule (default: every Monday at 04:00).'));
		o.default = '0 4 * * 1';
		o.depends('core_auto_update', '1');

		/* GitHub CDN Tab */
		o = s.taboption('cdn', form.Flag, 'cdn_enabled', _('Enable GitHub CDN Acceleration'),
			_('Prefix GitHub download URLs with a CDN proxy to accelerate core updates and rule-set fetching.'));
		o.default = '1';

		o = s.taboption('cdn', form.Value, 'cdn_url', _('CDN Prefix / Template URL'),
			_('Select a preset or enter your own Cloudflare Workers / proxy URL. Supports prefix format (https://proxy.example.com/) or %s placeholder.'));
		o.value('https://gh-proxy.com/', 'https://gh-proxy.com/');
		o.value('https://ghfast.top/', 'https://ghfast.top/');
		o.value('https://mirror.ghproxy.com/', 'https://mirror.ghproxy.com/');
		o.default = 'https://gh-proxy.com/';
		o.depends('cdn_enabled', '1');

		o = s.taboption('cdn', form.Flag, 'cdn_fallback', _('Fallback to Direct GitHub on CDN Failure'));
		o.default = '1';
		o.depends('cdn_enabled', '1');

		o = s.taboption('cdn', form.Button, '_test_cdn', _('Test CDN Latency'));
		o.inputtitle = _('Run Connectivity Test');
		o.inputstyle = 'action';
		o.depends('cdn_enabled', '1');
		o.onclick = function() {
			var input = document.querySelector('input[id$="cdn_url"]');
			var url = input ? input.value : '';
			return callTestCdn(url).then(function(res) {
				if (res && res.ok) {
					ui.addNotification(null, E('p', _('CDN reachable! HTTP %d, latency: %d ms').format(res.http_code, res.latency_ms)), 'info');
				} else {
					ui.addNotification(null, E('p', _('CDN test failed: %s').format((res && res.error) || 'unreachable')), 'warning');
				}
			});
		};

		/* Subscription Tab */
		o = s.taboption('sub', form.Flag, 'sub_auto_update', _('Enable Scheduled Subscription Updates'));
		o.default = '0';

		o = s.taboption('sub', form.Value, 'sub_update_cron', _('Subscription Update Cron Expression'),
			_('Standard 5-field cron schedule (default: daily at 05:00).'));
		o.default = '0 5 * * *';
		o.depends('sub_auto_update', '1');

		o = s.taboption('sub', form.Value, 'sub_user_agent', _('Subscription Request User-Agent'));
		o.default = 'sing-box';

		return m.render();
	},

	handleSaveApply: function(ev, mode) {
		return this.super('handleSaveApply', [ev, mode]).then(function() {
			return callSyncCron();
		});
	}
});
