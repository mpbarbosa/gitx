import {mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {jest} from '@jest/globals';
import {syncCdnFile} from '../scripts/sync-cdn-files.mjs';

describe('syncCdnFile', () => {
	it('falls back to a later base URL when the first source fails', async () => {
		const tempRoot = await mkdtemp(join(tmpdir(), 'gitx-sync-cdn-'));
		const fetchImpl = jest
			.fn<typeof fetch>()
			.mockRejectedValueOnce(new TypeError('fetch failed'))
			.mockResolvedValueOnce(
				new Response('export const value = 1;\n', {
					status: 200,
					headers: {'content-type': 'application/javascript'}
				})
			);

		const result = await syncCdnFile({
			relativePath: 'dist/example.js',
			baseUrls: ['https://cdn.example.test/pkg', 'https://raw.example.test/pkg'],
			targetRoot: tempRoot,
			fetchImpl,
			retryCount: 1
		});

		await expect(readFile(join(tempRoot, 'dist/example.js'), 'utf8')).resolves.toBe(
			'export const value = 1;\n'
		);
		expect(result.usedExistingFile).toBe(false);
		expect(result.sourceUrl).toBe(
			'https://raw.example.test/pkg/dist/example.js'
		);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it('keeps an existing file when all download attempts fail', async () => {
		const tempRoot = await mkdtemp(join(tmpdir(), 'gitx-sync-cdn-'));
		const relativePath = 'dist/example.js';
		const targetPath = join(tempRoot, relativePath);
		const fetchImpl = jest
			.fn<typeof fetch>()
			.mockRejectedValue(new TypeError('fetch failed'));

		await mkdir(join(tempRoot, 'dist'), {recursive: true});
		await writeFile(targetPath, 'cached output\n', 'utf8');

		const result = await syncCdnFile({
			relativePath,
			baseUrls: ['https://cdn.example.test/pkg'],
			targetRoot: tempRoot,
			fetchImpl,
			retryCount: 2,
			retryDelayMs: 1
		});

		await expect(readFile(targetPath, 'utf8')).resolves.toBe('cached output\n');
		expect(result.usedExistingFile).toBe(true);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});
});
