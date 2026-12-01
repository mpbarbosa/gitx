import React from 'react';
import {jest} from '@jest/globals';

const mockExecFile = jest.fn();
const mockExecFileSync = jest.fn();
const mockReaddir = jest.fn();
const mockReaddirSync = jest.fn();
const mockJoin = jest.fn();
const mockBasename = jest.fn();
const mockGenerateCommitMessageFromStagedChanges = jest.fn();
const mockDirectoryTextBrowser = jest.fn();
const mockTextListPanel = jest.fn();
const mockStatusBar = jest.fn();
const mockErrorDetailPanel = jest.fn();

mockReaddir.mockResolvedValue([{isDirectory: () => true, name: 'repo1'}]);
mockJoin.mockImplementation((...args: string[]) => args.join('/'));
mockBasename.mockImplementation((targetPath: string) =>
	targetPath.split('/').pop()
);
mockExecFile.mockImplementation(
	(
		_cmd: string,
		_args: string[],
		_options: unknown,
		callback: (error: Error | null, stdout: string, stderr: string) => void
	) => {
		const gitSubcommand = _args[0];

		if (gitSubcommand === 'status') {
			callback(null, '## main\n?? file.txt\n M changed.js\n', '');
			return;
		}

		if (gitSubcommand === 'diff') {
			callback(
				null,
				'diff --git a/file b/file\n@@ -1,2 +1,2 @@\n+added\n-removed\n',
				''
			);
			return;
		}

		if (gitSubcommand === 'branch') {
			callback(null, '* main\n  dev\n', '');
			return;
		}

		if (gitSubcommand === 'log') {
			if (_args.includes('--graph')) {
				if (_args.some((arg) => arg.startsWith('--pretty=format:'))) {
					callback(
						null,
						'* \u001fabc123\u001f2 hours ago\u001fHEAD -> main\u001fInitial commit\n|\\\n| * \u001fdef456\u001f3 hours ago\u001ffeature\u001fAdd feature\n|/\n',
						''
					);
					return;
				}

				callback(
					null,
					'* abc123 (HEAD -> main) Initial commit\n|\\\n| * def456 (feature) Add feature\n|/\n',
					''
				);
				return;
			}

			callback(
				null,
				'commit abc123\nAuthor: Test\nDate: Today\n\nInitial commit\n',
				''
			);
			return;
		}

		if (gitSubcommand === 'help') {
			callback(
				null,
				'GIT-STATUS(1)\n\nNAME\n       git-status - Show the working tree status\n',
				''
			);
			return;
		}

		callback(null, '', '');
	}
);
type ExecFileCallback = (
	error: Error | null,
	stdout: string,
	stderr: string
) => void;

jest.unstable_mockModule('node:child_process', () => ({
	execFileSync: mockExecFileSync,
	execFile: mockExecFile,
	default: {
		execFileSync: mockExecFileSync,
		execFile: mockExecFile
	}
}));

jest.unstable_mockModule('node:fs/promises', () => ({
	readdir: mockReaddir,
	default: {
		readdir: mockReaddir
	}
}));

jest.unstable_mockModule('node:fs', () => ({
	readdirSync: mockReaddirSync,
	default: {
		readdirSync: mockReaddirSync
	}
}));

jest.unstable_mockModule('node:path', () => ({
	join: mockJoin,
	basename: mockBasename,
	default: {
		join: mockJoin,
		basename: mockBasename
	}
}));

const {Text} = await import('ink');

