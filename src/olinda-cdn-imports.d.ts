declare module '#olinda_copilot_sdk.ts/core/completions_client' {
	export type MessageRole = 'system' | 'user' | 'assistant' | 'function';

	export interface Message {
		role: MessageRole;
		content: string;
		name?: string;
	}

	export interface CompletionChoice {
		message: Message;
	}

	export interface CompletionResponse {
		choices: CompletionChoice[];
	}

	export interface ClientOptions {
		token: string;
		baseUrl?: string;
		model?: string;
	}

	export class CopilotClient {
		constructor(options: ClientOptions);
		complete(
			messages: Message[],
			options?: Record<string, unknown>
		): Promise<CompletionResponse>;
	}
}

declare module '#olinda_copilot_sdk.ts/core/errors' {
	export class CopilotSDKError extends Error {}
	export class AuthenticationError extends CopilotSDKError {}
	export class APIError extends CopilotSDKError {
		readonly status?: number;
		readonly statusCode?: number;
	}
}

declare module '#olinda_copilot_sdk.ts/utils/messages' {
	import type {Message} from '#olinda_copilot_sdk.ts/core/completions_client';

	export function createSystemMessage(content: string): Message;
	export function createUserMessage(content: string): Message;
}
