import {jest} from '@jest/globals';

const copilotClientMock = function CopilotClient() {
	return null;
};

const authenticationErrorMock = class AuthenticationError extends Error {};
const apiErrorMock = class APIError extends Error {};
const copilotSdkErrorMock = class CopilotSDKError extends Error {};

const createSystemMessageMock = jest.fn((content: string) => ({
	role: 'system',
	content
}));

const createUserMessageMock = jest.fn((content: string) => ({
	role: 'user',
	content
}));

jest.unstable_mockModule(
	'#olinda_copilot_sdk.ts/core/completions_client',
	() => ({
		CopilotClient: copilotClientMock
	})
);

jest.unstable_mockModule('#olinda_copilot_sdk.ts/core/errors', () => ({
	AuthenticationError: authenticationErrorMock,
	APIError: apiErrorMock,
	CopilotSDKError: copilotSdkErrorMock
}));

jest.unstable_mockModule('#olinda_copilot_sdk.ts/utils/messages', () => ({
	createSystemMessage: createSystemMessageMock,
	createUserMessage: createUserMessageMock
}));

describe('olinda-cdn exports', () => {
	beforeEach(() => {
		jest.resetModules();
	});

	it('exports the expected runtime symbols', async () => {
		const olindaCdn = await import('../src/olinda-cdn');

		expect(olindaCdn.CopilotClient).toBe(copilotClientMock);
		expect(olindaCdn.AuthenticationError).toBe(authenticationErrorMock);
		expect(olindaCdn.APIError).toBe(apiErrorMock);
		expect(olindaCdn.CopilotSDKError).toBe(copilotSdkErrorMock);
		expect(olindaCdn.createSystemMessage).toBe(createSystemMessageMock);
		expect(olindaCdn.createUserMessage).toBe(createUserMessageMock);
	});

	it('does not expose unexpected runtime exports', async () => {
		const olindaCdn = await import('../src/olinda-cdn');

		expect(Object.keys(olindaCdn).sort()).toEqual(
			[
				'APIError',
				'AuthenticationError',
				'CopilotClient',
				'CopilotSDKError',
				'createSystemMessage',
				'createUserMessage'
			].sort()
		);
		expect('NotARealExport' in olindaCdn).toBe(false);
	});
});