jest.unstable_mockModule('../src/pajussara-cdn', () => ({
	DirectoryTextBrowser: mockDirectoryTextBrowser.mockImplementation(
		({
			getTextItems,
			textTitle,
			selectedDirectoryPath,
			directoryTitle
		}: {
			getTextItems: (
				directoryPath: string | null
			) => Array<{id: string; text: string}>;
			textTitle: string;
			directoryTitle: string;
			selectedDirectoryPath: string | null;
		}) => {
			const textItems = getTextItems(selectedDirectoryPath);

			return (
				<>
					<Text>COMPONENT:DirectoryTextBrowser</Text>
					<Text>{`DIRECTORY_TITLE:${directoryTitle}`}</Text>
					<Text>{`VIEW_TITLE:${textTitle}`}</Text>
					<Text>{`Browser directory: ${selectedDirectoryPath ?? 'None'}`}</Text>
					{textItems.map((item) => (
						<Text key={item.id}>{item.text}</Text>
					))}
				</>
			);
		}
	),
	TextListPanel: mockTextListPanel.mockImplementation(
		({
			items,
			title
		}: {
			items: Array<{id: string; text: string}>;
			title: string;
		}) => (
			<>
				<Text>{`GRAPH_TITLE:${title}`}</Text>
				{items.map((item) => (
					<Text key={item.id}>{item.text}</Text>
				))}
			</>
		)
	),
	ErrorDetailPanel: mockErrorDetailPanel.mockImplementation(
		({
			error
		}: {
			error: {stepName: string; message: string; stack: string | null} | null;
		}) => (
			<>
				<Text>{`ERROR_STEP:${error?.stepName ?? 'None'}`}</Text>
				<Text>{`ERROR_PANEL:${error?.message ?? 'None'}`}</Text>
				{error?.stack ? <Text>{`ERROR_STACK:${error.stack}`}</Text> : null}
			</>
		)
	),
	StatusBar: mockStatusBar.mockImplementation(
		({
			hints,
			status,
			errorMessage
		}: {
			hints: Array<{key: string; label: string}>;
			status?: string;
			errorMessage?: string | null;
		}) => (
			<>
				<Text>{`Command status: ${status ?? 'idle'}`}</Text>
				<Text>{hints.map((hint) => `${hint.key}:${hint.label}`).join(' | ')}</Text>
				{errorMessage ? <Text>{errorMessage}</Text> : null}
			</>
		)
	)
}));

jest.unstable_mockModule('../src/copilot-commit', () => ({
	generateCommitMessageFromStagedChanges:
		mockGenerateCommitMessageFromStagedChanges
}));

