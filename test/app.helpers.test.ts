import {jest} from '@jest/globals';

const mockExecFile = jest.fn();
const mockExecFileSync = jest.fn();
const mockReaddir = jest.fn();
const mockJoin = jest.fn((...args: string[]) => args.join('/'));
const mockBasename = jest.fn(
	(targetPath: string) => targetPath.split('/').pop() ?? targetPath
);

type ExecFileCallback = (
	error: Error | null,
	stdout: string,
	stderr: string
) => void;

jest.unstable_mockModule('node:child_process', () => ({
	execFile: mockExecFile,
	execFileSync: mockExecFileSync,
	default: {
		execFile: mockExecFile,
		execFileSync: mockExecFileSync
	}
}));

jest.unstable_mockModule('node:fs/promises', () => ({
	readdir: mockReaddir,
	default: {
		readdir: mockReaddir
	}
}));

jest.unstable_mockModule('node:path', () => ({
	basename: mockBasename,
	join: mockJoin,
	default: {
		basename: mockBasename,
		join: mockJoin
	}
}));

jest.unstable_mockModule('../src/pajussara-cdn', () => ({
	DirectoryTextBrowser: () => null,
	ErrorDetailPanel: () => null,
	StatusBar: () => null,
	TextListPanel: () => null
}));

const {appTestUtils} = await import('../src/app');

function mockGitResponses(
	responses: Record<
		string,
		{error?: Error | unknown; stdout?: string; stderr?: string}
	>
) {
	mockExecFile.mockImplementation(
		(
			_cmd: string,
			args: string[],
			_options: unknown,
			callback: ExecFileCallback
		) => {
			const argsKey = args.join(' ');
			const response =
				responses[argsKey] ??
				(args[0] === 'log' && args.includes('--graph')
					? args.some((arg) => arg.startsWith('--pretty=format:'))
						? responses['log --graph --pretty']
						: responses['log --graph']
					: undefined) ??
				responses[args[0] ?? ''] ??
				{};
			callback(
				(response.error ?? null) as Error | null,
				response.stdout ?? '',
				response.stderr ?? ''
			);
		}
	);
}

