'use strict';
'require view';
'require rpc';
'require ui';

var callListProfiles = rpc.declare({
	object: 'luci.wrtbox',
	method: 'list_profiles'
});

var callGetProfileContent = rpc.declare({
	object: 'luci.wrtbox',
	method: 'get_profile_content',
	params: ['id']
});

var callSaveProfile = rpc.declare({
	object: 'luci.wrtbox',
	method: 'save_profile',
	params: ['id', 'name', 'type', 'url', 'content']
});

var callDeleteProfile = rpc.declare({
	object: 'luci.wrtbox',
	method: 'delete_profile',
	params: ['id']
});

var callActivateProfile = rpc.declare({
	object: 'luci.wrtbox',
	method: 'activate_profile',
	params: ['id']
});

var callUpdateSubscription = rpc.declare({
	object: 'luci.wrtbox',
	method: 'update_subscription',
	params: ['id']
});

function formatSize(bytes) {
	if (!bytes) return '-';
	if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
	return bytes + ' B';
}

return view.extend({
	load: function() {
		return callListProfiles();
	},

	reloadList: function() {
		var self = this;
		return callListProfiles().then(function(res) {
			self.renderTable((res && res.profiles) || []);
		});
	},

	openProfileModal: function(mode, existing) {
		var self = this;
		var isSub = (mode === 'subscription');
		var title = existing
			? _('Edit Profile: %s').format(existing.name)
			: (isSub ? _('Add sing-box JSON Subscription') : _('Create / Upload sing-box JSON Profile'));

		var nameInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:100%;',
			'placeholder': _('My sing-box Config'),
			'value': existing ? existing.name : ''
		});

		var urlInput = E('input', {
			'type': 'text',
			'class': 'cbi-input-text',
			'style': 'width:100%;',
			'placeholder': 'https://example.com/sing-box.json',
			'value': existing ? (existing.url || '') : ''
		});

		var textArea = E('textarea', {
			'class': 'cbi-input-textarea',
			'style': 'width:100%;height:320px;font-family:monospace;font-size:12px;',
			'placeholder': '{\n  "inbounds": [...],\n  "outbounds": [...]\n}'
		});

		var fileInput = E('input', {
			'type': 'file',
			'accept': '.json,application/json',
			'change': function(ev) {
				var file = ev.target.files && ev.target.files[0];
				if (!file) return;
				if (!nameInput.value) {
					nameInput.value = file.name.replace(/\.json$/i, '');
				}
				var reader = new FileReader();
				reader.onload = function(e) {
					textArea.value = e.target.result || '';
				};
				reader.readAsText(file);
			}
		});

		var body = [
			E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Profile Name')),
				E('div', { 'class': 'cbi-value-field' }, nameInput)
			])
		];

		if (isSub) {
			body.push(E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Subscription URL (sing-box JSON)')),
				E('div', { 'class': 'cbi-value-field' }, urlInput)
			]));
		} else {
			body.push(E('div', { 'class': 'cbi-value' }, [
				E('label', { 'class': 'cbi-value-title' }, _('Upload JSON File')),
				E('div', { 'class': 'cbi-value-field' }, fileInput)
			]));
		}

		if (!isSub || existing) {
			body.push(E('div', { 'style': 'margin-top:10px;' }, [
				E('div', { 'style': 'display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;' }, [
					E('strong', {}, _('Configuration JSON')),
					E('button', {
						'class': 'cbi-button cbi-button-action',
						'click': function() {
							try {
								var parsed = JSON.parse(textArea.value);
								textArea.value = JSON.stringify(parsed, null, 2);
							} catch (err) {
								ui.addNotification(null, E('p', _('Invalid JSON: %s').format(err.message)), 'warning');
							}
						}
					}, _('Format & Validate JSON'))
				]),
				textArea
			]));
		}

		if (existing && existing.exists) {
			callGetProfileContent(existing.id).then(function(res) {
				if (res && res.ok) textArea.value = res.content || '';
			});
		}

		body.push(E('div', { 'class': 'right', 'style': 'margin-top:12px;' }, [
			E('button', {
				'class': 'cbi-button',
				'click': ui.hideModal
			}, _('Cancel')),
			' ',
			E('button', {
				'class': 'cbi-button cbi-button-positive',
				'click': function() {
					var name = (nameInput.value || '').trim();
					var url = isSub ? (urlInput.value || '').trim() : '';
					var content = textArea.value || '';

					if (!name) {
						ui.addNotification(null, E('p', _('Please enter a profile name.')), 'warning');
						return;
					}
					if (!isSub && !content.trim()) {
						ui.addNotification(null, E('p', _('Please upload or enter sing-box JSON content.')), 'warning');
						return;
					}
					if (content.trim()) {
						try {
							JSON.parse(content);
						} catch (err) {
							ui.addNotification(null, E('p', _('Invalid JSON syntax: %s').format(err.message)), 'danger');
							return;
						}
					}

					var id = existing ? existing.id : '';
					callSaveProfile(id, name, mode, url, content).then(function(res) {
						if (!res || !res.ok) {
							ui.addNotification(null, E('p', _('Save failed: %s').format((res && res.error) || 'unknown')), 'danger');
							return;
						}
						ui.hideModal();
						if (isSub && !existing) {
							ui.addNotification(null, E('p', _('Fetching subscription "%s"...').format(name)), 'info');
							callUpdateSubscription(res.id).then(function(fres) {
								if (fres && fres.ok) {
									ui.addNotification(null, E('p', _('Subscription "%s" downloaded and verified.').format(name)), 'info');
								} else {
									ui.addNotification(null, E('p', _('Subscription fetch failed: %s').format((fres && fres.error) || 'unknown')), 'danger');
								}
								self.reloadList();
							});
						} else {
							ui.addNotification(null, E('p', res.reloaded
								? _('Profile saved and active service hot-reloaded.')
								: _('Profile saved.')), 'info');
							self.reloadList();
						}
					});
				}
			}, isSub && !existing ? _('Save & Fetch') : _('Save'))
		]));

		ui.showModal(title, body);
	},

	handleActivate: function(p) {
		var self = this;
		return callActivateProfile(p.id).then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', _('Activation failed (rolled back): %s').format((res && res.error) || 'unknown')), 'danger');
				return;
			}
			var note = res.reloaded
				? _('Profile "%s" activated and service hot-reloaded.').format(p.name)
				: _('Profile "%s" set as active.').format(p.name);
			if (res.skipped_core_check) {
				note += ' ' + _('(Core binary not installed yet; full schema check skipped.)');
			}
			ui.addNotification(null, E('p', note), 'info');
			self.reloadList();
		});
	},

	handleUpdateSub: function(id, label) {
		var self = this;
		ui.addNotification(null, E('p', _('Updating "%s"...').format(label)), 'info');
		return callUpdateSubscription(id).then(function(res) {
			if (!res || !res.ok) {
				ui.addNotification(null, E('p', _('Update failed: %s').format((res && res.error) || 'unknown')), 'danger');
			} else {
				ui.addNotification(null, E('p', id === '__all__'
					? _('Updated %d subscription(s).').format(res.succeeded || 0)
					: _('Subscription "%s" updated%s.').format(label, res.reloaded ? _(' & hot-reloaded') : '')), 'info');
			}
			self.reloadList();
		});
	},

	handleDelete: function(p) {
		var self = this;
		if (!confirm(_('Delete profile "%s"?').format(p.name))) return;
		return callDeleteProfile(p.id).then(function() {
			self.reloadList();
		});
	},

	renderTable: function(profiles) {
		var self = this;
		var tbody = document.getElementById('wrtbox-profiles-tbody');
		if (!tbody) return;
		tbody.innerHTML = '';

		if (!profiles || profiles.length === 0) {
			tbody.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td center', 'colspan': '6' },
					E('em', {}, _('No profiles yet. Upload a sing-box JSON config or add a JSON subscription URL.')))
			]));
			return;
		}

		profiles.forEach(function(p) {
			var modes = (p.summary && p.summary.modes && p.summary.modes.length > 0)
				? p.summary.modes.join(', ')
				: '-';

			var statusBadge = p.active
				? E('span', { 'style': 'background:#27ae60;color:#fff;padding:2px 8px;border-radius:3px;font-size:11px;' }, _('Active'))
				: E('span', { 'style': 'color:#7f8c8d;font-size:12px;' }, _('Inactive'));

			var actions = [
				E('button', {
					'class': 'cbi-button cbi-button-apply',
					'disabled': p.active ? '' : null,
					'click': function() { self.handleActivate(p); }
				}, _('Activate')),
				' '
			];

			if (p.type === 'subscription') {
				actions.push(E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': function() { self.handleUpdateSub(p.id, p.name); }
				}, _('Update')), ' ');
			}

			actions.push(
				E('button', {
					'class': 'cbi-button',
					'click': function() { self.openProfileModal(p.type, p); }
				}, _('Edit')),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-negative',
					'click': function() { self.handleDelete(p); }
				}, _('Delete'))
			);

			tbody.appendChild(E('tr', { 'class': 'tr' }, [
				E('td', { 'class': 'td left' }, [
					E('strong', {}, p.name),
					p.url ? E('div', { 'style': 'font-size:11px;opacity:0.75;word-break:break-all;' }, p.url) : ''
				]),
				E('td', { 'class': 'td left' }, p.type === 'subscription' ? _('Subscription') : _('Local JSON')),
				E('td', { 'class': 'td left' }, modes),
				E('td', { 'class': 'td left' }, [
					E('div', {}, formatSize(p.size)),
					E('div', { 'style': 'font-size:11px;opacity:0.75;' }, p.updated_at || '-')
				]),
				E('td', { 'class': 'td center' }, statusBadge),
				E('td', { 'class': 'td right' }, actions)
			]));
		});
	},

	render: function(data) {
		var self = this;
		var profiles = (data && data.profiles) || [];

		var viewNode = E('div', { 'class': 'cbi-map' }, [
			E('h2', {}, _('Profiles & Subscriptions')),
			E('div', { 'class': 'cbi-map-descr' },
				_('Manage local sing-box JSON files and remote sing-box JSON subscription links. Every profile is validated with sing-box check before activation or hot-reload.')),

			E('div', { 'style': 'margin-bottom:12px;' }, [
				E('button', {
					'class': 'cbi-button cbi-button-positive',
					'click': function() { self.openProfileModal('local', null); }
				}, _('Upload / Create Local JSON')),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-action',
					'click': function() { self.openProfileModal('subscription', null); }
				}, _('Add JSON Subscription')),
				' ',
				E('button', {
					'class': 'cbi-button cbi-button-apply',
					'click': function() { self.handleUpdateSub('__all__', _('All Subscriptions')); }
				}, _('Update All Subscriptions'))
			]),

			E('div', { 'class': 'cbi-section' }, [
				E('table', { 'class': 'table cbi-section-table' }, [
					E('tr', { 'class': 'tr table-titles' }, [
						E('th', { 'class': 'th left' }, _('Name')),
						E('th', { 'class': 'th left' }, _('Type')),
						E('th', { 'class': 'th left' }, _('Detected Modes')),
						E('th', { 'class': 'th left' }, _('Size / Updated')),
						E('th', { 'class': 'th center' }, _('Status')),
						E('th', { 'class': 'th right' }, _('Actions'))
					]),
					E('tbody', { 'id': 'wrtbox-profiles-tbody' })
				])
			])
		]);

		setTimeout(function() {
			self.renderTable(profiles);
		}, 0);

		return viewNode;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
