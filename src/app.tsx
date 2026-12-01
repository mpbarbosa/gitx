/**
 * Main Ink application for browsing local repositories and running folder-scoped
 * Git commands.
 */
import {execFile} from 'node:child_process';
import {readdir} from 'node:fs/promises';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {Box, Text, useApp, useInput} from 'ink';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {generateCommitMessageFromStagedChanges} from './copilot-commit.js';
import {
	DirectoryTextBrowser,
	ErrorDetailPanel,
	StatusBar,
	TextListPanel
} from './pajussara-cdn.js';
import type {
	DirectoryTextBrowserPane,
	ErrorDetailPanelError,
	StatusBarHint,
	TextListItem
} from './pajussara-cdn.js';

const rootDirectory = '/home/mpb/Documents/GitHub';
const updateGitSubmodulesScriptPath = fileURLToPath(
	new URL('../scripts/update-git-submodules.sh', import.meta.url)
);
const gitSubmoduleSyncCommandLabel = 'update submodules';
const primaryStatusBarHints = [
	{key: 'q', label: 'Quit'},
	{key: 'Tab', label: 'Focus'},
	{key: '↑/↓ j/k', label: 'Move'},
	{key: 'PgUp/PgDn', label: 'Page'},
	{key: 'g', label: 'graph mode'},
	{key: 'a', label: 'git add'},
	{key: 'h', label: 'git help'},
	{key: 'c', label: 'git commit'},
	{key: 'r', label: 'git fetch --prune'},
	{key: 'u', label: 'update submodules'},
	{key: 's', label: 'git status'},
	{key: 'd', label: 'git diff'},
	{key: 'b', label: 'git branch'},
	{key: 'l', label: 'git log'},
	{key: 'p', label: 'git pull'},
	{key: 'x', label: 'git pull && git push'}
] as const;
type GitCommandStatus = 'idle' | 'loading' | 'done' | 'error';
type GitTextView = 'status' | 'diff' | 'branch' | 'log' | 'help';
type GitAddOptionId = 'all' | 'selected';
type GitGraphOptionId = 'classic' | 'tably';
type GitLogOptionId = 'default' | 'oneline';
type GitPullOptionId = 'default' | 'origin-main';
type GitSubmoduleUnpushedAction = 'push' | 'continue' | 'abort';
type TextEntriesCache = Record<string, TextListItem[]>;
type GitGraphEntriesCache = Record<string, TextListItem[]>;
type ExecCommandOutput = {stdout: string; stderr: string};
type ExecGitError = Error & {stdout?: string; stderr?: string};
const gitGraphClassicCommandArgs = [
	'log',
	'--graph',
	'--decorate',
	'--oneline',
	'--abbrev-commit',
	'--all',
	'--date-order',
	'-n',
	'200'
] as const;
const gitGraphTablePrettyFormat = '%x1f%h%x1f%cr%x1f%D%x1f%s';
const gitGraphTableCommandArgs = [
	'log',
	'--graph',
	'--decorate=short',
	'--abbrev-commit',
	'--all',
	'--date-order',
	'-n',
	'200',
	`--pretty=format:${gitGraphTablePrettyFormat}`
] as const;

/**
 * Formats a Git command for status-bar feedback.
 *
 * @param args - Git arguments that will be shown to the user.
 * @returns A human-readable command label.
 */
function formatGitCommandLabel(args: readonly string[]): string {
	return `git ${args.join(' ')}`;
}

/**
 * Normalizes exec output values to UTF-8 text.
 *
 * @param output - The value returned from the child-process callback.
 * @returns The output converted to a string.
 */
function toUtf8Text(output: string | Buffer): string {
	return typeof output === 'string' ? output : output.toString('utf8');
}

/**
 * Reads a best-effort error message from an unknown thrown value.
 *
 * @param error - The thrown value.
 * @param fallbackMessage - The message to use when no Error instance is available.
 * @returns The extracted error message.
 */
function getErrorMessage(error: unknown, fallbackMessage: string): string {
	return error instanceof Error ? error.message : fallbackMessage;
}

/**
 * Preserves stdout and stderr on child-process failures so callers can surface
 * command-specific diagnostics.
 *
 * @param error - The original child-process error.
 * @param stdout - Standard output captured from the command.
 * @param stderr - Standard error captured from the command.
 * @param fallbackMessage - The message to use when no Error instance is available.
 * @returns An Error enriched with command output.
 */
function createExecCommandError(
	error: unknown,
	stdout: string | Buffer,
	stderr: string | Buffer,
	fallbackMessage: string
): ExecGitError {
	const execError: ExecGitError =
		error instanceof Error
			? error
			: new Error(getErrorMessage(error, fallbackMessage));

	execError.stdout = toUtf8Text(stdout);
	execError.stderr = toUtf8Text(stderr);
	return execError;
}

/**
 * Preserves stdout and stderr on child-process failures so callers can surface
 * Git-specific diagnostics.
 *
 * @param error - The original child-process error.
 * @param stdout - Standard output captured from the command.
 * @param stderr - Standard error captured from the command.
 * @returns An Error enriched with command output.
 */
function createExecGitError(
	error: unknown,
	stdout: string | Buffer,
	stderr: string | Buffer
): ExecGitError {
	return createExecCommandError(
		error,
		stdout,
		stderr,
		'Unknown git command error'
	);
}

/**
 * Executes a command inside the selected repository.
 *
 * @param file - Executable or script to run.
 * @param args - Arguments passed to the executable.
 * @param cwd - Repository path used as the working directory.
 * @param fallbackMessage - The fallback error used when execution fails.
 * @returns The command stdout and stderr as UTF-8 text.
 */
function execCommandWithOutput(
	file: string,
	args: readonly string[],
	cwd: string,
	fallbackMessage: string
): Promise<ExecCommandOutput> {
	return new Promise((resolve, reject) => {
		execFile(
			file,
			[...args],
			{cwd, encoding: 'utf8'},
			(error, stdout, stderr) => {
				if (error) {
					reject(
						createExecCommandError(error, stdout, stderr, fallbackMessage)
					);
					return;
				}

				resolve({
					stdout: toUtf8Text(stdout),
					stderr: toUtf8Text(stderr)
				});
			}
		);
	});
}

/**
 * Executes a command inside the selected repository and returns stdout only.
 *
 * @param file - Executable or script to run.
 * @param args - Arguments passed to the executable.
 * @param cwd - Repository path used as the working directory.
 * @param fallbackMessage - The fallback error used when execution fails.
 * @returns The command stdout as UTF-8 text.
 */
function execCommand(
	file: string,
	args: readonly string[],
	cwd: string,
	fallbackMessage: string
): Promise<string> {
	return execCommandWithOutput(file, args, cwd, fallbackMessage).then(
		({stdout}) => stdout
	);
}

/**
 * Executes a Git command inside the selected repository.
 *
 * @param args - Arguments passed to the git executable.
 * @param cwd - Repository path used as the working directory.
 * @returns The command stdout as UTF-8 text.
 */
function execGit(args: readonly string[], cwd: string): Promise<string> {
	return execCommand('git', args, cwd, 'Unknown git command error');
}

/**
 * Executes the recursive submodule-sync script inside the selected repository.
 *
 * @param cwd - Repository path used as the working directory.
 * @param onUnpushedAction - The policy used when local submodule commits are ahead
 * of the remote.
 * @returns The command stdout as UTF-8 text.
 */
function execGitSubmoduleSyncScript(
	cwd: string,
	onUnpushedAction: GitSubmoduleUnpushedAction
): Promise<ExecCommandOutput> {
	return execCommandWithOutput(
		'bash',
		[updateGitSubmodulesScriptPath, '--on-unpushed', onUnpushedAction],
		cwd,
		'Unknown submodule sync command error'
	);
}

const gitLogOptions = {
	default: {
		id: 'default',
		args: [] as string[],
		label: 'no command options',
		titleSuffix: ''
	},
	oneline: {
		id: 'oneline',
		args: ['--oneline'],
		label: '--oneline',
		titleSuffix: ' --oneline'
	}
} as const satisfies Record<
	GitLogOptionId,
	{id: GitLogOptionId; args: string[]; label: string; titleSuffix: string}
>;
const gitPullOptions = {
	default: {
		id: 'default',
		args: ['pull'] as string[]
	},
	'origin-main': {
		id: 'origin-main',
		args: ['pull', 'origin', 'main'] as string[]
	}
} as const satisfies Record<GitPullOptionId, {id: GitPullOptionId; args: string[]}>;
const gitGraphOptions = {
	classic: {
		id: 'classic',
		label: 'classic graph',
		titleSuffix: '',
		args: gitGraphClassicCommandArgs
	},
	tably: {
		id: 'tably',
		label: 'tably graph',
		titleSuffix: ' · TABLY',
		args: gitGraphTableCommandArgs
	}
} as const satisfies Record<
	GitGraphOptionId,
	{
		id: GitGraphOptionId;
		label: string;
		titleSuffix: string;
		args: readonly string[];
	}
>;

type GitGraphTableLine = {
	graph: string;
	hash: string;
	relativeTime: string;
	references: string;
	subject: string;
	rawLine: string;
	isCommitLine: boolean;
};

/**
 * Parses a `git status --short --branch` line into a path accepted by `git add`.
 *
 * @param line - A single status entry line from the right pane.
 * @returns The selected path, or null when the line does not represent a file.
 */
