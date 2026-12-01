describe('pajussara vendor mirror', () => {
	it('loads the mirrored runtime entrypoints and their transitive imports', async () => {
		await expect(
			import('#pajussara_tui_comp/DirectoryTextBrowserWithStatusBar')
		).resolves.toMatchObject({
			DirectoryTextBrowserWithStatusBar: expect.any(Function)
		});
		await expect(import('#pajussara_tui_comp/StatusBar')).resolves.toMatchObject({
			StatusBar: expect.any(Function)
		});
	});
});