const {render} = await import('ink-testing-library');
const {App} = await import('../src/app');
const flushInput = async (cycles = 1) => {
	for (let index = 0; index < cycles; index += 1) {
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
};

async function renderApp() {
	const instance = render(<App />);
	await flushInput(4);
	return instance;
}

function getLastDirectoryBrowserProps() {
	return mockDirectoryTextBrowser.mock.lastCall?.[0] as
		| {
				width: number;
				directoryPanelWidth: number;
				textTitle: string;
		  }
		| undefined;
}

function getLastGraphPanelProps() {
	return mockTextListPanel.mock.lastCall?.[0] as
		| {
				width: number;
				title: string;
				items: Array<{id: string; text: string}>;
		  }
		| undefined;
}

describe('App', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		mockGenerateCommitMessageFromStagedChanges.mockResolvedValue(
			'feat: add commit flow'
		);
		mockDirectoryTextBrowser.mockClear();
		mockTextListPanel.mockClear();
		mockStatusBar.mockClear();
		mockErrorDetailPanel.mockClear();

		mockReaddir.mockResolvedValue([{isDirectory: () => true, name: 'repo1'}]);
		mockJoin.mockImplementation((...args: string[]) => args.join('/'));
		mockBasename.mockImplementation((targetPath: string) =>
			targetPath.split('/').pop()
		);
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: (error: null, stdout: string, stderr: string) => void
			) => {
				const gitSubcommand = _args[0];

				if (gitSubcommand === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				if (gitSubcommand === 'diff') {
					callback(
						null,
						'diff --git a/file b/file\n@@ -1,2 +1,2 @@\n+added\n-removed\n',
						''
					);
					return;
				}

				if (gitSubcommand === 'branch') {
					callback(null, '* main\n  dev\n', '');
					return;
				}

				if (gitSubcommand === 'log') {
					if (_args.includes('--graph')) {
						if (_args.some((arg) => arg.startsWith('--pretty=format:'))) {
							callback(
								null,
								'* \u001fabc123\u001f2 hours ago\u001fHEAD -> main\u001fInitial commit\n|\\\n| * \u001fdef456\u001f3 hours ago\u001ffeature\u001fAdd feature\n|/\n',
								''
							);
							return;
						}

						callback(
							null,
							'* abc123 (HEAD -> main) Initial commit\n|\\\n| * def456 (feature) Add feature\n|/\n',
							''
						);
						return;
					}

					callback(
						null,
						'commit abc123\nAuthor: Test\nDate: Today\n\nInitial commit\n',
						''
					);
					return;
				}

				if (gitSubcommand === 'help') {
					callback(
						null,
						'GIT-STATUS(1)\n\nNAME\n       git-status - Show the working tree status\n',
						''
					);
					return;
				}

				callback(null, '', '');
			}
		);
	});

	it('renders without crashing and shows the default status view', async () => {
		const {lastFrame} = await renderApp();
		const frame = lastFrame().replace(/\s+/g, ' ');

		expect(frame).toContain('gitx');
		expect(frame).toContain('Selected directory: repo1');
		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT STATUS');
		expect(getLastGraphPanelProps()?.title).toBe('BRANCH GRAPH');
		expect(getLastGraphPanelProps()?.items.map((item) => item.text)).toEqual(
			expect.arrayContaining([
				'* abc123 (HEAD -> main) Initial commit',
				'| * def456 (feature) Add feature'
			])
		);
		expect(frame).toContain('a:git add');
		expect(frame).toContain('g:graph mode');
		expect(frame).toContain('h:git help');
		expect(frame).toContain('c:git commit');
		expect(frame).toContain('u:update submodules');
		expect(frame).toContain('x:git pull && git push');
	});

	it('allocates more width to the right graph panel than before and keeps the directory pane stable', async () => {
		const originalColumns = process.stdout.columns;
		const originalRows = process.stdout.rows;

		Object.defineProperty(process.stdout, 'columns', {
			configurable: true,
			value: 100
		});
		Object.defineProperty(process.stdout, 'rows', {
			configurable: true,
			value: 30
		});

		try {
			await renderApp();

			expect(getLastDirectoryBrowserProps()).toEqual(
				expect.objectContaining({
					width: 57,
					directoryPanelWidth: 24
				})
			);
			expect(getLastGraphPanelProps()).toEqual(
				expect.objectContaining({
					width: 38
				})
			);
		} finally {
			Object.defineProperty(process.stdout, 'columns', {
				configurable: true,
				value: originalColumns
			});
			Object.defineProperty(process.stdout, 'rows', {
				configurable: true,
				value: originalRows
			});
		}
	});

	it('does not fetch remotes while rendering the default status view', async () => {
		await renderApp();

		expect(mockExecFile).not.toHaveBeenCalledWith(
			'git',
			expect.arrayContaining(['fetch']),
			expect.anything()
		);
	});

	it('switches to the diff view from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('d');
		await flushInput(4);

		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT DIFF');
	});

	it('switches to the branch view from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('b');
		await flushInput(4);

		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT BRANCH');
	});

	it('opens the git log options and confirms the default log view', async () => {
		const instance = await renderApp();

		instance.stdin.write('l');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('Enter:Run');
		instance.stdin.write('\r');
		await flushInput(4);

		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT LOG');
	});

	it('opens the graph mode options from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('g');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('1:> classic graph');
		expect(instance.lastFrame()).toContain('2:tably graph');
	});

	it('switches the right panel to the tably graph mode', async () => {
		const instance = await renderApp();

		instance.stdin.write('g');
		await flushInput(2);
		instance.stdin.write('2');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('2:> tably graph');

		instance.stdin.write('\r');
		await flushInput(4);

		expect(getLastGraphPanelProps()?.title).toBe('BRANCH GRAPH · TABLY');
		expect(getLastGraphPanelProps()?.items.map((item) => item.text)).toEqual(
			expect.arrayContaining([
				expect.stringContaining('WHEN'),
				expect.stringContaining('2 hours ago'),
				expect.stringContaining('HEAD -> main'),
				expect.stringContaining('abc123')
			])
		);
		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			expect.arrayContaining([
				'log',
				'--graph',
				expect.stringMatching(/^--pretty=format:/)
			]),
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('shows a friendly message when the selected folder is not a git repository', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'status') {
					const error = new Error('fatal: not a git repository') as Error & {
						stderr?: string;
					};
					callback(error, '', 'fatal: not a git repository');
					return;
				}

				callback(null, '', '');
			}
		);

		const {lastFrame} = await renderApp();

		expect(lastFrame()).toContain('Info: This folder is not a Git repository.');
	});

	it('shows a fallback error message for unknown git failures', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'status') {
					callback(42 as unknown as Error, '', '');
					return;
				}

				callback(null, '', '');
			}
		);

		const {lastFrame} = await renderApp();

		expect(lastFrame()).toContain(
			'git status failed: Unknown git command error'
		);
	});

	it('surfaces directory loading failures in the status area', async () => {
		mockReaddir.mockRejectedValueOnce(new Error('permission denied'));

		const {lastFrame} = await renderApp();

		expect(lastFrame()).toContain(
			'Failed to load directories: permission denied'
		);
	});

	it('runs git fetch --prune when pressing r', async () => {
		const instance = await renderApp();

		instance.stdin.write('r');
		await flushInput(2);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['fetch', '--prune'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('opens the git add prompt when pressing a', async () => {
		const instance = await renderApp();

		instance.stdin.write('a');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('1:> git add .');
		expect(instance.lastFrame()).toContain('2:git add [selected file]');
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'git',
			['add', '.'],
			expect.anything(),
			expect.any(Function)
		);
	});

	it('runs git add . after confirming the default add option', async () => {
		const instance = await renderApp();

		instance.stdin.write('a');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(2);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['add', '.'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('runs git add for the selected status entry', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: (error: null, stdout: string, stderr: string) => void
			) => {
				if (_args[0] === 'status') {
					callback(null, '?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);

		const instance = await renderApp();

		instance.stdin.write('a');
		await flushInput(2);
		instance.stdin.write('2');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(2);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['add', '--', 'file.txt'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('opens the submodule update prompt when pressing u', async () => {
		const instance = await renderApp();

		instance.stdin.write('u');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('Update submodules');
		expect(instance.lastFrame()).toContain(
			'On unpushed commits: choose a policy'
		);
		expect(instance.lastFrame()).toContain('1:push first');
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'bash',
			expect.anything(),
			expect.anything(),
			expect.any(Function)
		);
	});

	it('runs the submodule update script with the chosen unpushed-commit policy', async () => {
		const instance = await renderApp();

		instance.stdin.write('u');
		await flushInput(2);
		instance.stdin.write('2');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(2);

		expect(mockExecFile).toHaveBeenCalledWith(
			'bash',
			[
				expect.stringContaining('/scripts/update-git-submodules.sh'),
				'--on-unpushed',
				'continue'
			],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('shows command feedback while git fetch --prune is running and after it completes', async () => {
		let completeCommand: ExecFileCallback | undefined;
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'fetch') {
					completeCommand = callback;
					return;
				}

				if (args[0] === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);
		const instance = await renderApp();

		instance.stdin.write('r');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('Command status: loading');
		expect(instance.lastFrame()).toContain('Run:git fetch --prune');

		completeCommand?.(null, '', '');
		await flushInput(4);

		expect(instance.lastFrame()).toContain('Command status: done');
		expect(instance.lastFrame()).toContain('Done:git fetch --prune');
	});

	it('requires choosing an unpushed-commit policy before running the submodule updater', async () => {
		const instance = await renderApp();

		instance.stdin.write('u');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(instance.lastFrame()).toContain(
			'Choose how to handle unpushed submodule commits before running the updater.'
		);
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'bash',
			expect.anything(),
			expect.anything(),
			expect.any(Function)
		);
	});

	it('shows command feedback while submodule update is running and after it completes', async () => {
		let completeCommand: ExecFileCallback | undefined;
		mockExecFile.mockImplementation(
			(
				command: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (command === 'bash') {
					completeCommand = callback;
					return;
				}

				if (args[0] === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);
		const instance = await renderApp();

		instance.stdin.write('u');
		await flushInput(2);
		instance.stdin.write('1');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('Command status: loading');
		expect(instance.lastFrame()).toContain('Run:update submodules');
		expect(instance.lastFrame()).toContain('Submodule update output');
		expect(instance.lastFrame()).toContain('Running update-git-submodules.sh...');

		completeCommand?.(
			null,
			'INFO: Step 1/6: syncing submodule URLs\nINFO: Step 2/6: checking for unpushed local submodule commits\n',
			'WARN: Continuing without pushing.\n'
		);
		await flushInput(4);

		expect(instance.lastFrame()).toContain('Command status: done');
		expect(instance.lastFrame()).toContain('Done:update submodules');
		expect(instance.lastFrame()).toContain('INFO: Step 1/6: syncing submodule URLs');
		expect(instance.lastFrame()).toContain(
			'INFO: Step 2/6: checking for unpushed local submodule commits'
		);
		expect(instance.lastFrame()).toContain('WARN: Continuing without pushing.');
	});

	it('clears command feedback when switching views', async () => {
		const instance = await renderApp();

		instance.stdin.write('r');
		await flushInput(4);
		expect(instance.lastFrame()).toContain('Done:git fetch --prune');

		instance.stdin.write('d');
		await flushInput(4);

		expect(instance.lastFrame()).toContain('Command status: idle');
		expect(instance.lastFrame()).not.toContain('Done:git fetch --prune');
	});

	it('selects the oneline git log option and runs git log --oneline', async () => {
		const instance = await renderApp();

		instance.stdin.write('l');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('2:--oneline');

		instance.stdin.write('2');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('2:> --oneline');

		instance.stdin.write('\r');
		await flushInput(4);

		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT LOG --oneline');
		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['log', '--oneline'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('supports vim-style navigation inside the git log option bar', async () => {
		const instance = await renderApp();

		instance.stdin.write('l');
		await flushInput(2);

		instance.stdin.write('j');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('2:> --oneline');

		instance.stdin.write('k');
		await flushInput(2);
		expect(instance.lastFrame()).toContain('1:> no command options');
	});

	it('opens git pull options from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('p');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('1:> git pull');
		expect(instance.lastFrame()).toContain('2:git pull origin main');
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'git',
			['pull'],
			expect.anything(),
			expect.any(Function)
		);
	});

	it('runs the default git pull option from keyboard input and surfaces command failures', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'pull') {
					const error = new Error('pull failed') as Error & {stderr?: string};
					callback(error, '', 'fatal: pull failed');
					return;
				}

				if (args[0] === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);
		const instance = await renderApp();

		instance.stdin.write('p');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['pull'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
		expect(instance.lastFrame()).toContain('Command status: error');
		expect(instance.lastFrame()).toContain('fatal: pull failed');
		expect(instance.lastFrame()).toContain('ERROR_STEP:git pull');
		expect(instance.lastFrame()).toContain('ERROR_PANEL:fatal: pull failed');
	});

	it('closes the error detail panel with e after a command failure', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'pull') {
					const error = new Error('pull failed') as Error & {stderr?: string};
					callback(error, '', 'fatal: pull failed');
					return;
				}

				if (args[0] === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);
		const instance = await renderApp();

		instance.stdin.write('p');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(instance.lastFrame()).toContain('ERROR_PANEL:fatal: pull failed');

		instance.stdin.write('e');
		await flushInput(2);

		expect(instance.lastFrame()).not.toContain('ERROR_PANEL:fatal: pull failed');
		expect(instance.lastFrame()).toContain('Command status: error');
	});

	it('runs git pull origin main from the pull options menu', async () => {
		const instance = await renderApp();

		instance.stdin.write('p');
		await flushInput(2);
		instance.stdin.write('2');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['pull', 'origin', 'main'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('runs git pull before git push from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('x');
		await flushInput(4);

		const gitCalls = mockExecFile.mock.calls.filter(([command]) => command === 'git');
		const gitSubcommands = gitCalls.map(([, args]) => args[0]);

		expect(gitSubcommands).toContain('pull');
		expect(gitSubcommands).toContain('push');
		expect(gitSubcommands.indexOf('pull')).toBeLessThan(
			gitSubcommands.indexOf('push')
		);
		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['pull'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['push'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('does not run git push when the pre-push git pull fails', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (args[0] === 'pull') {
					const error = new Error('pull failed') as Error & {stderr?: string};
					callback(error, '', 'fatal: pull failed');
					return;
				}

				if (args[0] === 'status') {
					callback(null, '## main\n?? file.txt\n M changed.js\n', '');
					return;
				}

				callback(null, '', '');
			}
		);
		const instance = await renderApp();

		instance.stdin.write('x');
		await flushInput(4);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['pull'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'git',
			['push'],
			expect.anything(),
			expect.any(Function)
		);
		expect(instance.lastFrame()).toContain('Command status: error');
		expect(instance.lastFrame()).toContain('fatal: pull failed');
	});

	it('returns to the status view with keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('d');
		await flushInput(4);
		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT DIFF');

		instance.stdin.write('s');
		await flushInput(4);
		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT STATUS');
	});

	it('opens a git help input box from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('h');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('Git help args');
		expect(instance.lastFrame()).toContain('Type:git help args');
		expect(instance.lastFrame()).toContain('git help ');
	});

	it('runs git help with typed args from the input box', async () => {
		const instance = await renderApp();

		instance.stdin.write('h');
		await flushInput(2);
		instance.stdin.write('status');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['help', 'status'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
		expect(getLastDirectoryBrowserProps()?.textTitle).toBe('GIT HELP status');
		expect(instance.lastFrame()).toContain('GIT-STATUS(1)');
	});

	it('supports backspace while editing git help args', async () => {
		const instance = await renderApp();

		instance.stdin.write('h');
		await flushInput(2);
		instance.stdin.write('statusx');
		await flushInput(2);
		instance.stdin.write('\u007f');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('git help status');
		expect(instance.lastFrame()).not.toContain('git help statusx');
	});

	it('opens a generated git commit message editor from keyboard input', async () => {
		const instance = await renderApp();

		instance.stdin.write('c');
		await flushInput(4);

		expect(mockGenerateCommitMessageFromStagedChanges).toHaveBeenCalledWith(
			'/home/mpb/Documents/GitHub/repo1'
		);
		expect(instance.lastFrame()).toContain('Git commit message');
		expect(instance.lastFrame()).toContain('Type:git commit message');
		expect(instance.lastFrame()).toContain('feat: add commit flow');
	});

	it('commits the edited Copilot-generated message on enter', async () => {
		const instance = await renderApp();

		instance.stdin.write('c');
		await flushInput(4);
		instance.stdin.write('!');
		await flushInput(2);
		instance.stdin.write('\r');
		await flushInput(4);

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['commit', '-m', 'feat: add commit flow!'],
			expect.objectContaining({
				cwd: '/home/mpb/Documents/GitHub/repo1',
				encoding: 'utf8'
			}),
			expect.any(Function)
		);
	});

	it('supports backspace while editing the git commit message', async () => {
		const instance = await renderApp();

		instance.stdin.write('c');
		await flushInput(4);
		instance.stdin.write('x');
		await flushInput(2);
		instance.stdin.write('\u007f');
		await flushInput(2);

		expect(instance.lastFrame()).toContain('Git commit message');
		expect(instance.lastFrame()).toContain('feat: add commit flow');
		expect(instance.lastFrame()).not.toContain('feat: add commit flowx');
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'git',
			['commit', '-m', expect.any(String)],
			expect.anything(),
			expect.any(Function)
		);
	});

	it('surfaces Copilot commit-generation failures', async () => {
		mockGenerateCommitMessageFromStagedChanges.mockRejectedValueOnce(
			new Error('No staged changes to commit.')
		);
		const instance = await renderApp();

		instance.stdin.write('c');
		await flushInput(4);

		expect(instance.lastFrame()).toContain('Command status: error');
		expect(instance.lastFrame()).toContain('No staged changes to commit.');
	});
});
