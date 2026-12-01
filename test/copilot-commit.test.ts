import {jest} from '@jest/globals';

const mockExecFile = jest.fn();
const mockCopilotClient = jest.fn();
const mockCreateSystemMessage = jest.fn((content: string) => ({
	role: 'system',
	content
}));
const mockCreateUserMessage = jest.fn((content: string) => ({
	role: 'user',
	content
}));

class MockCopilotSdkError extends Error {}
class MockAuthenticationError extends MockCopilotSdkError {}
class MockApiError extends MockCopilotSdkError {
	readonly status?: number;

	constructor(message: string, status?: number) {
		super(message);
		this.status = status;
	}
}

type ExecFileCallback = (
	error: Error | null,
	stdout: string,
	stderr: string
) => void;

jest.unstable_mockModule('node:child_process', () => ({
	execFile: mockExecFile,
	default: {
		execFile: mockExecFile
	}
}));

jest.unstable_mockModule('../src/olinda-cdn', () => ({
	APIError: MockApiError,
	AuthenticationError: MockAuthenticationError,
	CopilotClient: mockCopilotClient,
	createSystemMessage: mockCreateSystemMessage,
	createUserMessage: mockCreateUserMessage
}));

const {
	buildCommitMessagePrompt,
	generateCommitMessageFromStagedChanges,
	normalizeCommitMessage,
	resolveCopilotToken
} = await import('../src/copilot-commit');

