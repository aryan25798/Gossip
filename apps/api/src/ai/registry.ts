import type { AiCapability, AiModelCapabilities, AiProviderId, AiProviderPreference } from '@gossip/shared';
import { ServiceUnavailableError } from '../plugins/errorHandler.js';

const MODEL_CATALOG: Record<string, AiModelCapabilities> = {
    'gpt-4o-mini': {
        provider: 'openai',
        model: 'gpt-4o-mini',
        label: 'GPT-4o mini',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: true,
        audioInput: true,
        contextWindow: 128_000,
    },
    'gpt-4.1-mini': {
        provider: 'openai',
        model: 'gpt-4.1-mini',
        label: 'GPT-4.1 mini',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: true,
        audioInput: true,
        contextWindow: 1_047_576,
    },
    'gpt-4o': {
        provider: 'openai',
        model: 'gpt-4o',
        label: 'GPT-4o',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: true,
        audioInput: true,
        contextWindow: 128_000,
    },
    'gemini-2.5-flash': {
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: false,
        audioInput: true,
        contextWindow: 1_048_576,
    },
    'gemini-2.5-pro': {
        provider: 'gemini',
        model: 'gemini-2.5-pro',
        label: 'Gemini 2.5 Pro',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: false,
        audioInput: true,
        contextWindow: 1_048_576,
    },
    'gemini-2.0-flash': {
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        label: 'Gemini 2.0 Flash',
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: false,
        audioInput: true,
        contextWindow: 1_048_576,
    },
};

export function getModelCapabilities(provider: AiProviderId, model: string): AiModelCapabilities {
    const known = MODEL_CATALOG[model];
    if (known && known.provider === provider) return known;
    return {
        provider,
        model,
        label: model,
        text: true,
        streaming: true,
        tools: true,
        structuredOutput: true,
        vision: true,
        imageGeneration: provider === 'openai',
        audioInput: true,
        contextWindow: 128_000,
    };
}

export function resolveProviderOrder(input: {
    requestedProvider?: AiProviderPreference;
    capability: AiCapability;
    available: Array<{ provider: AiProviderId; model: string }>;
    defaultProvider: AiProviderPreference;
    fallbackEnabled: boolean;
}): AiProviderId[] {
    if (input.available.length === 0) {
        throw new ServiceUnavailableError(
            'No AI provider is configured. Set OPENAI_API_KEY and/or GEMINI_API_KEY on the server.',
            'AI_UNCONFIGURED'
        );
    }

    const capable = input.available.filter((entry) => {
        const caps = getModelCapabilities(entry.provider, entry.model);
        return Boolean(caps[input.capability]);
    });

    if (capable.length === 0) {
        throw new ServiceUnavailableError(
            `None of the configured AI providers support the "${input.capability}" capability.`,
            'CAPABILITY_UNSUPPORTED'
        );
    }

    const availableIds = new Set(capable.map((c) => c.provider));
    const preferred =
        input.requestedProvider && input.requestedProvider !== 'auto'
            ? input.requestedProvider
            : input.defaultProvider !== 'auto'
            ? input.defaultProvider
            : null;

    const order: AiProviderId[] = [];
    if (preferred && availableIds.has(preferred)) {
        order.push(preferred);
    } else if (preferred && !input.fallbackEnabled) {
        throw new ServiceUnavailableError(
            `Requested AI provider "${preferred}" is not configured or does not support "${input.capability}".`,
            'PROVIDER_UNAVAILABLE'
        );
    }

    for (const candidate of capable) {
        if (!order.includes(candidate.provider)) {
            if (order.length === 0 || input.fallbackEnabled) {
                order.push(candidate.provider);
            }
        }
    }

    return order;
}
