/**
 * Synchronizes the pinned olinda_copilot_sdk.ts CDN build into the local vendor
 * mirror.
 */
import {syncCdnMirror} from './sync-cdn-files.mjs';

const olindaRef = 'v0.5.3';
const olindaBaseUrls = [
	`https://cdn.jsdelivr.net/gh/mpbarbosa/olinda_copilot_sdk.ts@${olindaRef}`,
	`https://raw.githubusercontent.com/mpbarbosa/olinda_copilot_sdk.ts/${olindaRef}`
];

const mirroredFiles = [
	'dist/esm/core/completions_client.js',
	'dist/esm/core/errors.js',
	'dist/esm/utils/messages.js',
	'dist/esm/utils/stream.js',
	'dist/esm/types/core/auth.d.ts',
	'dist/esm/types/core/completions_client.d.ts',
	'dist/esm/types/core/errors.d.ts',
	'dist/esm/types/core/types.d.ts',
	'dist/esm/types/utils/messages.d.ts',
	'dist/esm/types/utils/stream.d.ts'
];

try {
	await syncCdnMirror({
		mirrorName: 'olinda_copilot_sdk.ts',
		baseUrls: olindaBaseUrls,
		mirroredFiles,
		targetRoot: 'vendor/olinda_copilot_sdk.ts'
	});
} catch (error) {
	console.error('Failed to sync olinda_copilot_sdk.ts files:', error);
	process.exit(1);
}
