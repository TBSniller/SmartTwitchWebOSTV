const {createHash} = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..', '..');
const releaseSourceDir = path.join(root, 'release');
const bridgeSource = path.join(root, 'webos', 'bridge', 'webosCompatBridge.js');
const defaultOutputRoot = path.join(root, '.tmp', 'hosted-release-artifact');
const defaultChannel = 'release';
const mainScriptRegex = /<script\b(?=[^>]*\bsrc\s*=\s*['"][^'"]*githubio\/js\/main\.js(?:\?[^'"]*)?['"])[^>]*>\s*<\/script>/i;
const anyBridgeTagRegex = /<script\b(?=[^>]*\bsrc\s*=\s*['"][^'"]*webos(?:Hosted|Compat)Bridge\.js(?:\?[^'"]*)?['"])[^>]*>\s*<\/script>\s*/gi;
const bridgeTagGlobalRegex = /<script\b(?=[^>]*\bsrc\s*=\s*['"][^'"]*githubio\/js\/webosCompatBridge\.js(?:\?[^'"]*)?['"])[^>]*>\s*<\/script>/gi;
const bridgeTagSingleRegex = /<script\b(?=[^>]*\bsrc\s*=\s*['"][^'"]*githubio\/js\/webosCompatBridge\.js(?:\?[^'"]*)?['"])[^>]*>\s*<\/script>/i;
const validChannelRegex = /^[A-Za-z0-9._-]+$/;

function parseArgs(argv) {
    let outputRoot = defaultOutputRoot;
    let channel = defaultChannel;

    for (let index = 0; index < argv.length; index += 1) {
        const arg = argv[index];
        if (arg === '--help' || arg === '-h') {
            console.log('Usage: node tools/upstream/prepareHostedRelease.js [--out-dir <dir>] [--channel <name>]');
            process.exit(0);
        }

        if (arg === '--out-dir') {
            const next = argv[index + 1];
            if (!next) {
                throw new Error('Missing value for --out-dir');
            }
            outputRoot = resolveOutputRoot(next);
            index += 1;
            continue;
        }

        if (arg.indexOf('--out-dir=') === 0) {
            outputRoot = resolveOutputRoot(arg.slice('--out-dir='.length));
            continue;
        }

        if (arg === '--channel') {
            const next = argv[index + 1];
            if (!next) {
                throw new Error('Missing value for --channel');
            }
            channel = resolveChannel(next);
            index += 1;
            continue;
        }

        if (arg.indexOf('--channel=') === 0) {
            channel = resolveChannel(arg.slice('--channel='.length));
            continue;
        }

        throw new Error('Unknown argument: ' + arg);
    }

    return {outputRoot, channel};
}

function resolveOutputRoot(value) {
    if (!value) {
        throw new Error('Invalid output directory argument');
    }
    if (path.isAbsolute(value)) {
        return value;
    }
    return path.resolve(root, value);
}

function resolveChannel(value) {
    if (!value || !validChannelRegex.test(value)) {
        throw new Error('Invalid channel value: ' + value);
    }
    return value;
}

function ensureSourceInputs() {
    const releaseIndexPath = path.join(releaseSourceDir, 'index.html');
    if (!fs.existsSync(releaseSourceDir)) {
        throw new Error('Missing tracked release directory: ' + releaseSourceDir);
    }
    if (!fs.existsSync(releaseIndexPath)) {
        throw new Error('Missing tracked release index: ' + releaseIndexPath);
    }
    if (!fs.existsSync(bridgeSource)) {
        throw new Error('Missing bridge source: ' + bridgeSource);
    }
}

function replaceRequired(content, pattern, replacement, label) {
    const next = content.replace(pattern, replacement);
    if (next === content) {
        throw new Error('Failed to patch staged bridge for channel: missing ' + label);
    }
    return next;
}

function adaptBridgeForChannel(stagedBridgePath, channel) {
    if (channel !== 'dev') {
        return;
    }

    let bridge = fs.readFileSync(stagedBridgePath, 'utf8');
    bridge = replaceRequired(
        bridge,
        /var\s+FORK_RELEASE_URL\s*=\s*FORK_BASE_URL\s*\+\s*'\/release\/index\.html';/,
        "var FORK_RELEASE_URL = FORK_BASE_URL + '/dev/index.html';",
        'FORK_RELEASE_URL'
    );
    bridge = replaceRequired(
        bridge,
        /var\s+FORK_VERSION_URL\s*=\s*FORK_BASE_URL\s*\+\s*'\/release\/githubio\/version\/version\.json';/,
        "var FORK_VERSION_URL = FORK_BASE_URL + '/dev/githubio/version/version.json';",
        'FORK_VERSION_URL'
    );
    bridge = replaceRequired(
        bridge,
        /var\s+markers\s*=\s*\['\/release\/',\s*'\/hosted\/',\s*'\/webos\/app\/'\];/,
        "var markers = ['/dev/', '/hosted/', '/webos/app/'];",
        'normalizeReloadUrl markers'
    );
    fs.writeFileSync(stagedBridgePath, bridge);
}

// Inserted inside the upstream closure before mainstart. Keep this function ES5.
function bindIpkUpdates(ipk) {
    if (!ipk || !Array.isArray(version.changelog)) return;
    var about = Main_getElementById('dialog_about_text'), button = Main_getElementById('update_dialog_upbutton');
    if (!about || !button) return;
    var init = Main_checkVersion, enter = Main_UpdateDialogKeyEnter, key = Main_UpdateDialogKeyFun;
    var latest;
    version.changelog.unshift(ipk.change);

    function updateLabels() {
        if (ipk.notice) STR_UPDATE_AVAILABLE = ipk.notice;
        STR_UPDATE = ipk.action;
        STR_UPDATE_CHECK = ipk.known ? 'OK' : 'Retry';
        STR_UPDATE_LATEST = ipk.required ? latest : ipk.notice || latest;
        // About includes the Android version in a text node alongside other device details.
        for (var node = about.firstChild; node; node = node.nextSibling) {
            if (node.nodeType === 3) node.data = node.data.replace(/^(Apk: \S+|SmartTwitchWebOSTV · IPK \?)/, ipk.title);
        }
    }

    function checked() {
        var manual = Main_Ischecking;
        var notify = ipk.required && !Settings_value.update_background.defaultValue;
        Main_Ischecking = false;
        Main_HasUpdate = ipk.required;
        updateLabels();
        if (Main_isUpdateDialogVisible()) {
            if (notify) Main_WarnUpdate(false, true);
            else Main_UpdateDialogTitle();
            Main_UpdateDialogSetTitle();
        } else if (!manual && notify) {
            var busy = Main_isAboutDialogVisible() || Main_isScene2DocVisible() ||
                document.querySelector('#scene1 > .screens[id*="dialog"]:not(.hide):not(#dialog_loading)');
            // skipShowUpdateDialog suppresses the popup only. Keep the badge in both modes.
            if (busy) Main_update_show_toast = true;
            Main_WarnUpdate(false, !!busy);
        }
    }

    // Initialize About immediately. A manual check must not reset the app clock.
    Main_checkVersion = function (skip) {
        init(true);
        latest = STR_UPDATE_LATEST;
        updateLabels();
        if (!skip && !Settings_value.update_background.defaultValue) ipk.check(checked);
    };
    Main_CheckUpdate = function (manual) {
        if (manual) ipk.check(checked);
    };
    Main_UpdateDialogKeyFun = function (event) {
        if (event.keyCode === KEY_ENTER && event.repeat) return event.stopPropagation();
        key(event);
    };
    Main_UpdateDialogKeyEnter = function () {
        if (Main_UpdateCursor || Main_isAboutDialogVisible() || !ipk.known) return enter();
        if (ipk.required) return ipk.open();
        Main_HideUpdateDialog();
    };
    // Upstream only registers pointer clicks in browser mode.
    button.onclick = function () {
        if (!Main_isUpdateDialogVisible()) return;
        Main_UpdateCursor = 0;
        Main_UpdateDialogSet();
        Main_UpdateDialogKeyEnter();
    };
    ipk.showWarning = Main_PlayMainShowWarning;
}

function prepareHostedApp(stagedChannelDir, html) {
    const dir = path.join(stagedChannelDir, 'githubio/js');
    const raw = path.join(dir, 'main_uncompressed.js');
    const bundle = path.join(dir, 'main.js');
    const source = fs.existsSync(raw) ? fs.readFileSync(raw, 'utf8') : '';
    const anchor = /\broot\.smartTwitchTV\s*=\s*smartTwitchTV\s*;/g;
    const adapter = bindIpkUpdates.toString();
    const names = new Set(['version', ...adapter.match(/\b(?:Main|Settings|KEY)_\w+/g)]);
    const missing = [...names].find(name => (source.match(new RegExp('\\b(?:function|var)\\s+' + name + '\\b', 'g')) || []).length !== 1);
    const hasDialog = html.includes('id="dialog_about_text"') && html.includes('id="update_dialog_upbutton"');
    if ((source.match(anchor) || []).length !== 1 || missing || !hasDialog || !source.includes('version.changelog')) {
        console.warn('::warning::IPK notifications disabled. Unexpected upstream ' + (missing || 'update interface') + '. Keeping original main.js.');
    } else {
        let code = source.replace(anchor, match => '(' + adapter + ')(root.Android && root.Android.webOSIPK);\n' + match);
        // Older Pages workflows build both channels without installing dependencies.
        let uglify;
        try { uglify = require('uglify-js'); } catch (error) {
            if (error.code !== 'MODULE_NOT_FOUND') throw error;
        }
        if (uglify) {
            const result = uglify.minify(code, {compress: {arrows: false}, mangle: {toplevel: true, eval: true}});
            if (result.error) throw result.error;
            code = result.code;
        }
        fs.writeFileSync(bundle, code);
    }
    return createHash('sha256').update(fs.readFileSync(bundle)).digest('hex').slice(0, 12);
}

function buildArtifact(outputRoot, channel) {
    const stagedChannelDir = path.join(outputRoot, channel);
    const stagedBridgePath = path.join(stagedChannelDir, 'githubio', 'js', 'webosCompatBridge.js');
    const stagedIndexPath = path.join(stagedChannelDir, 'index.html');

    fs.rmSync(stagedChannelDir, {recursive: true, force: true});
    fs.mkdirSync(outputRoot, {recursive: true});
    fs.cpSync(releaseSourceDir, stagedChannelDir, {recursive: true});
    fs.mkdirSync(path.dirname(stagedBridgePath), {recursive: true});
    fs.copyFileSync(bridgeSource, stagedBridgePath);
    adaptBridgeForChannel(stagedBridgePath, channel);

    let html = fs.readFileSync(stagedIndexPath, 'utf8');
    html = html.replace(anyBridgeTagRegex, '');

    if (!mainScriptRegex.test(html)) {
        throw new Error('Cannot find main.js script tag in staged ' + channel + '/index.html');
    }
    const bundleId = prepareHostedApp(stagedChannelDir, html);
    // The Android compatibility version lives inside the upstream bundle's private scope.
    const version = JSON.parse(fs.readFileSync(path.join(stagedChannelDir, 'githubio/version/version.json'), 'utf8'));
    const androidVersion = version.VersionBase + '.' + version.publishVersionCode;
    if (!/^\d+\.\d+\.\d+$/.test(androidVersion)) throw new Error('Invalid upstream Android version');
    // The IPK minimum can change independently of the upstream WebTag.
    const bridgeId = createHash('sha256').update(fs.readFileSync(stagedBridgePath)).digest('hex').slice(0, 12);
    const bridgeTag = `<script id="sttv_bridge" data-android-version="${androidVersion}" src="githubio/js/webosCompatBridge.js?v=${bridgeId}"></script>`;
    html = html.replace(mainScriptRegex, tag => bridgeTag + tag.replace(/main\.js(?:\?[^'"]*)?/, 'main.js?v=' + bundleId));
    fs.writeFileSync(stagedIndexPath, html);

    return {
        channel,
        stagedChannelDir,
        stagedBridgePath,
        stagedIndexPath
    };
}

function validateArtifact(paths) {
    if (!fs.existsSync(paths.stagedBridgePath)) {
        throw new Error('Staged bridge file missing: ' + paths.stagedBridgePath);
    }

    const html = fs.readFileSync(paths.stagedIndexPath, 'utf8');
    const bridgeMatches = html.match(bridgeTagGlobalRegex) || [];
    const bridgePosition = html.search(bridgeTagSingleRegex);
    const mainPosition = html.search(mainScriptRegex);

    if (bridgeMatches.length !== 1) {
        throw new Error('Expected exactly one staged bridge script tag, found ' + bridgeMatches.length);
    }
    if (mainPosition < 0) {
        throw new Error('Cannot find staged main.js script tag');
    }
    if (bridgePosition < 0 || bridgePosition >= mainPosition) {
        throw new Error('Staged bridge script tag is missing or not before main.js');
    }
}

function main() {
    const args = parseArgs(process.argv.slice(2));
    ensureSourceInputs();
    const staged = buildArtifact(args.outputRoot, args.channel);
    validateArtifact(staged);
    console.log('Prepared hosted release artifact at: ' + path.join(args.outputRoot, staged.channel));
}

main();