function getGitAddPathFromStatusLine(line: string): string | null {
	if (line.startsWith('##')) {
		return null;
	}

	const statusPath = line.slice(3).trim();
	if (statusPath.length === 0) {
		return null;
	}

	const renameSeparator = ' -> ';
	const resolvedPath = statusPath.includes(renameSeparator)
		? statusPath.slice(statusPath.lastIndexOf(renameSeparator) + renameSeparator.length)
		: statusPath;

	if (
		resolvedPath.startsWith('"') &&
		resolvedPath.endsWith('"') &&
		resolvedPath.length >= 2
	) {
		try {
			return JSON.parse(resolvedPath) as string;
		} catch {
			return resolvedPath.slice(1, -1);
		}
	}

	return resolvedPath;
}

/**
 * Builds the temporary status-bar hints used while choosing a git log mode.
 *
 * @param selectedOptionId - The currently highlighted log option.
 * @returns The hints shown in the secondary status bar.
 */
function getGitLogOptionHints(
	selectedOptionId: GitLogOptionId
): StatusBarHint[] {
	return [
		{
			key: '1',
			label:
				selectedOptionId === 'default'
					? '> no command options'
					: 'no command options'
		},
		{
			key: '2',
			label: selectedOptionId === 'oneline' ? '> --oneline' : '--oneline'
		},
		{key: 'Enter', label: 'Run'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the temporary status-bar hints used while choosing a git pull command.
 *
 * @param selectedOptionId - The currently highlighted pull option.
 * @returns The hints shown in the secondary status bar.
 */
function getGitPullOptionHints(
	selectedOptionId: GitPullOptionId
): StatusBarHint[] {
	return [
		{
			key: '1',
			label: selectedOptionId === 'default' ? '> git pull' : 'git pull'
		},
		{
			key: '2',
			label:
				selectedOptionId === 'origin-main'
					? '> git pull origin main'
					: 'git pull origin main'
		},
		{key: 'Enter', label: 'Run'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the temporary status-bar hints used while choosing a git-add target.
 *
 * @param selectedOptionId - The currently highlighted add option.
 * @param selectedPath - The currently selected status entry path, when available.
 * @returns The hints shown in the secondary status bar.
 */
function getGitAddOptionHints(
	selectedOptionId: GitAddOptionId,
	selectedPath: string | null
): StatusBarHint[] {
	const selectedLabel = selectedPath === null ? 'git add [selected file]' : `git add ${selectedPath}`;

	return [
		{
			key: '1',
			label: selectedOptionId === 'all' ? '> git add .' : 'git add .'
		},
		{
			key: '2',
			label:
				selectedOptionId === 'selected'
					? `> ${selectedLabel}`
					: selectedLabel
		},
		{key: 'Enter', label: 'Run'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the temporary status-bar hints used while choosing a right-pane graph
 * variant.
 *
 * @param selectedOptionId - The currently highlighted graph option.
 * @returns The hints shown in the secondary status bar.
 */
function getGitGraphOptionHints(
	selectedOptionId: GitGraphOptionId
): StatusBarHint[] {
	return [
		{
			key: '1',
			label:
				selectedOptionId === 'classic' ? '> classic graph' : 'classic graph'
		},
		{
			key: '2',
			label: selectedOptionId === 'tably' ? '> tably graph' : 'tably graph'
		},
		{key: 'Enter', label: 'Apply'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the temporary status-bar hints used while choosing how the submodule
 * updater should handle local commits that are ahead of the remote branch.
 *
 * @param selectedAction - The currently highlighted unpushed-commit action.
 * @returns The hints shown in the secondary status bar.
 */
function getGitSubmoduleActionHints(
	selectedAction: GitSubmoduleUnpushedAction | null
): StatusBarHint[] {
	return [
		{
			key: '1',
			label: selectedAction === 'push' ? '> push first' : 'push first'
		},
		{
			key: '2',
			label:
				selectedAction === 'continue' ? '> continue anyway' : 'continue anyway'
		},
		{
			key: '3',
			label: selectedAction === 'abort' ? '> abort' : 'abort'
		},
		{key: 'Enter', label: 'Run'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the status-bar hints used while editing a `git help` invocation.
 *
 * @returns The hints shown beneath the inline help-args input box.
 */
function getGitHelpInputHints(): StatusBarHint[] {
	return [
		{key: 'Type', label: 'git help args'},
		{key: 'Enter', label: 'Run'},
		{key: 'Backspace', label: 'Delete'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Builds the status-bar hints used while editing a generated `git commit`
 * message.
 *
 * @returns The hints shown beneath the inline commit editor.
 */
function getGitCommitInputHints(): StatusBarHint[] {
	return [
		{key: 'Type', label: 'git commit message'},
		{key: 'Enter', label: 'Commit'},
		{key: 'Backspace', label: 'Delete'},
		{key: 'Esc', label: 'Cancel'}
	];
}

/**
 * Splits the inline git-help input value into argv-style arguments.
 *
 * @param input - Raw text typed into the git help input box.
 * @returns Whitespace-delimited help arguments.
 */
function parseGitHelpArgs(input: string): string[] {
	return input
		.trim()
		.split(/\s+/)
		.filter((part) => part.length > 0);
}

/**
 * Lists direct child directories beneath the root repository browser path.
 *
 * @param directoryPath - Parent directory to inspect.
 * @returns Sorted child directory paths.
 */
async function getChildDirectories(directoryPath: string): Promise<string[]> {
	const entries = await readdir(directoryPath, {withFileTypes: true});

	return entries
		.filter((entry) => entry.isDirectory())
		.map((entry) => join(directoryPath, entry.name))
		.sort((left, right) => left.localeCompare(right));
}

/**
 * Maps git status output to the text-list status badges used by the TUI.
 *
 * @param line - A single line from `git status --short --branch`.
 * @returns The UI status for the line.
 */
function getStatusFromLine(line: string): TextListItem['status'] {
	if (line.startsWith('##')) {
		return 'running';
	}

	if (line.startsWith('??')) {
		return 'pending';
	}

	if (line.trim().length === 0) {
		return 'pending';
	}

	return 'done';
}

/**
 * Extracts a user-facing command error message, preferring stderr when available.
 *
 * @param error - The command failure value.
 * @returns The most useful error text for the status bar or list.
 */
function getGitErrorMessage(error: unknown): string {
	if (
		typeof error === 'object' &&
		error !== null &&
		'stderr' in error &&
		(typeof error.stderr === 'string' || Buffer.isBuffer(error.stderr))
	) {
		const stderrMessage = error.stderr.toString().trim();
		if (stderrMessage.length > 0) {
			return stderrMessage;
		}
	}

	return getErrorMessage(error, 'Unknown git command error');
}

/**
 * Builds the structured error payload consumed by the pajussara error panel.
 *
 * @param stepName - User-facing label for the failed action.
 * @param message - User-facing error message.
 * @param error - Original error object, when available.
 * @returns The structured panel error state.
 */
function createCommandErrorDetail(
	stepName: string,
	message: string,
	error?: unknown
): ErrorDetailPanelError {
	const stepId =
		stepName
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'gitx-error';

	return {
		stepId,
		stepName,
		message,
		stack:
			error instanceof Error && typeof error.stack === 'string'
				? error.stack
				: null
	};
}

/**
 * Reads one captured stdio stream from an exec-style error object.
 *
 * @param error - The failed command error.
 * @param streamName - The stream to extract.
 * @returns The UTF-8 stream contents when available.
 */
function getExecErrorStream(
	error: unknown,
	streamName: 'stdout' | 'stderr'
): string {
	if (typeof error === 'object' && error !== null && streamName in error) {
		const streamValue = (error as Partial<Record<'stdout' | 'stderr', string | Buffer>>)[
			streamName
		];
		if (typeof streamValue === 'string' || Buffer.isBuffer(streamValue)) {
			return toUtf8Text(streamValue);
		}
	}

	return '';
}

/**
 * Combines stdout and stderr into a single user-facing output block.
 *
 * @param stdout - Captured standard output.
 * @param stderr - Captured standard error.
 * @param fallbackText - Text shown when neither stream contains output.
 * @returns The merged output text shown in the submodule output panel.
 */
function formatCommandOutputText(
	stdout: string,
	stderr: string,
	fallbackText: string
): string {
	const stdoutText = stdout.trimEnd();
	const stderrText = stderr.trimEnd();
	const outputSections = [stdoutText, stderrText].filter(
		(section) => section.length > 0
	);

	return outputSections.length > 0 ? outputSections.join('\n') : fallbackText;
}

/**
 * Prepares output lines for the bordered submodule panel, keeping the newest
 * lines visible when the script emits more text than the panel can show.
 *
 * @param outputText - The combined script output text.
 * @param maxLines - The maximum number of lines to render.
 * @returns The visible output lines for the panel.
 */
function getOutputPanelLines(outputText: string, maxLines: number): string[] {
	const lines = outputText.split('\n').map((line) => (line.length === 0 ? ' ' : line));
	if (lines.length <= maxLines) {
		return lines;
	}

	return ['…', ...lines.slice(-(maxLines - 1))];
}

/**
 * Truncates cell content for the table-style graph view while keeping columns
 * aligned inside the fixed-width panel.
 *
 * @param value - Raw cell text.
 * @param width - The maximum cell width.
 * @returns The truncated cell value.
 */
function truncateGraphCell(value: string, width: number): string {
	if (value.length <= width) {
		return value;
	}

	if (width <= 1) {
		return value.slice(0, width);
	}

	return `${value.slice(0, width - 1)}…`;
}

/**
 * Pads a graph-table cell to a fixed width.
 *
 * @param value - Raw cell text.
 * @param width - The target width.
 * @param align - Horizontal alignment for the padded value.
 * @returns The padded table cell.
 */
function formatGraphCell(
	value: string,
	width: number,
	align: 'start' | 'end' = 'start'
): string {
	const normalizedValue = truncateGraphCell(value, width);
	return align === 'end'
		? normalizedValue.padStart(width)
		: normalizedValue.padEnd(width);
}

/**
 * Parses one line from the table-style graph command.
 *
 * @param line - Raw git output line.
 * @returns The parsed graph data used to build a tabular panel row.
 */
function parseGitGraphTableLine(line: string): GitGraphTableLine {
	const [graph, hash = '', relativeTime = '', references = '', subject = ''] =
		line.split('\x1f');

	return {
		graph,
		hash,
		relativeTime,
		references,
		subject,
		rawLine: line,
		isCommitLine: line.includes('\x1f')
	};
}

/**
 * Formats pretty `git log --graph` output into a `tably`-style table while
 * preserving graph-only continuation lines.
 *
 * @param directoryPath - Repository path used for stable item ids.
 * @param output - Raw git output.
 * @returns Text-list entries for the table-style graph pane.
 */
function formatGitGraphTableEntries(
	directoryPath: string,
	output: string
): TextListItem[] {
	const parsedLines = output
		.split('\n')
		.map((line) => line.trimEnd())
		.filter((line) => line.length > 0)
		.map(parseGitGraphTableLine);

	if (parsedLines.length === 0) {
		return [];
	}

	const graphWidth = Math.max(
		5,
		...parsedLines.map((line) => truncateGraphCell(line.graph, line.graph.length).length)
	);
	const timeWidth = 12;
	const refsWidth = 18;
	const hashWidth = 7;
	const headerLine = [
		formatGraphCell('WHEN', timeWidth, 'end'),
		formatGraphCell('REF', refsWidth),
		formatGraphCell('GRAPH', graphWidth),
		formatGraphCell('HASH', hashWidth),
		'MESSAGE'
	].join(' ');

	return [
		{
			id: `${directoryPath}:git-graph:header`,
			text: headerLine,
			status: 'pending'
		},
		...parsedLines.map((line, index) => ({
			id: `${directoryPath}:git-graph:${index}`,
			text: [
				formatGraphCell(line.relativeTime, timeWidth, 'end'),
				formatGraphCell(line.references, refsWidth),
				formatGraphCell(line.graph, graphWidth),
				formatGraphCell(line.hash, hashWidth),
				line.subject
			]
				.join(' ')
				.trimEnd(),
			status: getGitGraphStatusFromLine(line.rawLine)
		}))
	];
}

/**
 * Returns the text entries shown for `git status --short --branch`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @returns Text-list entries for the status pane.
 */
async function getGitStatusEntries(
	directoryPath: string | null
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(
			['status', '--short', '--branch'],
			directoryPath
		);
		const lines = output
			.split('\n')
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0);

		if (lines.length === 0) {
			return [
				{
					id: `${directoryPath}:clean`,
					text: 'Working tree clean.',
					status: 'done'
				}
			];
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-status:${index}`,
			text: line,
			status: getStatusFromLine(line)
		}));
	} catch (error) {
		const message = getGitErrorMessage(error);

		if (message.includes('not a git repository')) {
			return [
				{
					id: `${directoryPath}:not-a-git-repo`,
					text: 'Info: This folder is not a Git repository.',
					status: 'pending'
				}
			];
		}

		return [
			{
				id: `${directoryPath}:error`,
				text: `git status failed: ${message}`,
				status: 'error'
			}
		];
	}
}

/**
 * Maps git-branch output to the text-list status badges used by the TUI.
 *
 * @param line - A single line from `git branch`.
 * @returns The UI status for the line.
 */
function getBranchStatusFromLine(line: string): TextListItem['status'] {
	if (line.startsWith('*')) {
		return 'running';
	}

	if (line.trim().length === 0) {
		return 'pending';
	}

	return 'done';
}

/**
 * Returns the text entries shown for `git branch`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @returns Text-list entries for the branch pane.
 */
async function getGitBranchEntries(
	directoryPath: string | null
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(['branch'], directoryPath);
		const lines = output
			.split('\n')
			.map((line) => line.trimEnd())
			.filter((line) => line.length > 0);

		if (lines.length === 0) {
			return [
				{
					id: `${directoryPath}:no-branches`,
					text: 'No local branches.',
					status: 'pending'
				}
			];
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-branch:${index}`,
			text: line,
			status: getBranchStatusFromLine(line)
		}));
	} catch (error) {
		const message = getGitErrorMessage(error);

		if (message.toLowerCase().includes('not a git repository')) {
			return [
				{
					id: `${directoryPath}:not-a-git-repo-branch`,
					text: 'Info: This folder is not a Git repository.',
					status: 'pending'
				}
			];
		}

		return [
			{
				id: `${directoryPath}:branch-error`,
				text: `git branch failed: ${message}`,
				status: 'error'
			}
		];
	}
}

/**
 * Maps git-diff output to the text-list status badges used by the TUI.
 *
 * @param line - A single line from `git diff`.
 * @returns The UI status for the line.
 */
function getDiffStatusFromLine(line: string): TextListItem['status'] {
	if (
		line.startsWith('diff --git') ||
		line.startsWith('index ') ||
		line.startsWith('--- ') ||
		line.startsWith('+++ ')
	) {
		return 'running';
	}

	if (line.startsWith('@@')) {
		return 'pending';
	}

	if (line.startsWith('+') && !line.startsWith('+++ ')) {
		return 'done';
	}

	if (line.startsWith('-') && !line.startsWith('--- ')) {
		return 'error';
	}

	return 'pending';
}

/**
 * Returns the text entries shown for `git diff`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @returns Text-list entries for the diff pane.
 */
async function getGitDiffEntries(
	directoryPath: string | null
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(['diff'], directoryPath);
		const lines = output.split('\n').map((line) => line.trimEnd());

		if (lines.every((line) => line.length === 0)) {
			return [
				{
					id: `${directoryPath}:clean-diff`,
					text: 'No unstaged changes.',
					status: 'done'
				}
			];
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-diff:${index}`,
			text: line.length === 0 ? ' ' : line,
			status: getDiffStatusFromLine(line)
		}));
	} catch (error) {
		const message = getGitErrorMessage(error);

		if (message.toLowerCase().includes('not a git repository')) {
			return [
				{
					id: `${directoryPath}:not-a-git-repo-diff`,
					text: 'Info: This folder is not a Git repository.',
					status: 'pending'
				}
			];
		}

		return [
			{
				id: `${directoryPath}:diff-error`,
				text: `git diff failed: ${message}`,
				status: 'error'
			}
		];
	}
}

/**
 * Maps git-log output to the text-list status badges used by the TUI.
 *
 * @param line - A single line from `git log`.
 * @returns The UI status for the line.
 */
function getLogStatusFromLine(line: string): TextListItem['status'] {
	if (line.startsWith('commit ')) {
		return 'running';
	}

	if (line.startsWith('Author:') || line.startsWith('Date:')) {
		return 'pending';
	}

	if (line.trim().length === 0) {
		return 'pending';
	}

	return 'done';
}

/**
 * Maps pretty `git log --graph` output to the text-list status badges used by
 * the graph panel.
 *
 * @param line - A single line from the branch graph output.
 * @returns The UI status for the line.
 */
function getGitGraphStatusFromLine(line: string): TextListItem['status'] {
	if (line.includes('HEAD ->') || line.trimStart().startsWith('*')) {
		return 'running';
	}

	if (/^[|/\\_ ]+$/.test(line.trimEnd())) {
		return 'pending';
	}

	if (
		line.includes('|') ||
		line.includes('/') ||
		line.includes('\\') ||
		line.includes('_')
	) {
		return 'pending';
	}

	return 'done';
}

/**
 * Returns the text entries shown for `git log`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @param logArgs - Additional args passed to `git log`.
 * @returns Text-list entries for the log pane.
 */
async function getGitLogEntries(
	directoryPath: string | null,
	logArgs: readonly string[] = []
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(['log', ...logArgs], directoryPath);
		const lines = output.split('\n').map((line) => line.trimEnd());

		if (lines.every((line) => line.length === 0)) {
			return [
				{
					id: `${directoryPath}:empty-log`,
					text: 'No commits found.',
					status: 'pending'
				}
			];
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-log:${index}`,
			text: line.length === 0 ? ' ' : line,
			status: getLogStatusFromLine(line)
		}));
	} catch (error) {
		const message = getGitErrorMessage(error);

		if (message.toLowerCase().includes('not a git repository')) {
			return [
				{
					id: `${directoryPath}:not-a-git-repo-log`,
					text: 'Info: This folder is not a Git repository.',
					status: 'pending'
				}
			];
		}

		return [
			{
				id: `${directoryPath}:log-error`,
				text: `git log failed: ${message}`,
				status: 'error'
			}
		];
	}
}

/**
 * Returns the text entries shown for the dedicated branch-graph panel.
 *
 * The command follows the common Stack Overflow recommendation for pretty
 * branch graphs: `git log --graph --decorate --oneline --abbrev-commit --all`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @returns Text-list entries for the branch-graph pane.
 */
async function getGitGraphEntries(
	directoryPath: string | null,
	graphOptionId: GitGraphOptionId = 'classic'
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(gitGraphOptions[graphOptionId].args, directoryPath);
		const lines = output.split('\n').map((line) => line.trimEnd());

		if (lines.every((line) => line.length === 0)) {
			return [
				{
					id: `${directoryPath}:empty-graph`,
					text: 'No commits found to graph.',
					status: 'pending'
				}
			];
		}

		if (graphOptionId === 'tably') {
			return formatGitGraphTableEntries(directoryPath, output);
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-graph:${index}`,
			text: line.length === 0 ? ' ' : line,
			status: getGitGraphStatusFromLine(line)
		}));
	} catch (error) {
		const message = getGitErrorMessage(error);

		if (message.toLowerCase().includes('not a git repository')) {
			return [
				{
					id: `${directoryPath}:not-a-git-repo-graph`,
					text: 'Info: This folder is not a Git repository.',
					status: 'pending'
				}
			];
		}

		return [
			{
				id: `${directoryPath}:graph-error`,
				text: `git graph failed: ${message}`,
				status: 'error'
			}
		];
	}
}

/**
 * Returns the text entries shown for `git help`.
 *
 * @param directoryPath - Repository path used as the git working directory.
 * @param helpInput - User-provided arguments appended to `git help`.
 * @returns Text-list entries for the help pane.
 */
async function getGitHelpEntries(
	directoryPath: string | null,
	helpInput: string
): Promise<TextListItem[]> {
	if (!directoryPath) {
		return [];
	}

	try {
		const output = await execGit(
			['help', ...parseGitHelpArgs(helpInput)],
			directoryPath
		);
		const lines = output.split('\n').map((line) => line.trimEnd());

		if (lines.every((line) => line.length === 0)) {
			return [
				{
					id: `${directoryPath}:empty-help`,
					text: 'git help returned no lines for this folder.',
					status: 'pending'
				}
			];
		}

		return lines.map((line, index) => ({
			id: `${directoryPath}:git-help:${index}`,
			text: line.length === 0 ? ' ' : line,
			status: line.trim().length === 0 ? 'pending' : 'done'
		}));
	} catch (error) {
		return [
			{
				id: `${directoryPath}:help-error`,
				text: `git help failed: ${getGitErrorMessage(error)}`,
				status: 'error'
			}
		];
	}
}

/**
 * Chooses the correct text-entry loader for the active right-pane mode.
 *
 * @param textView - The current right-pane mode.
 * @param directoryPath - Repository path used as the git working directory.
 * @param logArgs - Additional `git log` args for the log view.
 * @param helpInput - User-provided `git help` args for the help view.
 * @returns The text entries for the current view.
 */
async function getTextEntriesForView(
	textView: GitTextView,
	directoryPath: string | null,
	logArgs: readonly string[] = [],
	helpInput = ''
): Promise<TextListItem[]> {
	switch (textView) {
		case 'diff':
			return getGitDiffEntries(directoryPath);
		case 'branch':
			return getGitBranchEntries(directoryPath);
		case 'log':
			return getGitLogEntries(directoryPath, logArgs);
		case 'help':
			return getGitHelpEntries(directoryPath, helpInput);
		case 'status':
			return getGitStatusEntries(directoryPath);
	}
}

/**
 * Produces the temporary loading label shown while a pane refresh is in flight.
 *
 * @param textView - The current right-pane mode.
 * @param titleSuffix - The active log-mode suffix, when applicable.
 * @param helpInput - The active `git help` args, when applicable.
 * @returns The loading message shown in the text pane.
 */
function getTextLoadingLabel(
	textView: GitTextView,
	titleSuffix: string,
	helpInput = ''
): string {
	switch (textView) {
		case 'diff':
			return 'Loading git diff...';
		case 'branch':
			return 'Loading git branch...';
		case 'log':
			return `Loading git log${titleSuffix}...`;
		case 'help':
			return `Loading git help${helpInput.length > 0 ? ` ${helpInput}` : ''}...`;
		case 'status':
			return 'Loading git status...';
	}
}

/**
 * Internal helper exports used by the Jest suite to cover pure formatting,
 * status-mapping, and Git-output transformation logic without rendering Ink.
 */
export const appTestUtils = {
	formatGitCommandLabel,
	toUtf8Text,
	getErrorMessage,
	createExecCommandError,
	createExecGitError,
	getExecErrorStream,
	formatCommandOutputText,
	getOutputPanelLines,
	getGitAddPathFromStatusLine,
	getGitAddOptionHints,
	getGitGraphOptionHints,
	getGitLogOptionHints,
	getGitSubmoduleActionHints,
	getChildDirectories,
	getStatusFromLine,
	getGitErrorMessage,
	getGitStatusEntries,
	getBranchStatusFromLine,
	getDiffStatusFromLine,
	getGitDiffEntries,
	getGitBranchEntries,
	getLogStatusFromLine,
	getGitGraphStatusFromLine,
	getGitLogEntries,
	getGitGraphEntries,
	formatGitGraphTableEntries,
	getGitHelpInputHints,
	getGitCommitInputHints,
	parseGitHelpArgs,
	getGitHelpEntries,
	getTextEntriesForView,
	getTextLoadingLabel
} as const;

/**
 * Renders the gitx TUI and coordinates repository selection, cached text views,
 * and long-running Git command feedback.
 *
 * @returns The Ink application tree.
 */
export function App() {
	const {exit} = useApp();
	const [selectedDirectoryPath, setSelectedDirectoryPath] = useState<
		string | null
	>(null);
	const [selectedTextItemId, setSelectedTextItemId] = useState<string | null>(
		null
	);
	const [activeTextView, setActiveTextView] = useState<GitTextView>('status');
	const [focusedPane, setFocusedPane] =
		useState<DirectoryTextBrowserPane>('directories');
	const [gitCommandStatus, setGitCommandStatus] =
		useState<GitCommandStatus>('idle');
	const [gitCommandLabel, setGitCommandLabel] = useState<string | null>(null);
	const [gitCommandErrorMessage, setGitCommandErrorMessage] = useState<
		string | null
	>(null);
	const [gitCommandErrorDetail, setGitCommandErrorDetail] =
		useState<ErrorDetailPanelError | null>(null);
	const [directoryRefreshVersion, setDirectoryRefreshVersion] = useState(0);
	const [selectedGitAddOptionId, setSelectedGitAddOptionId] =
		useState<GitAddOptionId>('all');
	const [isGitAddHintBarOpen, setIsGitAddHintBarOpen] = useState(false);
	const [activeGitGraphOptionId, setActiveGitGraphOptionId] =
		useState<GitGraphOptionId>('classic');
	const [selectedGitGraphOptionId, setSelectedGitGraphOptionId] =
		useState<GitGraphOptionId>('classic');
	const [isGitGraphHintBarOpen, setIsGitGraphHintBarOpen] = useState(false);
	const [activeGitLogOptionId, setActiveGitLogOptionId] =
		useState<GitLogOptionId>('default');
	const [selectedGitLogOptionId, setSelectedGitLogOptionId] =
		useState<GitLogOptionId>('default');
	const [isGitLogHintBarOpen, setIsGitLogHintBarOpen] = useState(false);
	const [selectedGitPullOptionId, setSelectedGitPullOptionId] =
		useState<GitPullOptionId>('default');
	const [isGitPullHintBarOpen, setIsGitPullHintBarOpen] = useState(false);
	const [
		selectedGitSubmoduleUnpushedAction,
		setSelectedGitSubmoduleUnpushedAction
	] = useState<GitSubmoduleUnpushedAction | null>(null);
	const [isGitSubmoduleHintBarOpen, setIsGitSubmoduleHintBarOpen] =
		useState(false);
	const [activeGitHelpInput, setActiveGitHelpInput] = useState('');
	const [draftGitHelpInput, setDraftGitHelpInput] = useState('');
	const [isGitHelpInputOpen, setIsGitHelpInputOpen] = useState(false);
	const [draftGitCommitMessage, setDraftGitCommitMessage] = useState('');
	const [isGitCommitInputOpen, setIsGitCommitInputOpen] = useState(false);
	const [gitSubmoduleOutput, setGitSubmoduleOutput] = useState<string | null>(
		null
	);
	const [textItems, setTextItems] = useState<TextListItem[]>([]);
	const [gitGraphItems, setGitGraphItems] = useState<TextListItem[]>([]);
	const [textEntriesCache, setTextEntriesCache] = useState<TextEntriesCache>(
		{}
	);
	const [gitGraphEntriesCache, setGitGraphEntriesCache] =
		useState<GitGraphEntriesCache>({});
	const isGitSubmoduleOutputPanelOpen = gitSubmoduleOutput !== null;
	const submoduleOutputPanelHeight = isGitSubmoduleOutputPanelOpen ? 8 : 0;
	const errorDetailPanelHeight =
		gitCommandErrorDetail === null
			? 0
			: Math.min(
					24,
					6 + (gitCommandErrorDetail.stack?.split('\n').length ?? 0)
				);
	const baseSecondaryPanelHeight =
		isGitHelpInputOpen ||
		isGitCommitInputOpen ||
		isGitSubmoduleHintBarOpen ||
		isGitAddHintBarOpen
			? 6
			: isGitGraphHintBarOpen || isGitLogHintBarOpen || isGitPullHintBarOpen
				? 3
				: 0;
	const secondaryPanelHeight =
		baseSecondaryPanelHeight +
		submoduleOutputPanelHeight +
		errorDetailPanelHeight;
	const browserWidth = Math.max(61, (process.stdout.columns ?? 100) - 4);
	const browserHeight = Math.max(
		10,
		(process.stdout.rows ?? 30) - (13 + secondaryPanelHeight)
	);
	const browserPanelGap = 1;
	const minDirectoryPanelWidth = 18;
	const minTextBrowserPanelWidth = 18;
	const minMainBrowserWidth = 36;
	const minGitGraphPanelWidth = 24;
	const preferredGitGraphPanelWidth = Math.floor(browserWidth * 0.4);
	const gitGraphPanelWidth = Math.min(
		Math.max(minGitGraphPanelWidth, preferredGitGraphPanelWidth),
		browserWidth - browserPanelGap - minMainBrowserWidth
	);
	const mainBrowserWidth =
		browserWidth - browserPanelGap - gitGraphPanelWidth;
	const preferredDirectoryPanelWidth = Math.floor(browserWidth * 0.26);
	const directoryPanelWidth = Math.min(
		Math.max(minDirectoryPanelWidth, preferredDirectoryPanelWidth),
		mainBrowserWidth - browserPanelGap - minTextBrowserPanelWidth
	);
	const textPageSize = Math.max(1, browserHeight - 2);
	const activeGitGraphOption = gitGraphOptions[activeGitGraphOptionId];
	const activeGitLogOption = gitLogOptions[activeGitLogOptionId];
	const textEntriesCacheKey = useMemo(
		() =>
			selectedDirectoryPath
				? [
						selectedDirectoryPath,
						activeTextView,
						activeGitLogOptionId,
						activeGitHelpInput,
						String(directoryRefreshVersion)
					].join('::')
				: null,
		[
			activeGitHelpInput,
			activeGitLogOptionId,
			activeTextView,
			directoryRefreshVersion,
			selectedDirectoryPath
		]
	);
	const cachedTextItems =
		textEntriesCacheKey === null
			? undefined
			: textEntriesCache[textEntriesCacheKey];
	const gitGraphEntriesCacheKey = useMemo(
		() =>
			selectedDirectoryPath
				? [
						selectedDirectoryPath,
						activeGitGraphOptionId,
						String(directoryRefreshVersion)
					].join('::')
				: null,
		[activeGitGraphOptionId, directoryRefreshVersion, selectedDirectoryPath]
	);
	const cachedGitGraphItems =
		gitGraphEntriesCacheKey === null
			? undefined
			: gitGraphEntriesCache[gitGraphEntriesCacheKey];
	const textLoadingLabel = useMemo(
		() =>
			getTextLoadingLabel(
				activeTextView,
				activeGitLogOption.titleSuffix,
				activeGitHelpInput
			),
		[activeGitHelpInput, activeGitLogOption.titleSuffix, activeTextView]
	);
	const visibleGitSubmoduleOutputLines = useMemo(
		() =>
			gitSubmoduleOutput === null ? [] : getOutputPanelLines(gitSubmoduleOutput, 5),
		[gitSubmoduleOutput]
	);

	useEffect(() => {
		let isDisposed = false;

		void getChildDirectories(rootDirectory)
			.then((childDirectories) => {
				if (isDisposed) {
					return;
				}

				setGitCommandErrorMessage(null);
				setGitCommandErrorDetail(null);
				setSelectedDirectoryPath(
					(currentDirectoryPath) =>
						currentDirectoryPath ?? childDirectories[0] ?? null
				);
			})
			.catch((error) => {
				if (isDisposed) {
					return;
				}

				const message = `Failed to load directories: ${getErrorMessage(error, 'Unknown directory read error')}`;
				setGitCommandErrorMessage(message);
				setGitCommandErrorDetail(
					createCommandErrorDetail('load directories', message, error)
				);
			});

		return () => {
			isDisposed = true;
		};
	}, []);

	useEffect(() => {
		if (!selectedDirectoryPath || !textEntriesCacheKey) {
			setTextItems([]);
			return;
		}

		if (cachedTextItems) {
			setTextItems(cachedTextItems);
			return;
		}

		let isDisposed = false;
		setTextItems([
			{
				id: `${textEntriesCacheKey}:loading`,
				text: textLoadingLabel,
				status: 'running'
			}
		]);

		void getTextEntriesForView(
			activeTextView,
			selectedDirectoryPath,
			activeGitLogOption.args,
			activeGitHelpInput
		).then((nextTextItems) => {
			if (isDisposed) {
				return;
			}

			setTextEntriesCache((currentCache) => ({
				...currentCache,
				[textEntriesCacheKey]: nextTextItems
			}));
			setTextItems(nextTextItems);
		});

		return () => {
			isDisposed = true;
		};
	}, [
		activeGitHelpInput,
		activeGitLogOption.args,
		activeTextView,
		cachedTextItems,
		selectedDirectoryPath,
		textEntriesCacheKey,
		textLoadingLabel
	]);

	useEffect(() => {
		if (!selectedDirectoryPath || !gitGraphEntriesCacheKey) {
			setGitGraphItems([]);
			return;
		}

		if (cachedGitGraphItems) {
			setGitGraphItems(cachedGitGraphItems);
			return;
		}

		let isDisposed = false;
		setGitGraphItems([
			{
				id: `${gitGraphEntriesCacheKey}:loading`,
				text: `Loading ${activeGitGraphOption.label}...`,
				status: 'running'
			}
		]);

		void getGitGraphEntries(
			selectedDirectoryPath,
			activeGitGraphOptionId
		).then((nextGitGraphItems) => {
			if (isDisposed) {
				return;
			}

			setGitGraphEntriesCache((currentCache) => ({
				...currentCache,
				[gitGraphEntriesCacheKey]: nextGitGraphItems
			}));
			setGitGraphItems(nextGitGraphItems);
		});

		return () => {
			isDisposed = true;
		};
	}, [
		activeGitGraphOption.label,
		activeGitGraphOptionId,
		cachedGitGraphItems,
		gitGraphEntriesCacheKey,
		selectedDirectoryPath
	]);

	const selectedTextItem =
		textItems.find((item) => item.id === selectedTextItemId) ?? null;
	const effectiveSelectedTextItem = selectedTextItem ?? textItems[0] ?? null;
	const selectedGitAddPath = useMemo(
		() =>
			activeTextView === 'status' && effectiveSelectedTextItem
				? getGitAddPathFromStatusLine(effectiveSelectedTextItem.text)
				: null,
		[activeTextView, effectiveSelectedTextItem]
	);
	const getSelectedTextIndex = useCallback(() => {
		if (textItems.length === 0) {
			return -1;
		}

		if (selectedTextItemId === null) {
			return 0;
		}

		const selectedIndex = textItems.findIndex(
			(item) => item.id === selectedTextItemId
		);
		return selectedIndex >= 0 ? selectedIndex : 0;
	}, [selectedTextItemId, textItems]);
	const selectTextItemAtIndex = useCallback(
		(nextIndex: number) => {
			if (textItems.length === 0) {
				setSelectedTextItemId(null);
				return;
			}

			const boundedIndex = Math.max(
				0,
				Math.min(nextIndex, textItems.length - 1)
			);
			setSelectedTextItemId(textItems[boundedIndex]?.id ?? null);
		},
		[textItems]
	);
	const moveTextSelection = useCallback(
		(delta: number) => {
			const currentIndex = getSelectedTextIndex();
			if (currentIndex < 0) {
				return;
			}

			selectTextItemAtIndex(currentIndex + delta);
		},
		[getSelectedTextIndex, selectTextItemAtIndex]
	);
	const getTextItems = useCallback(
		(directoryPath: string | null) =>
			directoryPath === selectedDirectoryPath ? textItems : [],
		[selectedDirectoryPath, textItems]
	);
	const handleSelectDirectory = useCallback((directoryPath: string | null) => {
		setSelectedDirectoryPath(directoryPath);
		setSelectedTextItemId(null);
		setFocusedPane('directories');
		setGitCommandStatus('idle');
		setGitCommandLabel(null);
		setGitCommandErrorMessage(null);
		setGitCommandErrorDetail(null);
		setIsGitAddHintBarOpen(false);
		setSelectedGitAddOptionId('all');
		setIsGitGraphHintBarOpen(false);
		setSelectedGitGraphOptionId(activeGitGraphOptionId);
		setIsGitLogHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setSelectedGitPullOptionId('default');
		setIsGitSubmoduleHintBarOpen(false);
		setSelectedGitSubmoduleUnpushedAction(null);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setDraftGitCommitMessage('');
		setGitSubmoduleOutput(null);
	}, [activeGitGraphOptionId]);
	const showTextView = useCallback(
		(nextTextView: GitTextView) => {
			if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
				return;
			}

			setActiveTextView(nextTextView);
			setSelectedTextItemId(null);
			setFocusedPane('text');
			setGitCommandStatus('idle');
			setGitCommandLabel(null);
			setGitCommandErrorMessage(null);
			setGitCommandErrorDetail(null);
			setIsGitAddHintBarOpen(false);
			setSelectedGitAddOptionId('all');
			setIsGitGraphHintBarOpen(false);
			setSelectedGitGraphOptionId(activeGitGraphOptionId);
			setDirectoryRefreshVersion((currentVersion) => currentVersion + 1);
			setIsGitLogHintBarOpen(false);
			setIsGitPullHintBarOpen(false);
			setSelectedGitPullOptionId('default');
			setIsGitSubmoduleHintBarOpen(false);
			setSelectedGitSubmoduleUnpushedAction(null);
			setIsGitHelpInputOpen(false);
			setIsGitCommitInputOpen(false);
			setDraftGitCommitMessage('');
			setGitSubmoduleOutput(null);
		},
		[activeGitGraphOptionId, gitCommandStatus, selectedDirectoryPath]
	);
	const runCommand = useCallback(
		async (commandLabel: string, runner: () => Promise<string>) => {
			if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
				return;
			}

			setGitCommandStatus('loading');
			setGitCommandLabel(commandLabel);
			setGitCommandErrorMessage(null);
			setGitCommandErrorDetail(null);

			try {
				await runner();
				setGitCommandStatus('done');
			} catch (error) {
				const message = getGitErrorMessage(error);
				setGitCommandStatus('error');
				setGitCommandErrorMessage(message);
				setGitCommandErrorDetail(
					createCommandErrorDetail(commandLabel, message, error)
				);
			} finally {
				setDirectoryRefreshVersion((currentVersion) => currentVersion + 1);
			}
		},
		[gitCommandStatus, selectedDirectoryPath]
	);
	const runGitCommand = useCallback(
		async (args: string[]) => {
			if (!selectedDirectoryPath) {
				return;
			}

			await runCommand(formatGitCommandLabel(args), async () =>
				execGit(args, selectedDirectoryPath)
			);
		},
		[runCommand, selectedDirectoryPath]
	);
	const handleGitAdd = useCallback(async () => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setSelectedGitAddOptionId('all');
		setIsGitGraphHintBarOpen(false);
		setIsGitLogHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitSubmoduleHintBarOpen(false);
		setSelectedGitSubmoduleUnpushedAction(null);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setIsGitAddHintBarOpen(true);
	}, [gitCommandStatus, selectedDirectoryPath]);
	const handleGitGraphMode = useCallback(() => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setSelectedGitGraphOptionId(activeGitGraphOptionId);
		setIsGitAddHintBarOpen(false);
		setIsGitLogHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitSubmoduleHintBarOpen(false);
		setSelectedGitSubmoduleUnpushedAction(null);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setIsGitGraphHintBarOpen(true);
	}, [activeGitGraphOptionId, gitCommandStatus, selectedDirectoryPath]);
	const handleSelectGitGraphOption = useCallback(
		(optionId: GitGraphOptionId) => {
			setSelectedGitGraphOptionId(optionId);
		},
		[]
	);
	const handleCloseGitGraphHintBar = useCallback(() => {
		setIsGitGraphHintBarOpen(false);
		setSelectedGitGraphOptionId(activeGitGraphOptionId);
	}, [activeGitGraphOptionId]);
	const handleConfirmGitGraphOption = useCallback(() => {
		setActiveGitGraphOptionId(selectedGitGraphOptionId);
		setIsGitGraphHintBarOpen(false);
		setDirectoryRefreshVersion((currentVersion) => currentVersion + 1);
	}, [selectedGitGraphOptionId]);
	const handleSelectGitAddOption = useCallback((optionId: GitAddOptionId) => {
		setSelectedGitAddOptionId(optionId);
	}, []);
	const handleCloseGitAddHintBar = useCallback(() => {
		setIsGitAddHintBarOpen(false);
		setSelectedGitAddOptionId('all');
	}, []);
	const handleConfirmGitAddOption = useCallback(async () => {
		if (!selectedDirectoryPath) {
			return;
		}

		setIsGitAddHintBarOpen(false);

		if (selectedGitAddOptionId === 'all') {
			await runGitCommand(['add', '.']);
			return;
		}

		if (activeTextView !== 'status' || selectedGitAddPath === null) {
			const message =
				'Select a file entry from git status before running git add [selected file].';
			setGitCommandStatus('error');
			setGitCommandLabel('git add [selected file]');
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(
				createCommandErrorDetail('git add [selected file]', message)
			);
			return;
		}

		await runCommand(`git add ${selectedGitAddPath}`, async () =>
			execGit(['add', '--', selectedGitAddPath], selectedDirectoryPath)
		);
	}, [
		activeTextView,
		runCommand,
		runGitCommand,
		selectedDirectoryPath,
		selectedGitAddOptionId,
		selectedGitAddPath
	]);
	const handleGitPull = useCallback(() => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setSelectedGitPullOptionId('default');
		setIsGitAddHintBarOpen(false);
		setIsGitGraphHintBarOpen(false);
		setIsGitLogHintBarOpen(false);
		setIsGitSubmoduleHintBarOpen(false);
		setSelectedGitSubmoduleUnpushedAction(null);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setIsGitPullHintBarOpen(true);
	}, [gitCommandStatus, selectedDirectoryPath]);
	const handleSelectGitPullOption = useCallback((optionId: GitPullOptionId) => {
		setSelectedGitPullOptionId(optionId);
	}, []);
	const handleCloseGitPullHintBar = useCallback(() => {
		setIsGitPullHintBarOpen(false);
		setSelectedGitPullOptionId('default');
	}, []);
	const handleConfirmGitPullOption = useCallback(async () => {
		setIsGitPullHintBarOpen(false);
		await runGitCommand(gitPullOptions[selectedGitPullOptionId].args);
	}, [runGitCommand, selectedGitPullOptionId]);
	const handleGitRefresh = useCallback(async () => {
		await runGitCommand(['fetch', '--prune']);
	}, [runGitCommand]);
	const handleGitSubmoduleSync = useCallback(async () => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setSelectedGitSubmoduleUnpushedAction(null);
		setIsGitAddHintBarOpen(false);
		setIsGitGraphHintBarOpen(false);
		setIsGitLogHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setIsGitSubmoduleHintBarOpen(true);
		setGitSubmoduleOutput(null);
	}, [gitCommandStatus, selectedDirectoryPath]);
	const handleSelectGitSubmoduleAction = useCallback(
		(action: GitSubmoduleUnpushedAction) => {
			setSelectedGitSubmoduleUnpushedAction(action);
		},
		[]
	);
	const handleCloseGitSubmoduleHintBar = useCallback(() => {
		setIsGitSubmoduleHintBarOpen(false);
		setSelectedGitSubmoduleUnpushedAction(null);
	}, []);
	const handleConfirmGitSubmoduleAction = useCallback(async () => {
		if (!selectedDirectoryPath) {
			return;
		}

		if (selectedGitSubmoduleUnpushedAction === null) {
			const message =
				'Choose how to handle unpushed submodule commits before running the updater.';
			setGitCommandStatus('error');
			setGitCommandLabel(gitSubmoduleSyncCommandLabel);
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(
				createCommandErrorDetail(gitSubmoduleSyncCommandLabel, message)
			);
			return;
		}

		setIsGitSubmoduleHintBarOpen(false);
		setGitSubmoduleOutput('Running update-git-submodules.sh...');
		setGitCommandStatus('loading');
		setGitCommandLabel(gitSubmoduleSyncCommandLabel);
		setGitCommandErrorMessage(null);

		try {
			const {stdout, stderr} = await execGitSubmoduleSyncScript(
				selectedDirectoryPath,
				selectedGitSubmoduleUnpushedAction
			);
			setGitSubmoduleOutput(
				formatCommandOutputText(
					stdout,
					stderr,
					'update-git-submodules.sh completed without output.'
				)
			);
			setGitCommandStatus('done');
		} catch (error) {
			const message = getGitErrorMessage(error);
			setGitSubmoduleOutput(
				formatCommandOutputText(
					getExecErrorStream(error, 'stdout'),
					getExecErrorStream(error, 'stderr'),
					message
				)
			);
			setGitCommandStatus('error');
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(
				createCommandErrorDetail(gitSubmoduleSyncCommandLabel, message, error)
			);
		} finally {
			setDirectoryRefreshVersion((currentVersion) => currentVersion + 1);
		}
	}, [selectedDirectoryPath, selectedGitSubmoduleUnpushedAction]);
	const handleGitDiff = useCallback(() => {
		showTextView('diff');
	}, [showTextView]);
	const handleGitBranch = useCallback(() => {
		showTextView('branch');
	}, [showTextView]);
	const handleGitLog = useCallback(() => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setSelectedGitLogOptionId(activeGitLogOptionId);
		setIsGitGraphHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitLogHintBarOpen(true);
	}, [activeGitLogOptionId, gitCommandStatus, selectedDirectoryPath]);
	const handleSelectGitLogOption = useCallback((optionId: GitLogOptionId) => {
		setSelectedGitLogOptionId(optionId);
	}, []);
	const handleCloseGitLogHintBar = useCallback(() => {
		setIsGitLogHintBarOpen(false);
	}, []);
	const handleConfirmGitLogOption = useCallback(() => {
		setActiveGitLogOptionId(selectedGitLogOptionId);
		setIsGitLogHintBarOpen(false);
		showTextView('log');
	}, [selectedGitLogOptionId, showTextView]);
	const handleGitStatus = useCallback(() => {
		showTextView('status');
	}, [showTextView]);
	const handleGitHelp = useCallback(() => {
		if (!selectedDirectoryPath || gitCommandStatus === 'loading') {
			return;
		}

		setDraftGitHelpInput(activeGitHelpInput);
		setIsGitAddHintBarOpen(false);
		setIsGitGraphHintBarOpen(false);
		setIsGitLogHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitCommitInputOpen(false);
		setIsGitHelpInputOpen(true);
	}, [activeGitHelpInput, gitCommandStatus, selectedDirectoryPath]);
	const handleCloseGitHelpInput = useCallback(() => {
		setIsGitHelpInputOpen(false);
	}, []);
	const handleConfirmGitHelpInput = useCallback(() => {
		setActiveGitHelpInput(draftGitHelpInput.trim());
		setIsGitHelpInputOpen(false);
		showTextView('help');
	}, [draftGitHelpInput, showTextView]);
	const handleGitCommit = useCallback(async () => {
		if (gitCommandStatus === 'loading') {
			return;
		}

		if (!selectedDirectoryPath) {
			const message = 'Select a repository before generating a commit message.';
			setGitCommandStatus('error');
			setGitCommandLabel('Copilot commit draft');
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(
				createCommandErrorDetail('Copilot commit draft', message)
			);
			return;
		}

		setIsGitLogHintBarOpen(false);
		setIsGitGraphHintBarOpen(false);
		setIsGitPullHintBarOpen(false);
		setIsGitHelpInputOpen(false);
		setIsGitCommitInputOpen(false);
		setGitCommandStatus('loading');
		setGitCommandLabel('Copilot commit draft');
		setGitCommandErrorMessage(null);
		setGitCommandErrorDetail(null);

		try {
			const generatedCommitMessage =
				await generateCommitMessageFromStagedChanges(selectedDirectoryPath);

			setDraftGitCommitMessage(generatedCommitMessage);
			setIsGitCommitInputOpen(true);
			setGitCommandStatus('done');
		} catch (error) {
			const message = getErrorMessage(
				error,
				'Copilot failed to generate a commit message.'
			);
			setGitCommandStatus('error');
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(
				createCommandErrorDetail('Copilot commit draft', message, error)
			);
		}
	}, [gitCommandStatus, selectedDirectoryPath]);
	const handleCloseGitCommitInput = useCallback(() => {
		setIsGitCommitInputOpen(false);
		setDraftGitCommitMessage('');
	}, []);
	const handleConfirmGitCommitInput = useCallback(async () => {
		const commitMessage = draftGitCommitMessage.trim();

		if (commitMessage.length === 0) {
			const message = 'Commit message cannot be empty.';
			setGitCommandStatus('error');
			setGitCommandLabel('git commit');
			setGitCommandErrorMessage(message);
			setGitCommandErrorDetail(createCommandErrorDetail('git commit', message));
			return;
		}

		setIsGitCommitInputOpen(false);
		await runGitCommand(['commit', '-m', commitMessage]);
	}, [draftGitCommitMessage, runGitCommand]);
	const handleCloseGitCommandErrorDetail = useCallback(() => {
		setGitCommandErrorDetail(null);
	}, []);
	const handleGitPush = useCallback(async () => {
		if (!selectedDirectoryPath) {
			return;
		}

		await runCommand(
			`${formatGitCommandLabel(['pull'])} && ${formatGitCommandLabel(['push'])}`,
			async () => {
				await execGit(['pull'], selectedDirectoryPath);
				return execGit(['push'], selectedDirectoryPath);
			}
		);
	}, [runCommand, selectedDirectoryPath]);
	const textTitle =
		activeTextView === 'diff'
			? 'GIT DIFF'
			: activeTextView === 'branch'
				? 'GIT BRANCH'
				: activeTextView === 'log'
					? `GIT LOG${activeGitLogOption.titleSuffix}`
					: activeTextView === 'help'
						? `GIT HELP${activeGitHelpInput.length > 0 ? ` ${activeGitHelpInput}` : ''}`
						: 'GIT STATUS';
	const gitGraphTitle = `BRANCH GRAPH${activeGitGraphOption.titleSuffix}`;
	const textPlaceholderText =
		activeTextView === 'diff'
			? 'Select a directory to run git diff in that folder.'
			: activeTextView === 'branch'
				? 'Select a directory to run git branch in that folder.'
				: activeTextView === 'log'
					? `Select a directory to run git log${activeGitLogOption.titleSuffix} in that folder.`
					: activeTextView === 'help'
						? 'Select a directory and press [h] to run git help with custom args.'
						: 'Select a directory to run git status in that folder.';
	const textEmptyText =
		activeTextView === 'diff'
			? 'git diff returned no lines for this folder.'
			: activeTextView === 'branch'
				? 'git branch returned no lines for this folder.'
				: activeTextView === 'log'
					? `git log${activeGitLogOption.titleSuffix} returned no lines for this folder.`
					: activeTextView === 'help'
						? 'git help returned no lines for this folder.'
						: 'git status returned no lines for this folder.';
	const primaryCommandStatusBarHints = useMemo(() => {
		if (!gitCommandLabel || gitCommandStatus === 'idle') {
			return primaryStatusBarHints;
		}

		const commandStateHint =
			gitCommandStatus === 'loading'
				? {key: 'Run', label: gitCommandLabel}
				: gitCommandStatus === 'done'
					? {key: 'Done', label: gitCommandLabel}
					: {key: 'Fail', label: gitCommandLabel};

		return [commandStateHint, ...primaryStatusBarHints];
	}, [gitCommandLabel, gitCommandStatus]);
	const secondaryStatusBarHints = useMemo(
		() =>
			isGitCommitInputOpen
				? getGitCommitInputHints()
				: isGitSubmoduleHintBarOpen
					? getGitSubmoduleActionHints(selectedGitSubmoduleUnpushedAction)
					: isGitAddHintBarOpen
						? getGitAddOptionHints(
								selectedGitAddOptionId,
								selectedGitAddPath
							)
						: isGitGraphHintBarOpen
							? getGitGraphOptionHints(selectedGitGraphOptionId)
						: isGitPullHintBarOpen
							? getGitPullOptionHints(selectedGitPullOptionId)
							: isGitHelpInputOpen
								? getGitHelpInputHints()
								: getGitLogOptionHints(selectedGitLogOptionId),
		[
			isGitAddHintBarOpen,
			isGitCommitInputOpen,
			isGitGraphHintBarOpen,
			isGitHelpInputOpen,
			isGitPullHintBarOpen,
			isGitSubmoduleHintBarOpen,
			selectedGitAddOptionId,
			selectedGitAddPath,
			selectedGitGraphOptionId,
			selectedGitLogOptionId,
			selectedGitPullOptionId,
			selectedGitSubmoduleUnpushedAction
		]
	);

	const handleInput = useCallback(
		(
			input: string,
			key: {
				return?: boolean;
				escape?: boolean;
				leftArrow?: boolean;
				rightArrow?: boolean;
				upArrow?: boolean;
				downArrow?: boolean;
				pageDown?: boolean;
				pageUp?: boolean;
				home?: boolean;
				end?: boolean;
				backspace?: boolean;
				delete?: boolean;
			}
		) => {
			if (gitCommandErrorDetail) {
				if (key.escape || input === '\u001b' || input === 'e' || input === 'E') {
					handleCloseGitCommandErrorDetail();
				}

				return;
			}

			if (isGitCommitInputOpen) {
				if (key.return) {
					void handleConfirmGitCommitInput();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitCommitInput();
					return;
				}

				if (key.backspace || key.delete || input === '\u007f') {
					setDraftGitCommitMessage((currentValue) => currentValue.slice(0, -1));
					return;
				}

				if (input.length > 0) {
					setDraftGitCommitMessage((currentValue) => `${currentValue}${input}`);
				}

				return;
			}

			if (isGitHelpInputOpen) {
				if (key.return) {
					handleConfirmGitHelpInput();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitHelpInput();
					return;
				}

				if (key.backspace || key.delete || input === '\u007f') {
					setDraftGitHelpInput((currentValue) => currentValue.slice(0, -1));
					return;
				}

				if (input.length > 0) {
					setDraftGitHelpInput((currentValue) => `${currentValue}${input}`);
				}

				return;
			}

			if (isGitSubmoduleHintBarOpen) {
				if (key.return) {
					void handleConfirmGitSubmoduleAction();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitSubmoduleHintBar();
					return;
				}

				if (input === '1') {
					handleSelectGitSubmoduleAction('push');
					return;
				}

				if (input === '2') {
					handleSelectGitSubmoduleAction('continue');
					return;
				}

				if (input === '3') {
					handleSelectGitSubmoduleAction('abort');
					return;
				}

				return;
			}

			if (isGitPullHintBarOpen) {
				if (key.return) {
					void handleConfirmGitPullOption();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitPullHintBar();
					return;
				}

				if (input === '1') {
					handleSelectGitPullOption('default');
					return;
				}

				if (input === '2') {
					handleSelectGitPullOption('origin-main');
					return;
				}

				if (key.leftArrow || key.upArrow || input === 'h' || input === 'k') {
					handleSelectGitPullOption('default');
					return;
				}

				if (key.rightArrow || key.downArrow || input === 'l' || input === 'j') {
					handleSelectGitPullOption('origin-main');
					return;
				}

				return;
			}

			if (isGitAddHintBarOpen) {
				if (key.return) {
					void handleConfirmGitAddOption();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitAddHintBar();
					return;
				}

				if (input === '1') {
					handleSelectGitAddOption('all');
					return;
				}

				if (input === '2') {
					handleSelectGitAddOption('selected');
					return;
				}

				if (key.leftArrow || key.upArrow || input === 'h' || input === 'k') {
					handleSelectGitAddOption('all');
					return;
				}

				if (key.rightArrow || key.downArrow || input === 'l' || input === 'j') {
					handleSelectGitAddOption('selected');
					return;
				}

				return;
			}

			if (isGitGraphHintBarOpen) {
				if (key.return) {
					handleConfirmGitGraphOption();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitGraphHintBar();
					return;
				}

				if (input === '1') {
					handleSelectGitGraphOption('classic');
					return;
				}

				if (input === '2') {
					handleSelectGitGraphOption('tably');
					return;
				}

				if (key.leftArrow || key.upArrow || input === 'h' || input === 'k') {
					handleSelectGitGraphOption('classic');
					return;
				}

				if (key.rightArrow || key.downArrow || input === 'l' || input === 'j') {
					handleSelectGitGraphOption('tably');
					return;
				}

				return;
			}

			if (isGitLogHintBarOpen) {
				if (key.return) {
					handleConfirmGitLogOption();
					return;
				}

				if (key.escape || input === '\u001b') {
					handleCloseGitLogHintBar();
					return;
				}

				if (input === '1') {
					handleSelectGitLogOption('default');
					return;
				}

				if (input === '2') {
					handleSelectGitLogOption('oneline');
					return;
				}

				if (key.leftArrow || key.upArrow || input === 'h' || input === 'k') {
					handleSelectGitLogOption('default');
					return;
				}

				if (key.rightArrow || key.downArrow || input === 'l' || input === 'j') {
					handleSelectGitLogOption('oneline');
					return;
				}

				return;
			}

			if (input === 'q' || key.escape || input === '\u001b') {
				exit();
				return;
			}

			if (input === 'p') {
				void handleGitPull();
				return;
			}

			if (input === 'r') {
				void handleGitRefresh();
				return;
			}

			if (input === 'u') {
				void handleGitSubmoduleSync();
				return;
			}

			if (input === 'a') {
				void handleGitAdd();
				return;
			}

			if (input === 'g') {
				handleGitGraphMode();
				return;
			}

			if (focusedPane === 'text') {
				if (key.pageDown) {
					moveTextSelection(textPageSize);
					return;
				}

				if (key.pageUp) {
					moveTextSelection(-textPageSize);
					return;
				}

				if (key.home) {
					selectTextItemAtIndex(0);
					return;
				}

				if (key.end) {
					selectTextItemAtIndex(textItems.length - 1);
					return;
				}
			}

			if (input === 'd') {
				handleGitDiff();
				return;
			}

			if (input === 'h') {
				handleGitHelp();
				return;
			}

			if (input === 'b') {
				handleGitBranch();
				return;
			}

			if (input === 'c') {
				void handleGitCommit();
				return;
			}

			if (input === 'l') {
				handleGitLog();
				return;
			}

			if (input === 's') {
				handleGitStatus();
				return;
			}

			if (input === 'x') {
				void handleGitPush();
			}
		},
		[
			exit,
			handleCloseGitCommitInput,
			handleCloseGitCommandErrorDetail,
			handleCloseGitAddHintBar,
			handleCloseGitGraphHintBar,
			handleCloseGitHelpInput,
			handleCloseGitPullHintBar,
			handleCloseGitSubmoduleHintBar,
			handleConfirmGitAddOption,
			handleConfirmGitCommitInput,
			handleConfirmGitGraphOption,
			handleConfirmGitPullOption,
			handleConfirmGitSubmoduleAction,
			focusedPane,
			handleConfirmGitHelpInput,
			handleCloseGitLogHintBar,
			handleConfirmGitLogOption,
			handleGitAdd,
			handleGitBranch,
			handleGitCommit,
			handleGitDiff,
			handleGitGraphMode,
			handleGitHelp,
			handleGitLog,
			handleGitPull,
			handleGitPush,
			handleGitRefresh,
			handleGitStatus,
			handleGitSubmoduleSync,
			handleSelectGitGraphOption,
			handleSelectGitLogOption,
			handleSelectGitPullOption,
			handleSelectGitSubmoduleAction,
			handleSelectGitAddOption,
			gitCommandErrorDetail,
			isGitAddHintBarOpen,
			isGitCommitInputOpen,
			isGitGraphHintBarOpen,
			isGitHelpInputOpen,
			isGitLogHintBarOpen,
			isGitPullHintBarOpen,
			isGitSubmoduleHintBarOpen,
			moveTextSelection,
			selectTextItemAtIndex,
			textItems.length,
			textPageSize
		]
	);

	useInput(handleInput);

	return (
		<Box flexDirection="column" paddingX={1} paddingY={1} gap={1}>
			<Text color="green">gitx</Text>
			<Text dimColor>
				Three-pane Git browser rooted at /home/mpb/Documents/GitHub with live
				status, diff, branch, log, help, and a dedicated pretty branch graph per
				selected folder.
			</Text>
			<Text>
				Selected directory:{' '}
				{selectedDirectoryPath
					? basename(selectedDirectoryPath)
					: basename(rootDirectory)}
			</Text>
			<Text dimColor>
				Selected entry:{' '}
				{effectiveSelectedTextItem ? effectiveSelectedTextItem.text : 'None'}
			</Text>

			<Box flexDirection="column">
				<Box flexDirection="row" gap={browserPanelGap}>
					<DirectoryTextBrowser
						directoryPath={rootDirectory}
						getTextItems={getTextItems}
						width={mainBrowserWidth}
						directoryPanelWidth={directoryPanelWidth}
						height={browserHeight}
						selectedDirectoryPath={selectedDirectoryPath}
						onSelectDirectory={handleSelectDirectory}
						currentTextItemId={selectedTextItemId}
						selectedTextItemId={selectedTextItemId}
						onSelectTextItem={setSelectedTextItemId}
						focusedPane={focusedPane}
						onFocusPaneChange={setFocusedPane}
						directoryTitle="REPOSITORY"
						textTitle={textTitle}
						textPlaceholderText={textPlaceholderText}
						textEmptyText={textEmptyText}
					/>
					<TextListPanel
						items={gitGraphItems}
						width={gitGraphPanelWidth}
						height={browserHeight}
						title={gitGraphTitle}
						emptyText={
							selectedDirectoryPath
								? 'git graph returned no lines for this folder.'
								: 'Select a directory to view its branch graph.'
						}
					/>
				</Box>
				<StatusBar
					hints={primaryCommandStatusBarHints}
					status={gitCommandStatus}
					errorMessage={gitCommandErrorMessage}
					width={browserWidth}
				/>
				{gitCommandErrorDetail ? (
					<ErrorDetailPanel
						error={gitCommandErrorDetail}
						onClose={handleCloseGitCommandErrorDetail}
					/>
				) : null}
			</Box>
			{isGitHelpInputOpen ? (
				<Box borderStyle="round" flexDirection="column" paddingX={1}>
					<Text>Git help args</Text>
					<Text>{`git help ${draftGitHelpInput}`}</Text>
				</Box>
			) : null}
			{isGitCommitInputOpen ? (
				<Box borderStyle="round" flexDirection="column" paddingX={1}>
					<Text>Git commit message</Text>
					<Text>{draftGitCommitMessage}</Text>
				</Box>
			) : null}
			{isGitSubmoduleHintBarOpen ? (
				<Box borderStyle="round" flexDirection="column" paddingX={1}>
					<Text>Update submodules</Text>
					<Text>Branch: main</Text>
					<Text>
						{`On unpushed commits: ${selectedGitSubmoduleUnpushedAction ?? 'choose a policy'}`}
					</Text>
				</Box>
			) : null}
			{isGitSubmoduleOutputPanelOpen ? (
				<Box borderStyle="round" flexDirection="column" paddingX={1}>
					<Text>Submodule update output</Text>
					<Text dimColor>
						{gitCommandStatus === 'loading'
							? 'Running update-git-submodules.sh'
							: gitCommandStatus === 'error'
								? 'Last run failed'
								: 'Last run completed'}
					</Text>
					{visibleGitSubmoduleOutputLines.map((line, index) => (
						<Text key={`submodule-output:${index}`}>{line}</Text>
					))}
				</Box>
			) : null}
			{isGitAddHintBarOpen ||
			isGitGraphHintBarOpen ||
			isGitLogHintBarOpen ||
			isGitPullHintBarOpen ||
			isGitHelpInputOpen ||
			isGitCommitInputOpen ||
			isGitSubmoduleHintBarOpen ? (
				<StatusBar
					hints={secondaryStatusBarHints}
					status="idle"
					width={browserWidth}
				/>
			) : null}
		</Box>
	);
}
