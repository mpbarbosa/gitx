import {execFileSync} from 'node:child_process';
import {
	accessSync,
	constants,
	mkdtempSync,
	mkdirSync,
	rmSync,
	writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, dirname, join, resolve} from 'node:path';

function resolveExecutable(command: string): string | null {
	const pathValue = process.env.PATH;

	if (!pathValue) {
		return null;
	}

	const executableExtensions =
		process.platform === 'win32'
			? process.env.PATHEXT?.split(';').filter(Boolean) ?? [
					'.COM',
					'.EXE',
					'.BAT',
					'.CMD'
				]
			: [''];

	for (const pathEntry of pathValue.split(delimiter).filter(Boolean)) {
		for (const extension of executableExtensions) {
			const candidate = join(pathEntry, `${command}${extension}`);

			if (isExecutable(candidate)) {
				return candidate;
			}
		}
	}

	return null;
}

function isExecutable(filePath: string): boolean {
	try {
		accessSync(filePath, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

const gitBinary = resolveExecutable('git');
const bashBinary = resolveExecutable('bash');
const hasRequiredExecutables = Boolean(gitBinary && bashBinary);
const describeIfExecutablesAvailable = hasRequiredExecutables
	? describe
	: describe.skip;
const commandPath = hasRequiredExecutables
	? [dirname(gitBinary), dirname(bashBinary), process.env.PATH]
			.filter((value): value is string => Boolean(value))
			.join(delimiter)
	: process.env.PATH ?? '';

function requireExecutable(
	command: 'git' | 'bash',
	filePath: string | null
): string {
	if (filePath) {
		return filePath;
	}

	throw new Error(`Unable to resolve executable: ${command}`);
}

function runGit(args: string[], cwd: string, env: NodeJS.ProcessEnv): string {
	return execFileSync(requireExecutable('git', gitBinary), args, {
		cwd,
		env,
		encoding: 'utf8'
	});
}

function runScript(cwd: string, env: NodeJS.ProcessEnv): string {
	return execFileSync(
		requireExecutable('bash', bashBinary),
		[
			resolve(
				'/home/mpb/Documents/GitHub/gitx/scripts/update-git-submodules.sh'
			),
			'--on-unpushed',
			'push'
		],
		{
			cwd,
			env,
			encoding: 'utf8',
			stdio: ['ignore', 'pipe', 'pipe']
		}
	);
}

describeIfExecutablesAvailable('update-git-submodules.sh', () => {
	let sandboxPath = '';
	let homePath = '';
	let env: NodeJS.ProcessEnv;

	beforeEach(() => {
		sandboxPath = mkdtempSync(join(tmpdir(), 'gitx-submodules-'));
		homePath = join(sandboxPath, 'home');
		mkdirSync(homePath);
		env = {
			...process.env,
			HOME: homePath,
			PATH: commandPath,
			GIT_TERMINAL_PROMPT: '0'
		};

		runGit(['config', '--global', 'user.name', 'Gitx Test'], sandboxPath, env);
		runGit(
			['config', '--global', 'user.email', 'gitx@example.com'],
			sandboxPath,
			env
		);
		runGit(
			['config', '--global', 'protocol.file.allow', 'always'],
			sandboxPath,
			env
		);
	});

	afterEach(() => {
		rmSync(sandboxPath, {recursive: true, force: true});
	});

	it('rebases local submodule commits onto the latest remote branch before pushing', () => {
		const remoteSubmodulePath = join(sandboxPath, 'remote-submodule.git');
		const remoteParentPath = join(sandboxPath, 'remote-parent.git');
		const seedSubmodulePath = join(sandboxPath, 'seed-submodule');
		const parentWorktreePath = join(sandboxPath, 'parent-worktree');
		const remoteAdvancePath = join(sandboxPath, 'remote-advance');
		const submodulePath = join(parentWorktreePath, 'deps/core');

		runGit(['init', '--bare', '--initial-branch=main', remoteSubmodulePath], sandboxPath, env);
		runGit(['clone', remoteSubmodulePath, seedSubmodulePath], sandboxPath, env);
		writeFileSync(join(seedSubmodulePath, 'module.txt'), 'initial\n');
		runGit(['add', 'module.txt'], seedSubmodulePath, env);
		runGit(['commit', '-m', 'initial submodule commit'], seedSubmodulePath, env);
		runGit(['push', 'origin', 'main'], seedSubmodulePath, env);

		runGit(['init', '--bare', '--initial-branch=main', remoteParentPath], sandboxPath, env);
		runGit(['clone', remoteParentPath, parentWorktreePath], sandboxPath, env);
		runGit(
			[
				'-c',
				'protocol.file.allow=always',
				'submodule',
				'add',
				remoteSubmodulePath,
				'deps/core'
			],
			parentWorktreePath,
			env
		);
		runGit(['commit', '-am', 'add submodule'], parentWorktreePath, env);
		runGit(['push', 'origin', 'main'], parentWorktreePath, env);

		runGit(['clone', remoteSubmodulePath, remoteAdvancePath], sandboxPath, env);
		writeFileSync(join(remoteAdvancePath, 'remote.txt'), 'remote\n');
		runGit(['add', 'remote.txt'], remoteAdvancePath, env);
		runGit(['commit', '-m', 'remote advance'], remoteAdvancePath, env);
		runGit(['push', 'origin', 'main'], remoteAdvancePath, env);

		writeFileSync(join(submodulePath, 'local.txt'), 'local\n');
		runGit(['add', 'local.txt'], submodulePath, env);
		runGit(['commit', '-m', 'local advance'], submodulePath, env);

		const output = runScript(parentWorktreePath, env);
		const remoteLog = runGit(
			['--no-pager', 'log', '--oneline', 'main', '-2'],
			remoteSubmodulePath,
			env
		);
		const parentLog = runGit(
			['--no-pager', 'log', '--oneline', 'main', '-1'],
			parentWorktreePath,
			env
		);

		expect(output).toContain('Rebasing deps/core onto origin/main');
		expect(output).toContain('Pushing deps/core to origin/main');
		expect(remoteLog).toContain('local advance');
		expect(remoteLog).toContain('remote advance');
		expect(parentLog).toContain('chore: update deps/core submodule');
	});
});
