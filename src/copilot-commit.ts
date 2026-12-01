/**
 * Helpers for generating git commit messages from staged changes via the
 * mirrored olinda Copilot client.
 */
import {execFile} from 'node:child_process';
import {
	APIError,
	AuthenticationError,
	CopilotClient,
	createSystemMessage,
	createUserMessage
} from './olinda-cdn.js';

const maxPromptDiffLength = 12_000;
const copilotTokenEnvironmentVariables = [
	'COPILOT_GITHUB_TOKEN',
	'GITHUB_COPILOT_TOKEN',
	'COPILOT_TOKEN'
] as const satisfies readonly (keyof NodeJS.ProcessEnv)[];

function getConfiguredEnvironmentValue(
	environment: NodeJS.ProcessEnv,
	key: keyof NodeJS.ProcessEnv
): string | null {
	const value = environment[key];

	if (typeof value !== 'string') {
		return null;
	}

	const trimmedValue = value.trim();
	return trimmedValue.length > 0 ? trimmedValue : null;
}

/**
 * Resolves the first available Copilot token from the supported environment
 * variables.
 *
 * @param environment - Environment map to inspect.
 * @returns The first configured token, or `null` when none are set.
 */
export function resolveCopilotToken(
	environment: NodeJS.ProcessEnv = process.env
): string | null {
	for (const variableName of copilotTokenEnvironmentVariables) {
		const token = getConfiguredEnvironmentValue(environment, variableName);
		if (token) {
			return token;
		}
	}

	return null;
}

function getApiErrorStatusCode(error: APIError): number | undefined {
	const apiErrorWithStatusCode = error as APIError & {
		readonly status?: number;
		readonly statusCode?: number;
	};

	return apiErrorWithStatusCode.statusCode ?? apiErrorWithStatusCode.status;
}

/**
 * Trims a model response down to a single commit-subject line.
 *
 * @param responseText - Raw model output.
 * @returns A normalized single-line commit subject.
 */
export function normalizeCommitMessage(responseText: string): string {
	const firstNonEmptyLine =
		responseText
			.split(/\r?\n/)
			.map((line) => line.trim())
			.find((line) => line.length > 0) ?? '';

	return firstNonEmptyLine.replace(/^["'`]+|["'`]+$/g, '').trim();
}

function buildMissingCopilotTokenMessage(): string {
	return 'Missing Copilot access token. Set COPILOT_GITHUB_TOKEN, GITHUB_COPILOT_TOKEN, or COPILOT_TOKEN, or sign in with `copilot login`. The Copilot CLI fallback can also use GH_TOKEN or GITHUB_TOKEN from its environment.';
}

function buildForbiddenCopilotTokenMessage(): string {
	return 'Copilot access forbidden: provide a GitHub account with an active Copilot entitlement or an explicit Copilot access token. gitx can use `copilot login` or GH_TOKEN/GITHUB_TOKEN through the Copilot CLI fallback, but plain GitHub tokens are not sent directly to the completions API.';
}

function isCopilotCliAuthenticationIssue(message: string): boolean {
	const normalizedMessage = message.toLowerCase();

	return (
		normalizedMessage.includes('copilot login') ||
		normalizedMessage.includes('authenticate with copilot') ||
		normalizedMessage.includes('authentication required') ||
		normalizedMessage.includes('not authenticated') ||
		normalizedMessage.includes('not logged in') ||
		normalizedMessage.includes('http 401') ||
		normalizedMessage.includes('no oauth token')
	);
}

function isCopilotCliForbiddenIssue(message: string): boolean {
	const normalizedMessage = message.toLowerCase();

	return (
		normalizedMessage.includes('http 403') ||
		normalizedMessage.includes('forbidden')
	);
}

/**
 * Builds the user prompt sent to Copilot for commit-message generation.
 *
 * @param stagedDiff - The staged patch content.
 * @returns A prompt asking for a one-line commit subject only.
 */
export function buildCommitMessagePrompt(stagedDiff: string): string {
	const trimmedDiff = stagedDiff.trim();
	const truncatedDiff =
		trimmedDiff.length > maxPromptDiffLength
			? `${trimmedDiff.slice(0, maxPromptDiffLength)}\n\n[diff truncated]`
			: trimmedDiff;

	return [
		'Write a single-line git commit subject for these staged changes.',
		'Return only the commit message text.',
		'Do not use Markdown, bullets, quotes, or code fences.',
		'Keep it concise and specific.',
		'',
		'Staged diff:',
		truncatedDiff
	].join('\n');
}

/**
 * Executes a Git command in the selected repository.
 *
 * @param args - Arguments passed to `git`.
 * @param cwd - Repository working directory.
 * @returns Command stdout.
 */
function execCommand(
	command: string,
	args: readonly string[],
	cwd: string
): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			command,
			[...args],
			{cwd, encoding: 'utf8'},
			(error, stdout, stderr) => {
				if (error) {
					const message = stderr.trim() || stdout.trim() || error.message;
					reject(new Error(message));
					return;
				}

				resolve(stdout);
			}
		);
	});
}

