/**
 * Synchronizes the pinned pajussara_tui_comp CDN build into the local vendor mirror.
 */
import {syncCdnMirror} from './sync-cdn-files.mjs';

const pajussaraRef = 'v1.4.0';
const pajussaraBaseUrls = [
	`https://cdn.jsdelivr.net/gh/mpbarbosa/pajussara_tui_comp@${pajussaraRef}`,
	`https://raw.githubusercontent.com/mpbarbosa/pajussara_tui_comp/${pajussaraRef}`
];

const mirroredFiles = [
	'dist/src/DirectoryTextBrowser.js',
	'dist/src/DirectoryTextBrowser.d.ts',
	'dist/src/DirectoryTextBrowserWithStatusBar.js',
	'dist/src/DirectoryTextBrowserWithStatusBar.d.ts',
	'dist/src/ErrorDetailPanel.js',
	'dist/src/ErrorDetailPanel.d.ts',
	'dist/src/DirectoryPanel.js',
	'dist/src/DirectoryPanel.d.ts',
	'dist/src/TextListPanel.js',
	'dist/src/TextListPanel.d.ts',
	'dist/src/ListPanel.js',
	'dist/src/ListPanel.d.ts',
	'dist/src/StatusBar.js',
	'dist/src/StatusBar.d.ts',
	'dist/src/Chronometer.js',
	'dist/src/Chronometer.d.ts',
	'dist/src/status_chronometer.js',
	'dist/src/status_chronometer.d.ts',
	'dist/src/status_badge.js',
	'dist/src/status_badge.d.ts',
	'dist/src/types.js',
	'dist/src/types.d.ts',
	'dist/src/helpers/index.js',
	'dist/src/helpers/index.d.ts',
	'dist/src/helpers/panel.js',
	'dist/src/helpers/panel.d.ts',
	'dist/src/helpers/reusable.js',
	'dist/src/helpers/reusable.d.ts',
	'dist/src/helpers/status.js',
	'dist/src/helpers/status.d.ts'
];

try {
	await syncCdnMirror({
		mirrorName: 'pajussara_tui_comp',
		baseUrls: pajussaraBaseUrls,
		mirroredFiles,
		targetRoot: 'vendor/pajussara_tui_comp'
	});
} catch (error) {
	console.error('Failed to sync pajussara_tui_comp files:', error);
	process.exit(1);
}
