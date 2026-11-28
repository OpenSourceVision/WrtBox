#!/usr/bin/ucode
'use strict';

let fs = require('fs');
let uci = require('uci');

const PROFILES_DIR = '/etc/wrtbox/profiles';
const ACTIVE_CONF = '/etc/wrtbox/active.json';
const BACKUP_CONF = '/etc/wrtbox/active.json.bak';
const TASK_LOG = '/tmp/log/wrtbox-tasks.log';

function shellQuote(s) {
	return "'" + replace(s || '', "'", "'\\''") + "'";
}

function logTask(msg) {
	system(['mkdir', '-p', '/tmp/log']);
	let st = fs.stat(TASK_LOG);
	if (st && st.size > 524288) {
		system(['/bin/sh', '-c', 'tail -n 300 ' + shellQuote(TASK_LOG) + ' > ' + shellQuote(TASK_LOG + '.tmp') + ' && mv -f ' + shellQuote(TASK_LOG + '.tmp') + ' ' + shellQuote(TASK_LOG)]);
	}
	let p = fs.popen('date "+%Y-%m-%d %H:%M:%S"', 'r');
	let now = p ? trim(p.read('all')) : '';
	if (p) p.close();
	let fp = fs.open(TASK_LOG, 'a');
	if (fp) {
		fp.write(sprintf('[%s] [sub] %s\n', now, msg));
		fp.close();
	}
}

function validId(id) {
	return type(id) == 'string' && match(id, /^[a-zA-Z0-9_-]{1,64}$/) != null;
}

function getMainOption(cursor, key, def) {
	let v = cursor.get('wrtbox', 'main', key);
	return (v !== null && v !== '') ? v : def;
}

