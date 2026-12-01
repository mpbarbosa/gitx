/**
 * Local re-export surface for the generated olinda Copilot SDK CDN mirror.
 *
 * Import only the runtime-safe modules needed by gitx so the app does not
 * eagerly load upstream exports that still depend on npm-installed packages.
 */
export {CopilotClient} from '#olinda_copilot_sdk.ts/core/completions_client';
export {
	APIError,
	AuthenticationError,
	CopilotSDKError
} from '#olinda_copilot_sdk.ts/core/errors';
export {
	createSystemMessage,
	createUserMessage
} from '#olinda_copilot_sdk.ts/utils/messages';