describe('appTestUtils', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('formats command labels and normalizes output text', () => {
		expect(appTestUtils.formatGitCommandLabel(['fetch', '--prune'])).toBe(
			'git fetch --prune'
		);
		expect(appTestUtils.toUtf8Text('plain text')).toBe('plain text');
		expect(appTestUtils.toUtf8Text(Buffer.from('buffer text'))).toBe(
			'buffer text'
		);
	});

	it('extracts fallback and explicit error messages', () => {
		expect(appTestUtils.getErrorMessage(new Error('boom'), 'fallback')).toBe(
			'boom'
		);
		expect(appTestUtils.getErrorMessage('bad value', 'fallback')).toBe(
			'fallback'
		);
	});

	it('creates exec errors with attached stdout and stderr', () => {
		const genericExecError = appTestUtils.createExecCommandError(
			'oops',
			Buffer.from('hello'),
			'problem',
			'fallback'
		);
		const execError = appTestUtils.createExecGitError(
			'oops',
			Buffer.from('hello'),
			'problem'
		);

		expect(genericExecError.message).toBe('fallback');
		expect(genericExecError.stdout).toBe('hello');
		expect(genericExecError.stderr).toBe('problem');
		expect(execError.message).toBe('Unknown git command error');
		expect(execError.stdout).toBe('hello');
		expect(execError.stderr).toBe('problem');
	});

	it('builds git log option hints for each active selection', () => {
		expect(appTestUtils.getGitAddOptionHints('all', 'file.txt')).toEqual([
			{key: '1', label: '> git add .'},
			{key: '2', label: 'git add file.txt'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitAddOptionHints('selected', null)).toEqual([
			{key: '1', label: 'git add .'},
			{key: '2', label: '> git add [selected file]'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitGraphOptionHints('classic')).toEqual([
			{key: '1', label: '> classic graph'},
			{key: '2', label: 'tably graph'},
			{key: 'Enter', label: 'Apply'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitGraphOptionHints('tably')).toEqual([
			{key: '1', label: 'classic graph'},
			{key: '2', label: '> tably graph'},
			{key: 'Enter', label: 'Apply'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitLogOptionHints('default')).toEqual([
			{key: '1', label: '> no command options'},
			{key: '2', label: '--oneline'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitLogOptionHints('oneline')).toEqual([
			{key: '1', label: 'no command options'},
			{key: '2', label: '> --oneline'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitHelpInputHints()).toEqual([
			{key: 'Type', label: 'git help args'},
			{key: 'Enter', label: 'Run'},
			{key: 'Backspace', label: 'Delete'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitCommitInputHints()).toEqual([
			{key: 'Type', label: 'git commit message'},
			{key: 'Enter', label: 'Commit'},
			{key: 'Backspace', label: 'Delete'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitSubmoduleActionHints(null)).toEqual([
			{key: '1', label: 'push first'},
			{key: '2', label: 'continue anyway'},
			{key: '3', label: 'abort'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
		expect(appTestUtils.getGitSubmoduleActionHints('continue')).toEqual([
			{key: '1', label: 'push first'},
			{key: '2', label: '> continue anyway'},
			{key: '3', label: 'abort'},
			{key: 'Enter', label: 'Run'},
			{key: 'Esc', label: 'Cancel'}
		]);
	});

	it('parses whitespace-delimited git help args', () => {
		expect(appTestUtils.parseGitHelpArgs('')).toEqual([]);
		expect(appTestUtils.parseGitHelpArgs('status')).toEqual(['status']);
		expect(appTestUtils.parseGitHelpArgs('status --all')).toEqual([
			'status',
			'--all'
		]);
		expect(appTestUtils.getGitAddPathFromStatusLine('## main')).toBeNull();
		expect(appTestUtils.getGitAddPathFromStatusLine('?? file.txt')).toBe(
			'file.txt'
		);
		expect(
			appTestUtils.getGitAddPathFromStatusLine('R  old-name.ts -> new-name.ts')
		).toBe('new-name.ts');
		expect(
			appTestUtils.getGitAddPathFromStatusLine('?? "folder/file name.ts"')
		).toBe('folder/file name.ts');
	});

	it('maps git status, branch, diff, log, and graph lines to text statuses', () => {
		expect(appTestUtils.getStatusFromLine('## main')).toBe('running');
		expect(appTestUtils.getStatusFromLine('?? file.txt')).toBe('pending');
		expect(appTestUtils.getStatusFromLine(' M file.txt')).toBe('done');
		expect(appTestUtils.getBranchStatusFromLine('* main')).toBe('running');
		expect(appTestUtils.getBranchStatusFromLine('  feature')).toBe('done');
		expect(appTestUtils.getDiffStatusFromLine('diff --git a/file b/file')).toBe(
			'running'
		);
		expect(appTestUtils.getDiffStatusFromLine('@@ -1 +1 @@')).toBe('pending');
		expect(appTestUtils.getDiffStatusFromLine('+added')).toBe('done');
		expect(appTestUtils.getDiffStatusFromLine('-removed')).toBe('error');
		expect(appTestUtils.getLogStatusFromLine('commit abc123')).toBe('running');
		expect(appTestUtils.getLogStatusFromLine('Author: Test')).toBe('pending');
		expect(appTestUtils.getLogStatusFromLine('message body')).toBe('done');
		expect(appTestUtils.getGitGraphStatusFromLine('* abc123 (HEAD -> main)')).toBe(
			'running'
		);
		expect(appTestUtils.getGitGraphStatusFromLine('|\\')).toBe('pending');
		expect(appTestUtils.getGitGraphStatusFromLine('| * def456 feature')).toBe(
			'pending'
		);
		expect(appTestUtils.getGitGraphStatusFromLine('  abc123 message')).toBe('done');
	});

	it('prefers stderr when building git error messages', () => {
		expect(appTestUtils.getGitErrorMessage({stderr: 'fatal: nope'})).toBe(
			'fatal: nope'
		);
		expect(
			appTestUtils.getGitErrorMessage({stderr: Buffer.from('fatal: buffer')})
		).toBe('fatal: buffer');
		expect(
			appTestUtils.getGitErrorMessage({stderr: '', message: 'ignored'})
		).toBe('Unknown git command error');
		expect(appTestUtils.getGitErrorMessage(new Error('fallback error'))).toBe(
			'fallback error'
		);
		expect(
			appTestUtils.getExecErrorStream(
				{stdout: Buffer.from('plain stdout'), stderr: 'plain stderr'},
				'stdout'
			)
		).toBe('plain stdout');
		expect(
			appTestUtils.getExecErrorStream(
				{stdout: Buffer.from('plain stdout'), stderr: 'plain stderr'},
				'stderr'
			)
		).toBe('plain stderr');
		expect(
			appTestUtils.formatCommandOutputText(
				'INFO: step 1',
				'WARN: be careful',
				'fallback text'
			)
		).toBe('INFO: step 1\nWARN: be careful');
		expect(appTestUtils.formatCommandOutputText('', '', 'fallback text')).toBe(
			'fallback text'
		);
		expect(
			appTestUtils.getOutputPanelLines('line 1\nline 2\nline 3\nline 4', 3)
		).toEqual(['…', 'line 3', 'line 4']);
	});

	it('lists and sorts child directories', async () => {
		mockReaddir.mockResolvedValue([
			{isDirectory: () => true, name: 'zeta'},
			{isDirectory: () => false, name: 'README.md'},
			{isDirectory: () => true, name: 'alpha'}
		]);

		await expect(
			appTestUtils.getChildDirectories('/workspace')
		).resolves.toEqual(['/workspace/alpha', '/workspace/zeta']);
	});

	it('returns clean and fallback entries for git status', async () => {
		mockGitResponses({
			status: {
				stdout: ''
			}
		});

		await expect(appTestUtils.getGitStatusEntries('/repo')).resolves.toEqual([
			{id: '/repo:clean', text: 'Working tree clean.', status: 'done'}
		]);

		mockGitResponses({
			status: {
				error: new Error('status failed'),
				stderr: 'fatal: not a git repository'
			}
		});

		await expect(appTestUtils.getGitStatusEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:not-a-git-repo',
				text: 'Info: This folder is not a Git repository.',
				status: 'pending'
			}
		]);

		mockGitResponses({
			status: {
				error: new Error('status failed'),
				stderr: 'fatal: unexpected'
			}
		});

		await expect(appTestUtils.getGitStatusEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:error',
				text: 'git status failed: fatal: unexpected',
				status: 'error'
			}
		]);
	});

	it('returns clean and fallback entries for git diff, branch, log, graph, and help views', async () => {
		mockGitResponses({
			diff: {stdout: ''},
			branch: {stdout: ''},
			log: {stdout: ''},
			['log --graph']: {stdout: ''},
			['log --graph --pretty']: {stdout: ''},
			help: {stdout: ''}
		});

		await expect(appTestUtils.getGitDiffEntries('/repo')).resolves.toEqual([
			{id: '/repo:clean-diff', text: 'No unstaged changes.', status: 'done'}
		]);
		await expect(appTestUtils.getGitBranchEntries('/repo')).resolves.toEqual([
			{id: '/repo:no-branches', text: 'No local branches.', status: 'pending'}
		]);
		await expect(appTestUtils.getGitLogEntries('/repo')).resolves.toEqual([
			{id: '/repo:empty-log', text: 'No commits found.', status: 'pending'}
		]);
		await expect(appTestUtils.getGitGraphEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:empty-graph',
				text: 'No commits found to graph.',
				status: 'pending'
			}
		]);
		await expect(appTestUtils.getGitGraphEntries('/repo', 'tably')).resolves.toEqual([
			{
				id: '/repo:empty-graph',
				text: 'No commits found to graph.',
				status: 'pending'
			}
		]);
		await expect(
			appTestUtils.getGitHelpEntries('/repo', 'status')
		).resolves.toEqual([
			{
				id: '/repo:empty-help',
				text: 'git help returned no lines for this folder.',
				status: 'pending'
			}
		]);

		mockGitResponses({
			diff: {
				error: new Error('diff failed'),
				stderr: 'fatal: diff problem'
			},
			branch: {
				error: new Error('branch failed'),
				stderr: 'fatal: not a git repository'
			},
			log: {
				error: new Error('log failed'),
				stderr: 'fatal: not a git repository'
			},
			['log --graph']: {
				error: new Error('graph failed'),
				stderr: 'fatal: not a git repository'
			},
			['log --graph --pretty']: {
				error: new Error('graph failed'),
				stderr: 'fatal: not a git repository'
			},
			help: {
				error: new Error('help failed'),
				stderr: 'fatal: no man viewer handled the request'
			}
		});

		await expect(appTestUtils.getGitDiffEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:diff-error',
				text: 'git diff failed: fatal: diff problem',
				status: 'error'
			}
		]);
		await expect(appTestUtils.getGitBranchEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:not-a-git-repo-branch',
				text: 'Info: This folder is not a Git repository.',
				status: 'pending'
			}
		]);
		await expect(appTestUtils.getGitLogEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:not-a-git-repo-log',
				text: 'Info: This folder is not a Git repository.',
				status: 'pending'
			}
		]);
		await expect(appTestUtils.getGitGraphEntries('/repo')).resolves.toEqual([
			{
				id: '/repo:not-a-git-repo-graph',
				text: 'Info: This folder is not a Git repository.',
				status: 'pending'
			}
		]);
		await expect(appTestUtils.getGitGraphEntries('/repo', 'tably')).resolves.toEqual([
			{
				id: '/repo:not-a-git-repo-graph',
				text: 'Info: This folder is not a Git repository.',
				status: 'pending'
			}
		]);
		await expect(
			appTestUtils.getGitHelpEntries('/repo', 'status')
		).resolves.toEqual([
			{
				id: '/repo:help-error',
				text: 'git help failed: fatal: no man viewer handled the request',
				status: 'error'
			}
		]);
	});

	it('routes text-entry loading by view and builds loading labels', async () => {
		mockGitResponses({
			status: {stdout: '## main\n'},
			diff: {stdout: 'diff --git a/file b/file\n'},
			branch: {stdout: '* main\n'},
			log: {stdout: 'commit abc123\n'},
			help: {stdout: 'GIT-STATUS(1)\n'}
		});

		await expect(
			appTestUtils.getTextEntriesForView('status', '/repo')
		).resolves.toEqual([
			{id: '/repo:git-status:0', text: '## main', status: 'running'}
		]);
		await expect(
			appTestUtils.getTextEntriesForView('diff', '/repo')
		).resolves.toEqual([
			{
				id: '/repo:git-diff:0',
				text: 'diff --git a/file b/file',
				status: 'running'
			},
			{id: '/repo:git-diff:1', text: ' ', status: 'pending'}
		]);
		await expect(
			appTestUtils.getTextEntriesForView('branch', '/repo')
		).resolves.toEqual([
			{id: '/repo:git-branch:0', text: '* main', status: 'running'}
		]);
		await expect(
			appTestUtils.getTextEntriesForView('log', '/repo', ['--oneline'])
		).resolves.toEqual([
			{id: '/repo:git-log:0', text: 'commit abc123', status: 'running'},
			{id: '/repo:git-log:1', text: ' ', status: 'pending'}
		]);
		await expect(
			appTestUtils.getTextEntriesForView('help', '/repo', [], 'status')
		).resolves.toEqual([
			{id: '/repo:git-help:0', text: 'GIT-STATUS(1)', status: 'done'},
			{id: '/repo:git-help:1', text: ' ', status: 'pending'}
		]);

		expect(appTestUtils.getTextLoadingLabel('status', '')).toBe(
			'Loading git status...'
		);
		expect(appTestUtils.getTextLoadingLabel('diff', '')).toBe(
			'Loading git diff...'
		);
		expect(appTestUtils.getTextLoadingLabel('branch', '')).toBe(
			'Loading git branch...'
		);
		expect(appTestUtils.getTextLoadingLabel('log', ' --oneline')).toBe(
			'Loading git log --oneline...'
		);
		expect(appTestUtils.getTextLoadingLabel('help', '', 'status')).toBe(
			'Loading git help status...'
		);
	});

	it('formats tably graph output into aligned rows', () => {
		expect(
			appTestUtils.formatGitGraphTableEntries(
				'/repo',
				'* \u001fabc123\u001f2 hours ago\u001fHEAD -> main\u001fInitial commit\n|\\\n| * \u001fdef456\u001f3 hours ago\u001ffeature\u001fAdd feature\n'
			)
		).toEqual([
			expect.objectContaining({
				id: '/repo:git-graph:header',
				text: expect.stringContaining('WHEN'),
				status: 'pending'
			}),
			expect.objectContaining({
				id: '/repo:git-graph:0',
				text: expect.stringContaining('2 hours ago'),
				status: 'running'
			}),
			expect.objectContaining({
				id: '/repo:git-graph:1',
				text: expect.stringContaining('|\\'),
				status: 'pending'
			}),
			expect.objectContaining({
				id: '/repo:git-graph:2',
				text: expect.stringContaining('feature'),
				status: 'pending'
			})
		]);
	});
});