function applyCdnUrl(url, cdnEnabled, cdnPrefix) {
	if (type(url) != 'string' || url == '') return url;
	if (cdnEnabled != '1' || !cdnPrefix) return url;
	if (index(url, cdnPrefix) == 0) return url;
	if (!match(url, /^https:\/\/(github\.com|raw\.githubusercontent\.com|gist\.githubusercontent\.com)\//)) {
		return url;
	}
	if (index(cdnPrefix, '%s') >= 0) {
		return replace(cdnPrefix, '%s', url);
	}
	if (substr(cdnPrefix, -1) == '/') {
		return cdnPrefix + url;
	}
	return cdnPrefix + '/' + url;
}

function inspectConfigObj(cfg) {
	let modes = [];
	let tunIfaces = [];
	let clashPort = null;
	let clashUiUrl = null;
	let ruleSets = 0;
	let outboundsCount = 0;

	if (type(cfg) != 'object') {
		return { modes: [], tun_interfaces: [], clash_port: null, rule_sets: 0, outbounds: 0 };
	}

	if (type(cfg.inbounds) == 'array') {
		for (let ib in cfg.inbounds) {
			if (type(ib) != 'object') continue;
			let t = ib.type || 'unknown';
			let desc = t;
			if (t == 'tun') {
				let iface = ib.interface_name || 'tun0';
				push(tunIfaces, iface);
				desc = sprintf('tun (%s)', iface);
			} else if (ib.listen_port) {
				desc = sprintf('%s (:%d)', t, int(ib.listen_port));
			}
			if (index(modes, desc) < 0) push(modes, desc);
		}
	}

	if (type(cfg.outbounds) == 'array') {
		outboundsCount = length(cfg.outbounds);
	}

	if (type(cfg.route) == 'object' && type(cfg.route.rule_set) == 'array') {
		ruleSets = length(cfg.route.rule_set);
	}

	if (type(cfg.experimental) == 'object' && type(cfg.experimental.clash_api) == 'object') {
		let ca = cfg.experimental.clash_api;
		if (ca.external_controller) {
			let m = match(ca.external_controller, /:(\d+)$/);
			if (m) clashPort = int(m[1]);
		}
		if (ca.external_ui_download_url) clashUiUrl = ca.external_ui_download_url;
	}

	return {
		modes: modes,
		tun_interfaces: tunIfaces,
		clash_port: clashPort,
		clash_ui_url: clashUiUrl,
		rule_sets: ruleSets,
		outbounds: outboundsCount
	};
}

function transformConfig(cfg, cursor) {
	let cdnEnabled = getMainOption(cursor, 'cdn_enabled', '1');
	let cdnUrl = getMainOption(cursor, 'cdn_url', 'https://gh-proxy.com/');
	let rewriteCdn = getMainOption(cursor, 'rewrite_github_cdn', '1');
	let autoClash = getMainOption(cursor, 'auto_clash_api', '0');
	let clashPort = int(getMainOption(cursor, 'clash_api_port', '9090'));
	let clashSecret = getMainOption(cursor, 'clash_api_secret', '');

	if (rewriteCdn == '1' && cdnEnabled == '1' && cdnUrl != '') {
		if (type(cfg.route) == 'object' && type(cfg.route.rule_set) == 'array') {
			for (let rs in cfg.route.rule_set) {
				if (type(rs) == 'object' && type(rs.url) == 'string') {
					rs.url = applyCdnUrl(rs.url, cdnEnabled, cdnUrl);
				}
			}
		}
		if (type(cfg.experimental) == 'object' && type(cfg.experimental.clash_api) == 'object') {
			let ca = cfg.experimental.clash_api;
			if (type(ca.external_ui_download_url) == 'string') {
				ca.external_ui_download_url = applyCdnUrl(ca.external_ui_download_url, cdnEnabled, cdnUrl);
			}
		}
		if (type(cfg.outbound_providers) == 'array') {
			for (let op in cfg.outbound_providers) {
				if (type(op) == 'object' && type(op.download_url) == 'string') {
					op.download_url = applyCdnUrl(op.download_url, cdnEnabled, cdnUrl);
				}
			}
		}
	}

	if (autoClash == '1') {
		if (type(cfg.experimental) != 'object') cfg.experimental = {};
		if (type(cfg.experimental.clash_api) != 'object') {
			cfg.experimental.clash_api = {
				external_controller: sprintf('0.0.0.0:%d', clashPort > 0 ? clashPort : 9090)
			};
			if (clashSecret != '') {
				cfg.experimental.clash_api.secret = clashSecret;
			}
		}
	}

	return cfg;
}

function checkWithCore(corePath, filePath) {
	let st = fs.stat(corePath);
	if (!st) {
		return { ok: true, skipped_core_check: true, note: 'Core binary not installed yet; JSON syntax verified only.' };
	}
	let cmd = shellQuote(corePath) + ' check -c ' + shellQuote(filePath) + ' 2>&1';
	let p = fs.popen(cmd, 'r');
	let out = p ? trim(p.read('all')) : '';
	let rc = p ? p.close() : 1;
	if (rc == 0) {
		return { ok: true, skipped_core_check: false };
	}
	return { ok: false, error: out != '' ? out : 'sing-box check failed' };
}

function isServiceRunning() {
	let p = fs.popen('ubus -S call service list \'{"name":"wrtbox"}\' 2>/dev/null', 'r');
	let out = p ? p.read('all') : '';
	if (p) p.close();
	return index(out, '"running":true') >= 0;
}

function prepareProfile(id) {
	if (!validId(id)) return { ok: false, error: 'Invalid profile ID' };
	let cursor = uci.cursor();
	let srcPath = sprintf('%s/%s.json', PROFILES_DIR, id);
	let raw = fs.readfile(srcPath);
	if (raw === null) {
		return { ok: false, error: 'Profile file not found: ' + srcPath };
	}

	let cfg;
	try {
		cfg = json(raw);
	} catch (e) {
		return { ok: false, error: 'Invalid JSON syntax: ' + e };
	}

	if (type(cfg) != 'object') {
		return { ok: false, error: 'Configuration root must be a JSON object' };
	}

	cfg = transformConfig(cfg, cursor);
	let summary = inspectConfigObj(cfg);

	let candidate = '/tmp/wrtbox_candidate.json';
	fs.writefile(candidate, sprintf('%.2J\n', cfg));

	let corePath = getMainOption(cursor, 'core_path', '/usr/libexec/wrtbox/sing-box');
	let chk = checkWithCore(corePath, candidate);
	if (!chk.ok) {
		fs.unlink(candidate);
		logTask(sprintf('Validation failed for profile "%s": %s', id, chk.error));
		return { ok: false, error: chk.error };
	}

	system(['mkdir', '-p', '/etc/wrtbox']);
	if (fs.stat(ACTIVE_CONF)) {
		system(['cp', '-f', ACTIVE_CONF, BACKUP_CONF]);
	}
	fs.writefile(ACTIVE_CONF, sprintf('%.2J\n', cfg));
	fs.unlink(candidate);

	cursor.set('wrtbox', 'main', 'active_profile', id);
	cursor.commit('wrtbox');

	logTask(sprintf('Prepared active configuration from profile "%s" (modes: %s)', id, join(', ', summary.modes)));
	return {
		ok: true,
		profile_id: id,
		summary: summary,
		skipped_core_check: chk.skipped_core_check
	};
}

function fetchSubscription(id) {
	if (!validId(id)) return { ok: false, error: 'Invalid profile ID' };
	let cursor = uci.cursor();
	let url = cursor.get('wrtbox', id, 'url');
	let name = cursor.get('wrtbox', id, 'name') || id;
	if (!url || !match(url, /^https?:\/\//)) {
		return { ok: false, error: 'Invalid or missing subscription URL' };
	}

	let cdnEnabled = getMainOption(cursor, 'cdn_enabled', '1');
	let cdnUrl = getMainOption(cursor, 'cdn_url', 'https://gh-proxy.com/');
	let cdnFallback = getMainOption(cursor, 'cdn_fallback', '1');
	let ua = getMainOption(cursor, 'sub_user_agent', 'sing-box');

	let fetchUrl = applyCdnUrl(url, cdnEnabled, cdnUrl);
	let tmpDl = sprintf('/tmp/wrtbox_sub_%s.json', id);

	logTask(sprintf('Updating subscription "%s" (%s)...', name, fetchUrl));

	let rc = system(['curl', '-fsSL', '--connect-timeout', '15', '--max-time', '60', '-A', ua, '-o', tmpDl, fetchUrl]);
	if (rc != 0 && cdnFallback == '1' && fetchUrl != url) {
		logTask(sprintf('CDN fetch failed for "%s", trying direct URL...', name));
		rc = system(['curl', '-fsSL', '--connect-timeout', '15', '--max-time', '60', '-A', ua, '-o', tmpDl, url]);
	}

	if (rc != 0) {
		fs.unlink(tmpDl);
		let msg = sprintf('Failed to download subscription "%s" (curl exit %d)', name, rc);
		logTask('ERROR: ' + msg);
		return { ok: false, error: msg };
	}

	let raw = fs.readfile(tmpDl);
	fs.unlink(tmpDl);
	if (raw === null || trim(raw) == '') {
		return { ok: false, error: 'Downloaded subscription is empty' };
	}

	let parsed;
	try {
		parsed = json(raw);
	} catch (e) {
		let msg = sprintf('Subscription "%s" is not valid sing-box JSON: %s', name, e);
		logTask('ERROR: ' + msg);
		return { ok: false, error: msg };
	}

	if (type(parsed) != 'object' || (type(parsed.outbounds) != 'array' && type(parsed.inbounds) != 'array')) {
		let msg = sprintf('Subscription "%s" JSON does not look like a sing-box configuration (missing inbounds/outbounds)', name);
		logTask('ERROR: ' + msg);
		return { ok: false, error: msg };
	}

	let corePath = getMainOption(cursor, 'core_path', '/usr/libexec/wrtbox/sing-box');
	let tmpCheck = sprintf('/tmp/wrtbox_sub_chk_%s.json', id);
	let transformed = transformConfig(json(raw), cursor);
	fs.writefile(tmpCheck, sprintf('%.2J\n', transformed));
	let chk = checkWithCore(corePath, tmpCheck);
	fs.unlink(tmpCheck);

	if (!chk.ok) {
		let msg = sprintf('Subscription "%s" failed sing-box check: %s', name, chk.error);
		logTask('ERROR: ' + msg);
		return { ok: false, error: msg };
	}

	system(['mkdir', '-p', PROFILES_DIR]);
	let destPath = sprintf('%s/%s.json', PROFILES_DIR, id);
	fs.writefile(destPath, raw);

	let p = fs.popen('date "+%Y-%m-%d %H:%M:%S"', 'r');
	let now = p ? trim(p.read('all')) : '';
	if (p) p.close();
	cursor.set('wrtbox', id, 'updated_at', now);
	cursor.commit('wrtbox');

	let activeId = cursor.get('wrtbox', 'main', 'active_profile');
	let reloaded = false;
	if (activeId == id) {
		let prep = prepareProfile(id);
		if (!prep.ok) return prep;
		if (isServiceRunning()) {
			system(['/etc/init.d/wrtbox', 'reload']);
			reloaded = true;
			logTask(sprintf('Hot-reloaded service with updated subscription "%s"', name));
		}
	}

	let summary = inspectConfigObj(parsed);
	logTask(sprintf('Subscription "%s" updated successfully', name));
	return { ok: true, profile_id: id, updated_at: now, reloaded: reloaded, summary: summary };
}

function fetchAllSubscriptions() {
	let cursor = uci.cursor();
	let ids = [];
	cursor.foreach('wrtbox', 'profile', (s) => {
		if (s.type == 'subscription' && s.url) {
			push(ids, s['.name']);
		}
	});

	let results = [];
	let okCount = 0;
	let failCount = 0;
	for (let id in ids) {
		let res = fetchSubscription(id);
		push(results, res);
		if (res.ok) okCount++;
		else failCount++;
	}

	return { ok: failCount == 0, total: length(ids), succeeded: okCount, failed: failCount, results: results };
}

let action = ARGV[0];

if (action == 'inspect') {
	let file = ARGV[1] || ACTIVE_CONF;
	let raw = fs.readfile(file);
	if (raw === null) {
		printf('%J\n', { ok: false, error: 'File not found' });
		exit(1);
	}
	try {
		let cfg = json(raw);
		printf('%J\n', { ok: true, summary: inspectConfigObj(cfg) });
	} catch (e) {
		printf('%J\n', { ok: false, error: 'Invalid JSON: ' + e });
		exit(1);
	}
} else if (action == 'prepare') {
	let res = prepareProfile(ARGV[1]);
	printf('%J\n', res);
	exit(res.ok ? 0 : 1);
} else if (action == 'fetch') {
	let res = fetchSubscription(ARGV[1]);
	printf('%J\n', res);
	exit(res.ok ? 0 : 1);
} else if (action == 'fetch_all') {
	let res = fetchAllSubscriptions();
	printf('%J\n', res);
	exit(res.ok ? 0 : 1);
} else {
	printf('%J\n', { ok: false, error: 'Usage: sub-manager.uc {inspect|prepare|fetch|fetch_all} [arg]' });
	exit(1);
}