describe('copilot-commit helpers', () => {
	beforeEach(() => {
		jest.clearAllMocks();

		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (_cmd === 'copilot') {
					callback(null, 'feat: add generated commit flow\n', '');
					return;
				}

				callback(null, 'diff --git a/file b/file\n+added line\n', '');
			}
		);

		mockCopilotClient.mockImplementation(() => ({
			complete: jest.fn(async () => ({
				choices: [{message: {content: 'feat: add generated commit flow'}}]
			}))
		}));
	});

	it('resolves Copilot tokens in priority order', () => {
		expect(resolveCopilotToken({COPILOT_GITHUB_TOKEN: 'copilot-gh'})).toBe(
			'copilot-gh'
		);
		expect(resolveCopilotToken({GITHUB_COPILOT_TOKEN: 'github-copilot'})).toBe(
			'github-copilot'
		);
		expect(resolveCopilotToken({COPILOT_TOKEN: 'copilot-direct'})).toBe(
			'copilot-direct'
		);
		expect(resolveCopilotToken({})).toBeNull();
	});

	it('ignores blank Copilot token environment values', () => {
		expect(
			resolveCopilotToken({
				COPILOT_GITHUB_TOKEN: '   ',
				GITHUB_COPILOT_TOKEN: '',
				COPILOT_TOKEN: 'copilot-direct'
			})
		).toBe('copilot-direct');
	});

	it('normalizes model output down to a single commit subject', () => {
		expect(normalizeCommitMessage('  "feat: add commit flow"  ')).toBe(
			'feat: add commit flow'
		);
		expect(
			normalizeCommitMessage('\n\nfeat: add commit flow\n\nbody line\n')
		).toBe('feat: add commit flow');
	});

	it('builds a single-line commit prompt from the staged diff', () => {
		const prompt = buildCommitMessagePrompt(
			'diff --git a/file b/file\n+added\n'
		);

		expect(prompt).toContain(
			'Write a single-line git commit subject for these staged changes.'
		);
		expect(prompt).toContain('Staged diff:');
		expect(prompt).toContain('+added');
	});

	it('generates a normalized commit message from staged changes', async () => {
		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).resolves.toBe('feat: add generated commit flow');

		expect(mockExecFile).toHaveBeenCalledWith(
			'git',
			['diff', '--cached', '--no-ext-diff', '--unified=0', '--no-color'],
			expect.objectContaining({cwd: '/repo', encoding: 'utf8'}),
			expect.any(Function)
		);
		expect(mockExecFile).not.toHaveBeenCalledWith(
			'copilot',
			expect.anything(),
			expect.anything(),
			expect.any(Function)
		);
		expect(mockCopilotClient).toHaveBeenCalledWith({token: 'token'});
		expect(mockCreateSystemMessage).toHaveBeenCalled();
		expect(mockCreateUserMessage).toHaveBeenCalled();
	});

	it('falls back to the Copilot CLI when no explicit Copilot token is configured', async () => {
		await expect(
			generateCommitMessageFromStagedChanges('/repo', {})
		).resolves.toBe('feat: add generated commit flow');

		expect(mockExecFile).toHaveBeenCalledWith(
			'copilot',
			[
				'-p',
				buildCommitMessagePrompt('diff --git a/file b/file\n+added line\n'),
				'-s',
				'--allow-all-tools',
				'--no-custom-instructions',
				'--add-dir',
				'/repo'
			],
			expect.objectContaining({cwd: '/repo', encoding: 'utf8'}),
			expect.any(Function)
		);
		expect(mockCopilotClient).not.toHaveBeenCalled();
	});

	it('fails clearly when no Copilot token is configured', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (_cmd === 'git') {
					callback(null, 'diff --git a/file b/file\n+added line\n', '');
					return;
				}

				callback(
					new Error(
						'Authentication required. Run `copilot login` to continue.'
					),
					'',
					'Authentication required. Run `copilot login` to continue.'
				);
			}
		);

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {})
		).rejects.toThrow(
			'Missing Copilot access token. Set COPILOT_GITHUB_TOKEN, GITHUB_COPILOT_TOKEN, or COPILOT_TOKEN, or sign in with `copilot login`. The Copilot CLI fallback can also use GH_TOKEN or GITHUB_TOKEN from its environment.'
		);
	});

	it('fails clearly when there are no staged changes', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				callback(null, '', '');
			}
		);

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow('No staged changes to commit.');
	});

	it('surfaces git failures while reading staged changes', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				callback(new Error('failed'), '', 'fatal: not a git repository');
			}
		);

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow('fatal: not a git repository');
	});

	it('translates Copilot authentication failures', async () => {
		mockCopilotClient.mockImplementation(() => ({
			complete: jest.fn(async () => {
				throw new MockAuthenticationError('Invalid or expired token');
			})
		}));

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow(
			'Copilot authentication failed: invalid or expired token.'
		);
	});

	it('translates Copilot 403 API failures into an actionable message', async () => {
		mockCopilotClient.mockImplementation(() => ({
			complete: jest.fn(async () => {
				throw new MockApiError('API request failed: Forbidden', 403);
			})
		}));

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow(
			'Copilot access forbidden: provide a GitHub account with an active Copilot entitlement or an explicit Copilot access token. gitx can use `copilot login` or GH_TOKEN/GITHUB_TOKEN through the Copilot CLI fallback, but plain GitHub tokens are not sent directly to the completions API.'
		);
	});

	it('translates Copilot CLI 403 failures into an actionable message', async () => {
		mockExecFile.mockImplementation(
			(
				_cmd: string,
				_args: string[],
				_options: unknown,
				callback: ExecFileCallback
			) => {
				if (_cmd === 'git') {
					callback(null, 'diff --git a/file b/file\n+added line\n', '');
					return;
				}

				callback(new Error('HTTP 403: Forbidden'), '', 'HTTP 403: Forbidden');
			}
		);

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {})
		).rejects.toThrow(
			'Copilot access forbidden: provide a GitHub account with an active Copilot entitlement or an explicit Copilot access token. gitx can use `copilot login` or GH_TOKEN/GITHUB_TOKEN through the Copilot CLI fallback, but plain GitHub tokens are not sent directly to the completions API.'
		);
	});

	it('translates non-403 Copilot API failures', async () => {
		mockCopilotClient.mockImplementation(() => ({
			complete: jest.fn(async () => {
				throw new MockApiError('API request failed: Bad Request', 400);
			})
		}));

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow(
			'Copilot request failed: API request failed: Bad Request'
		);
	});

	it('fails when Copilot returns an empty message', async () => {
		mockCopilotClient.mockImplementation(() => ({
			complete: jest.fn(async () => ({
				choices: [{message: {content: '   \n'}}]
			}))
		}));

		await expect(
			generateCommitMessageFromStagedChanges('/repo', {
				COPILOT_GITHUB_TOKEN: 'token'
			})
		).rejects.toThrow('Copilot returned an empty commit message.');
	});
});
