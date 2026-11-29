'use strict';
'require view';
'require form';
'require rpc';

var callGetStatus = rpc.declare({ object: 'luci.wrtbox', method: 'get_status' });
var callCheckCoreUpdate = rpc.declare({ object: 'luci.wrtbox', method: 'check_core_update', params: ['channel'] });
var callInstallCore = rpc.declare({ object: 'luci.wrtbox', method: 'install_core', params: ['channel', 'tag'] });
var callUninstallCore = rpc.declare({ object: 'luci.wrtbox', method: 'uninstall_core' });
var callGetCoreTask = rpc.declare({ object: 'luci.wrtbox', method: 'get_core_task' });
var callSaveCdn = rpc.declare({ object: 'luci.wrtbox', method: 'save_cdn', params: ['enabled', 'url'] });
var callTestCdn = rpc.declare({ object: 'luci.wrtbox', method: 'test_cdn', params: ['url'] });

function loadStylesheet() {
	if (document.getElementById('wrtbox-theme-style')) return;
	var link = document.createElement('link');
	link.id = 'wrtbox-theme-style';
	link.rel = 'stylesheet';
	link.href = '/luci-static/resources/wrtbox.css';
	document.head.appendChild(link);
}

return view.extend({
	taskPollTimer: null,
	latestRelease: null,
	mapObj: null,

	load: function() {
		return Promise.all([callGetStatus(), callGetCoreTask()]);
	},

	syncCdnFromForm: function() {
		if (!this.mapObj) return Promise.resolve();
		var enabledOpt = this.mapObj.lookupOption('cdn_enabled', 'main');
		var urlOpt = this.mapObj.lookupOption('cdn_url', 'main');
		var enabled = enabledOpt && enabledOpt[0] ? enabledOpt[0].formvalue('main') : '1';
		var url = urlOpt && urlOpt[0] ? (urlOpt[0].formvalue('main') || '').trim() : '';
		return callSaveCdn(enabled || '0', url);
	},

	getChannelFromForm: function() {
		if (!this.mapObj) return 'stable';
		var opt = this.mapObj.lookupOption('core_channel', 'main');
		return (opt && opt[0] && opt[0].formvalue('main')) || 'stable';
	},

	render: function(data) {
		var self = this;
		loadStylesheet();
		var st = (data && data[0]) || {};
		var task = (data && data[1]) || {};
		var m = new form.Map('wrtbox');
		this.mapObj = m;
		var s = m.section(form.NamedSection, 'main', 'main');
		s.anonymous = true;
		s.addremove = false;

		var o = s.option(form.Value, 'core_path', _('Core Binary Path'),
			_('Independent installation path for sing-box. Does not overwrite /usr/bin/sing-box.'));
		o.value('/usr/libexec/wrtbox/sing-box', '/usr/libexec/wrtbox/sing-box (' + _('Flash') + ')');
		o.value('/tmp/wrtbox/sing-box', '/tmp/wrtbox/sing-box (' + _('RAM') + ')');
		o.value('/opt/wrtbox/sing-box', '/opt/wrtbox/sing-box (' + _('External') + ')');
		o.default = '/usr/libexec/wrtbox/sing-box';
		o.rmempty = false;

		o = s.option(form.ListValue, 'core_channel', _('Release Channel'));
		o.value('stable', _('Stable'));
		o.value('prerelease', _('Testing'));
		o.default = 'stable';

		o = s.option(form.Flag, 'cdn_enabled', _('CDN Acceleration'),
			_('Accelerate GitHub downloads for core binary installation and updates.'));
		o.default = '1';
		o.rmempty = false;

		o = s.option(form.Value, 'cdn_url', _('CDN URL'));
		[
			'https://ghfast.top/', 'https://gh-proxy.com/', 'https://gh-proxy.org/',
			'https://ghproxy.net/', 'https://gh.llkk.cc/', 'https://ghproxy.cc/',
			'https://mirror.ghproxy.com/', 'https://gh.ddlc.top/', 'https://v6.gh-proxy.com/',
			'https://edgeone.gh-proxy.com/'
		].forEach(function(url) { o.value(url, url); });
		o.default = 'https://ghfast.top/';
		o.depends('cdn_enabled', '1');

		var coreNote = E('div', { 'class': 'wrtbox-core-note', 'hidden': true });
		var cdnResult = E('div', { 'class': 'wrtbox-cdn-result', 'hidden': true });
		var progressBar = E('progress', { 'max': '100', 'value': '0' });
		var progressMessage = E('span', {});
		var progressBox = E('div', { 'class': 'wrtbox-core-progress', 'hidden': true }, [progressBar, progressMessage]);
		var latestBadge = E('span', { 'class': 'wrtbox-pill', 'hidden': true });
		var currentValueEl = E('div', { 'class': 'wrtbox-version-value' });
		var currentSubEl = E('div', { 'class': 'wrtbox-version-sub' });
		var latestValueEl = E('div', { 'class': 'wrtbox-version-value' }, '—');
		var latestSubEl = E('div', { 'class': 'wrtbox-version-sub' }, _('Not checked yet'));
		var pendingUninstall = false;
		var installBtn;

		function setNote(text, isError) {
			coreNote.hidden = !text;
			coreNote.classList.toggle('is-error', !!isError);
			coreNote.textContent = text || '';
		}

		function setBadge(state) {
			var labels = {
				update: _('Update available'),
				latest: _('Up to date')
			};
			var classes = { update: 'is-warning', latest: 'is-active' };
			if (!state) { latestBadge.hidden = true; return; }
			latestBadge.hidden = false;
			latestBadge.className = 'wrtbox-pill' + (classes[state] ? ' ' + classes[state] : '');
			latestBadge.textContent = labels[state];
		}

		function normalizeVersion(value) {
			return String(value || '')
				.toLowerCase()
				.replace(/^v/, '')
				.replace(/-ref1nd$/, '')
				.replace(/[^0-9a-z.]+/g, '');
		}

		function evaluateRelease(release) {
			latestValueEl.textContent = release.tag || '-';
			var meta = [];
			if (release.asset_name) meta.push(release.asset_name);
			meta.push(release.prerelease ? _('Testing') : _('Stable'));
			latestSubEl.textContent = meta.join(' · ');
			if (!st.core_exists) { setBadge(null); return; }
			var current = normalizeVersion(st.core_tag || st.core_version || '');
			var latest = normalizeVersion(release.tag || '');
			/* Tags carry a channel prefix (`alpha-1.15.0-alpha.15`) while the
			   installed version does not, so compare the common tail. */
			var same = current !== '' && latest !== '' &&
				(current === latest || (Math.min(current.length, latest.length) >= 6 &&
					(current.indexOf(latest) >= 0 || latest.indexOf(current) >= 0)));
			setBadge(same ? 'latest' : 'update');
		}

		function applyCoreStatus(status) {
			st = status || {};
			currentValueEl.textContent = st.core_exists
				? (st.core_version || st.core_tag || _('Installed'))
				: _('Not Installed');
			currentSubEl.textContent = st.core_exists
				? ((st.arch || '-') + ' · ' + (st.core_channel === 'prerelease' ? _('Testing') : _('Stable')))
				: _('Core binary not installed yet');
			uninstallBtn.hidden = !st.core_exists;
			installBtn.textContent = st.core_exists ? _('Update Core') : _('Install Core');
			if (self.latestRelease && self.latestRelease.tag) evaluateRelease(self.latestRelease);
			else setBadge(null);
		}
		var uninstallBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-negative',
			'hidden': !st.core_exists,
			'click': function() {
				if (!pendingUninstall) {
					pendingUninstall = true;
					uninstallBtn.textContent = _('Confirm Uninstall');
					setTimeout(function() {
						if (pendingUninstall) {
							pendingUninstall = false;
							uninstallBtn.textContent = _('Uninstall Core');
						}
					}, 4000);
					return;
				}
				pendingUninstall = false;
				uninstallBtn.disabled = true;
				uninstallBtn.textContent = _('Uninstall Core');
				callUninstallCore().then(function(res) {
					uninstallBtn.disabled = false;
					if (!res || !res.ok) {
						setNote(_('Failed: %s').format((res && res.error) || 'unknown'), true);
						return;
					}
					self.latestRelease = null;
					progressBox.hidden = true;
					latestValueEl.textContent = '—';
					latestSubEl.textContent = _('Not checked yet');
					setNote(_('Core uninstalled.'));
					return callGetStatus().then(function(ns) { applyCoreStatus(ns); });
				});
			}
		}, _('Uninstall Core'));

		installBtn = E('button', {
			'type': 'button', 'class': 'cbi-button cbi-button-apply',
			'click': function() {
				var channel = self.getChannelFromForm();
				var tag = self.latestRelease && self.latestRelease.tag ? self.latestRelease.tag : '';
				installBtn.disabled = true;
				self.syncCdnFromForm().then(function() { return callInstallCore(channel, tag); }).then(function(res) {
					installBtn.disabled = false;
					if (!res || !res.ok) {
						setNote(_('Failed: %s').format((res && res.error) || 'unknown'), true);
						return;
					}
					setNote('');
					startPolling();
				}).catch(function(err) {
					installBtn.disabled = false;
					setNote(_('Failed: %s').format(err.message || String(err)), true);
				});
			}
		}, st.core_exists ? _('Update Core') : _('Install Core'));

		function startPolling() {
			if (self.taskPollTimer) clearInterval(self.taskPollTimer);
			var tick = function() {
				callGetCoreTask().then(function(t) {
					if (!t || (t.status === 'idle' && !t.message)) {
						progressBox.hidden = true;
						return;
					}
					progressBox.hidden = false;
					progressBar.value = Math.max(0, Math.min(100, Number(t.progress) || 0));
					progressMessage.textContent = t.message || '';
					if (t.status === 'success' || t.status === 'error') {
						clearInterval(self.taskPollTimer);
						self.taskPollTimer = null;
						if (t.status === 'success') callGetStatus().then(function(ns) { applyCoreStatus(ns); });
					}
				});
			};
			tick();
			self.taskPollTimer = setInterval(tick, 1500);
		}

		o = s.option(form.DummyValue, '_core_actions', _('Core Management'));
		o.renderWidget = function() {
			var checkBtn = E('button', {
				'type': 'button', 'class': 'cbi-button cbi-button-action',
				'click': function() {
					var btn = checkBtn;
					btn.disabled = true;
					setNote(_('Checking...'));
					latestSubEl.textContent = _('Checking...');
					self.syncCdnFromForm().then(function() { return callCheckCoreUpdate(self.getChannelFromForm()); }).then(function(res) {
						btn.disabled = false;
						if (!res || !res.ok) {
							setNote(_('Check failed: %s').format((res && res.error) || 'unknown'), true);
							latestValueEl.textContent = '—';
							latestSubEl.textContent = _('Not checked yet');
							return;
						}
						self.latestRelease = res;
						evaluateRelease(res);
						setNote('');
						if (!st.core_exists) installBtn.textContent = _('Install (%s)').format(res.tag);
					}).catch(function(err) {
						btn.disabled = false;
						setNote(_('Check failed: %s').format(err.message || String(err)), true);
						latestValueEl.textContent = '—';
						latestSubEl.textContent = _('Not checked yet');
					});
				}
			}, _('Check'));
			var testBtn = E('button', {
				'type': 'button', 'class': 'cbi-button',
				'click': function() {
					var urlOpt = self.mapObj.lookupOption('cdn_url', 'main');
					var url = urlOpt && urlOpt[0] ? (urlOpt[0].formvalue('main') || '').trim() : '';
					testBtn.disabled = true;
					cdnResult.hidden = false;
					cdnResult.innerHTML = '';
					cdnResult.appendChild(E('div', { 'class': 'wrtbox-cdn-summary' }, _('Testing all CDNs...')));
					callTestCdn(url).then(function(res) {
						testBtn.disabled = false;
						cdnResult.innerHTML = '';
						if (!res || !res.ok || !res.best_url) {
							cdnResult.appendChild(E('div', { 'class': 'wrtbox-cdn-summary is-error' },
								(res && res.error) || _('All CDN nodes failed or timed out')));
							return;
						}
						var enabledOpt = self.mapObj.lookupOption('cdn_enabled', 'main');
						if (enabledOpt && enabledOpt[0] && enabledOpt[0].getUIElement) {
							var enabledEl = enabledOpt[0].getUIElement('main');
							if (enabledEl && enabledEl.setValue) enabledEl.setValue('1');
						}
						if (urlOpt && urlOpt[0] && urlOpt[0].getUIElement) {
							var urlEl = urlOpt[0].getUIElement('main');
							if (urlEl && urlEl.setValue) urlEl.setValue(res.best_url);
						}
						cdnResult.appendChild(E('div', { 'class': 'wrtbox-cdn-summary' },
							_('Fastest: %s (%d ms, %d/%d available)').format(res.best_url, res.best_latency_ms || 0, res.available || 0, res.tested || 0)));
						if (res.results && res.results.length) {
							var list = E('div', { 'class': 'wrtbox-cdn-list' });
							res.results.slice().sort(function(a, b) {
								if (!!a.ok !== !!b.ok) return a.ok ? -1 : 1;
								return (a.ok ? (a.latency_ms || 0) : 0) - (b.ok ? (b.latency_ms || 0) : 0);
							}).forEach(function(item) {
								var label = item.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
								list.appendChild(E('div', { 'class': 'wrtbox-cdn-item' + (item.ok ? '' : ' is-failed') }, [
									E('span', { 'class': 'wrtbox-cdn-name' }, label),
									E('span', { 'class': 'wrtbox-cdn-lat' }, item.ok ? (item.latency_ms + ' ms') : _('Failed'))
								]));
							});
							cdnResult.appendChild(list);
						}
					}).catch(function(err) {
						testBtn.disabled = false;
						cdnResult.innerHTML = '';
						cdnResult.appendChild(E('div', { 'class': 'wrtbox-cdn-summary is-error' },
							_('Failed: %s').format(err.message || String(err))));
					});
				}
			}, _('Test CDN'));
			return E('div', { 'class': 'wrtbox-core-panel' }, [
				E('div', { 'class': 'wrtbox-version-grid' }, [
					E('div', { 'class': 'wrtbox-version-card' }, [
						E('div', { 'class': 'wrtbox-version-label' }, _('Current Version')),
						currentValueEl,
						currentSubEl
					]),
					E('div', { 'class': 'wrtbox-version-card' }, [
						E('div', { 'class': 'wrtbox-version-label' }, [
							E('span', {}, _('Latest Version')),
							latestBadge
						]),
						latestValueEl,
						latestSubEl
					])
				]),
				E('div', { 'class': 'wrtbox-actions' }, [testBtn, checkBtn, installBtn, uninstallBtn]),
				coreNote,
				cdnResult,
				progressBox
			]);
		};

		if (task && task.status === 'running') startPolling();

		/* form.Map.render() is asynchronous; wait for its DOM before building the view. */
		return m.render().then(function(formEl) {
			/* The core panel needs the full row instead of the option field column. */
			var panel = formEl.querySelector('.wrtbox-core-panel');
			var row = panel && panel.closest('.cbi-value');
			if (row) row.classList.add('wrtbox-core-row');
			return E('div', { 'class': 'cbi-map wrtbox-settings-page' }, [
				E('h2', {}, _('Core')),
				formEl
			]);
		});
	}
});