function execGit(args: readonly string[], cwd: string): Promise<string> {
	return execCommand('git', args, cwd);
}

/**
 * Loads the current staged diff for the selected repository.
 *
 * @param directoryPath - Repository working directory.
 * @returns The staged patch text.
 */
async function getStagedDiff(directoryPath: string): Promise<string> {
	return execGit(
		['diff', '--cached', '--no-ext-diff', '--unified=0', '--no-color'],
		directoryPath
	);
}

async function generateCommitMessageWithCopilotCli(
	directoryPath: string,
	stagedDiff: string
): Promise<string> {
	try {
		return await execCommand(
			'copilot',
			[
				'-p',
				buildCommitMessagePrompt(stagedDiff),
				'-s',
				'--allow-all-tools',
				'--no-custom-instructions',
				'--add-dir',
				directoryPath
			],
			directoryPath
		);
	} catch (error) {
		const message = error instanceof Error ? error.message : '';

		if (isCopilotCliAuthenticationIssue(message)) {
			throw new Error(buildMissingCopilotTokenMessage(), {cause: error});
		}

		if (isCopilotCliForbiddenIssue(message)) {
			throw new Error(buildForbiddenCopilotTokenMessage(), {cause: error});
		}

		if (message.toLowerCase().includes('spawn copilot enoent')) {
			throw new Error(
				'Unable to run the Copilot CLI: `copilot` command not found.',
				{
					cause: error
				}
			);
		}

		throw error instanceof Error
			? new Error(
					`Unable to generate a commit draft with the Copilot CLI: ${error.message}`,
					{
						cause: error
					}
				)
			: new Error('Unable to generate a commit draft with the Copilot CLI.');
	}
}

/**
 * Generates a commit subject from the current staged changes.
 *
 * @param directoryPath - Repository working directory.
 * @param environment - Environment map used for token lookup.
 * @returns A normalized single-line commit subject.
 */
export async function generateCommitMessageFromStagedChanges(
	directoryPath: string,
	environment: NodeJS.ProcessEnv = process.env
): Promise<string> {
	const stagedDiff = await getStagedDiff(directoryPath);

	if (stagedDiff.trim().length === 0) {
		throw new Error('No staged changes to commit.');
	}

	const configuredToken = resolveCopilotToken(environment);

	if (!configuredToken) {
		const normalizedCommitMessage = normalizeCommitMessage(
			await generateCommitMessageWithCopilotCli(directoryPath, stagedDiff)
		);

		if (normalizedCommitMessage.length === 0) {
			throw new Error('Copilot returned an empty commit message.');
		}

		return normalizedCommitMessage;
	}

	const client = new CopilotClient({token: configuredToken});

	try {
		const response = await client.complete([
			createSystemMessage(
				'You write concise, accurate one-line git commit subjects.'
			),
			createUserMessage(buildCommitMessagePrompt(stagedDiff))
		]);
		const content = response.choices[0]?.message.content ?? '';
		const normalizedCommitMessage = normalizeCommitMessage(content);

		if (normalizedCommitMessage.length === 0) {
			throw new Error('Copilot returned an empty commit message.');
		}

		return normalizedCommitMessage;
	} catch (error) {
		if (error instanceof AuthenticationError) {
			throw new Error(
				'Copilot authentication failed: invalid or expired token.',
				{cause: error}
			);
		}

		if (error instanceof APIError) {
			if (getApiErrorStatusCode(error) === 403) {
				throw new Error(buildForbiddenCopilotTokenMessage(), {cause: error});
			}

			throw new Error(`Copilot request failed: ${error.message}`, {
				cause: error
			});
		}

		throw error instanceof Error
			? error
			: new Error('Copilot failed to generate a commit message.');
	}
}
