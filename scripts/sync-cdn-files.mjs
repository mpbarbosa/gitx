import {access, mkdir, writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

const defaultTimeoutMs = 15_000;
const defaultRetryCount = 3;
const defaultConcurrency = 4;
const defaultRetryDelayMs = 750;

/**
 * @param {string} filePath
 * @returns {Promise<boolean>}
 */
async function fileExists(filePath) {
	try {
		await access(filePath, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

/**
 * @param {unknown} error
 * @returns {string}
 */
function formatErrorMessage(error) {
	if (error instanceof Error) {
		return error.message;
	}

	return String(error);
}

/**
 * @param {{
 *   relativePath: string;
 *   baseUrls: string[];
 *   targetRoot: string;
 *   fetchImpl?: typeof fetch;
 *   timeoutMs?: number;
 *   retryCount?: number;
 *   retryDelayMs?: number;
 * }} options
 * @returns {Promise<{
 *   relativePath: string;
 *   targetPath: string;
 *   sourceUrl?: string;
 *   usedExistingFile: boolean;
 * }>}
 */
export async function syncCdnFile({
	relativePath,
	baseUrls,
	targetRoot,
	fetchImpl = fetch,
	timeoutMs = defaultTimeoutMs,
	retryCount = defaultRetryCount,
	retryDelayMs = defaultRetryDelayMs
}) {
	const targetPath = resolve(targetRoot, relativePath);
	const hadExistingFile = await fileExists(targetPath);
	const failures = [];

	for (let attempt = 1; attempt <= retryCount; attempt += 1) {
		for (const baseUrl of baseUrls) {
			const sourceUrl = `${baseUrl}/${relativePath}`;

			try {
				const response = await fetchImpl(sourceUrl, {
					signal: AbortSignal.timeout(timeoutMs)
				});

				if (!response.ok) {
					throw new Error(
						`Unable to download ${relativePath}: ${response.status} ${response.statusText}`
					);
				}

				await mkdir(dirname(targetPath), {recursive: true});
				await writeFile(targetPath, await response.text(), 'utf8');

				return {
					relativePath,
					targetPath,
					sourceUrl,
					usedExistingFile: false
				};
			} catch (error) {
				failures.push(`${sourceUrl} (${formatErrorMessage(error)})`);
			}
		}

		if (attempt < retryCount) {
			await delay(retryDelayMs * attempt);
		}
	}

	if (hadExistingFile) {
		return {
			relativePath,
			targetPath,
			usedExistingFile: true
		};
	}

	throw new Error(
		[
			`Failed to sync ${relativePath}.`,
			'Tried the following sources:',
			...failures.map((failure) => `- ${failure}`)
		].join('\n')
	);
}

/**
 * @template T
 * @param {T[]} items
 * @param {number} concurrency
 * @param {(item: T, index: number) => Promise<unknown>} mapper
 * @returns {Promise<PromiseSettledResult<unknown>[]>}
 */
async function mapWithConcurrency(items, concurrency, mapper) {
	const results = new Array(items.length);
	let nextIndex = 0;

	async function worker() {
		while (true) {
			const currentIndex = nextIndex;
			nextIndex += 1;

			if (currentIndex >= items.length) {
				return;
			}

			try {
				results[currentIndex] = {
					status: 'fulfilled',
					value: await mapper(items[currentIndex], currentIndex)
				};
			} catch (error) {
				results[currentIndex] = {
					status: 'rejected',
					reason: error
				};
			}
		}
	}

	await Promise.all(
		Array.from({length: Math.min(concurrency, items.length)}, () => worker())
	);

	return results;
}

/**
 * @param {{
 *   mirrorName: string;
 *   baseUrls: string[];
 *   mirroredFiles: string[];
 *   targetRoot: string;
 *   concurrency?: number;
 *   fetchImpl?: typeof fetch;
 *   timeoutMs?: number;
 *   retryCount?: number;
 *   retryDelayMs?: number;
 * }} options
 * @returns {Promise<void>}
 */
export async function syncCdnMirror({
	mirrorName,
	baseUrls,
	mirroredFiles,
	targetRoot,
	concurrency = defaultConcurrency,
	fetchImpl,
	timeoutMs,
	retryCount,
	retryDelayMs
}) {
	const results = await mapWithConcurrency(
		mirroredFiles,
		concurrency,
		(relativePath) =>
			syncCdnFile({
				relativePath,
				baseUrls,
				targetRoot,
				fetchImpl,
				timeoutMs,
				retryCount,
				retryDelayMs
			})
	);

	const failures = results.flatMap((result, index) =>
		result.status === 'rejected'
			? [{relativePath: mirroredFiles[index], error: result.reason}]
			: []
	);

	const fallbacks = results.flatMap((result) =>
		result.status === 'fulfilled' && result.value.usedExistingFile
			? [result.value.relativePath]
			: []
	);

	for (const fallbackPath of fallbacks) {
		console.warn(
			`Using existing ${mirrorName} mirror for ${fallbackPath} after download retries failed.`
		);
	}

	if (failures.length > 0) {
		for (const failure of failures) {
			console.error(`Failed to sync ${failure.relativePath}:`, failure.error);
		}

		throw new Error(`Failed to sync ${mirrorName} files.`);
	}
}
