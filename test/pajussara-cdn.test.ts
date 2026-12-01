import {jest} from '@jest/globals';
import type {
	DirectoryTextBrowserPane,
	DirectoryTextBrowserProps,
	DirectoryTextBrowserWithStatusBarProps,
	ErrorDetailPanelError,
	ErrorDetailPanelProps,
	StatusBarHint,
	StatusBarProps,
	TextListItem,
	TextListPanelProps
} from '../src/pajussara-cdn';

const directoryTextBrowserMock = function DirectoryTextBrowser() {
	return null;
};

const directoryTextBrowserWithStatusBarMock =
	function DirectoryTextBrowserWithStatusBar() {
		return null;
	};

const errorDetailPanelMock = function ErrorDetailPanel() {
	return null;
};

const statusBarMock = function StatusBar() {
	return null;
};

const textListPanelMock = function TextListPanel() {
	return null;
};

jest.unstable_mockModule('#pajussara_tui_comp/DirectoryTextBrowser', () => ({
	DirectoryTextBrowser: directoryTextBrowserMock
}));

jest.unstable_mockModule(
	'#pajussara_tui_comp/DirectoryTextBrowserWithStatusBar',
	() => ({
		DirectoryTextBrowserWithStatusBar: directoryTextBrowserWithStatusBarMock
	})
);

jest.unstable_mockModule('#pajussara_tui_comp/ErrorDetailPanel', () => ({
	ErrorDetailPanel: errorDetailPanelMock
}));

jest.unstable_mockModule('#pajussara_tui_comp/StatusBar', () => ({
	StatusBar: statusBarMock
}));

jest.unstable_mockModule('#pajussara_tui_comp/TextListPanel', () => ({
	TextListPanel: textListPanelMock
}));

describe('pajussara-cdn exports', () => {
	beforeEach(() => {
		jest.resetModules();
	});

	it('exports the expected runtime symbols', async () => {
		const pajussaraCdn = await import('../src/pajussara-cdn');

		expect(pajussaraCdn.DirectoryTextBrowser).toBe(directoryTextBrowserMock);
		expect(pajussaraCdn.DirectoryTextBrowserWithStatusBar).toBe(
			directoryTextBrowserWithStatusBarMock
		);
		expect(pajussaraCdn.ErrorDetailPanel).toBe(errorDetailPanelMock);
		expect(pajussaraCdn.StatusBar).toBe(statusBarMock);
		expect(pajussaraCdn.TextListPanel).toBe(textListPanelMock);
	});

	it('does not expose unexpected runtime exports', async () => {
		const pajussaraCdn = await import('../src/pajussara-cdn');

		expect(Object.keys(pajussaraCdn).sort()).toEqual(
			[
				'DirectoryTextBrowser',
				'DirectoryTextBrowserWithStatusBar',
				'ErrorDetailPanel',
				'StatusBar',
				'TextListPanel'
			].sort()
		);
		expect('NotARealExport' in pajussaraCdn).toBe(false);
	});

	it('allows the public type exports to be referenced', () => {
		const props: DirectoryTextBrowserProps = {} as DirectoryTextBrowserProps;
		const pane: DirectoryTextBrowserPane = {} as DirectoryTextBrowserPane;
		const withStatusBarProps: DirectoryTextBrowserWithStatusBarProps =
			{} as DirectoryTextBrowserWithStatusBarProps;
		const errorDetailPanelError: ErrorDetailPanelError =
			{} as ErrorDetailPanelError;
		const errorDetailPanelProps: ErrorDetailPanelProps =
			{} as ErrorDetailPanelProps;
		const statusBarHint: StatusBarHint = {} as StatusBarHint;
		const statusBarProps: StatusBarProps = {} as StatusBarProps;
		const textListItem: TextListItem = {} as TextListItem;
		const textListPanelProps: TextListPanelProps = {} as TextListPanelProps;

		expect(props).toBeDefined();
		expect(pane).toBeDefined();
		expect(withStatusBarProps).toBeDefined();
		expect(errorDetailPanelError).toBeDefined();
		expect(errorDetailPanelProps).toBeDefined();
		expect(statusBarHint).toBeDefined();
		expect(statusBarProps).toBeDefined();
		expect(textListItem).toBeDefined();
		expect(textListPanelProps).toBeDefined();
	});
});
