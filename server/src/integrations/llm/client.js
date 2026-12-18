/**
 * Bounded server-only LLM HTTP client.
 * Supports OpenAI-compatible endpoints (OpenAI, Groq, OpenRouter, NVIDIA NIM)
 * and Google Gemini generateContent with strict timeouts and secret isolation.
 */
import { buildGenerationPrompt } from './prompts.js';
import { extractGeneratedText } from './schemas.js';

const DEFAULT_BASE_URLS = Object.freeze({
  openai: 'https://api.openai.com/v1',
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
});

const DEFAULT_MODELS = Object.freeze({
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.0-flash',
});

/**
 * Create a bounded LLM client from server-only configuration.
 * @param {object} [options]
 * @param {object} [options.config] Server environment configuration.
 * @param {Function} [options.fetchImpl] Injectable fetch implementation for tests.
 * @param {Function} [options.now] Injectable millisecond clock.
 * @returns {object} Client with `isConfigured` and `generate`.
 */
export function createLlmClient({
  config = {},
  fetchImpl = globalThis.fetch,
  now = () => Date.now(),
} = {}) {
  const provider = config.LLM_PROVIDER ?? 'none';
  const apiKey = typeof config.LLM_API_KEY === 'string' ? config.LLM_API_KEY.trim() : '';
  const model = config.LLM_MODEL?.trim() || DEFAULT_MODELS[provider] || '';
  const baseUrl = (config.LLM_BASE_URL?.trim() || DEFAULT_BASE_URLS[provider] || '').replace(/\/+$/, '');
  const defaultTimeoutMs = config.LLM_TIMEOUT_MS ?? 4000;
  const isConfigured = provider !== 'none' && apiKey.length > 0 && typeof fetchImpl === 'function';

  return {
    provider,
    model: isConfigured ? model : null,
    isConfigured,

    /**
     * Request a single bounded completion for the given generation spec.
     * Never retries network errors/timeouts/rate limits and never leaks credentials.
     * @param {object} params
     * @param {object} params.spec Validated generation spec.
     * @param {Array<object>} [params.feedback] Validation errors from prior attempt.
     * @param {number} [params.timeoutMs] Remaining budget timeout in milliseconds.
     * @returns {Promise<object>} Structured generation outcome.
     */
    async generate({ spec, feedback = [], wordBank = [], timeoutMs = defaultTimeoutMs }) {
      if (!isConfigured) {
        return {
          ok: false,
          outcome: 'no_credentials',
          provider,
          model: null,
          durationMs: 0,
          errorCode: 'NO_CREDENTIALS',
        };
      }

      const startedAt = now();
      const boundedTimeoutMs = Math.max(1, Math.min(defaultTimeoutMs, timeoutMs));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), boundedTimeoutMs);

      try {
        const { systemPrompt, userPrompt } = buildGenerationPrompt({ spec, feedback, wordBank });
        let url;
        let headers;
        let payload;

        if (provider === 'openai') {
          url = `${baseUrl}/chat/completions`;
          headers = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          };
          payload = {
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: userPrompt },
            ],
            temperature: 0.4,
            max_tokens: model.startsWith('openai/gpt-oss') ? 4096 : 2048,
            response_format: { type: 'json_object' },
            ...(model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {}),
            ...(model.startsWith('qwen/qwen3') ? { reasoning_effort: 'none' } : {}),
          };
        } else {
          url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
          headers = {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          };
          payload = {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
            generationConfig: { temperature: 0.4 },
          };
        }

        const response = await fetchImpl(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
        });
        const durationMs = Math.max(0, now() - startedAt);

        if (response.status === 429) {
          return {
            ok: false,
            outcome: 'rate_limited',
            provider,
            model,
            durationMs,
            errorCode: 'HTTP_429',
          };
        }

        if (!response.ok) {
          return {
            ok: false,
            outcome: 'provider_error',
            provider,
            model,
            durationMs,
            errorCode: `HTTP_${response.status}`,
          };
        }

        let rawBody;
        try {
          rawBody = await response.json();
        } catch {
          return {
            ok: false,
            outcome: 'malformed_response',
            provider,
            model,
            durationMs,
            errorCode: 'INVALID_JSON',
          };
        }

        const extracted = extractGeneratedText(provider, rawBody);
        if (!extracted.ok) {
          return {
            ok: false,
            outcome: 'malformed_response',
            provider,
            model,
            durationMs,
            errorCode: extracted.errorCode,
          };
        }

        return {
          ok: true,
          outcome: 'llm_success',
          text: extracted.text,
          provider,
          model,
          durationMs,
        };
      } catch (error) {
        const durationMs = Math.max(0, now() - startedAt);
        if (error?.name === 'AbortError') {
          return {
            ok: false,
            outcome: 'timeout',
            provider,
            model,
            durationMs,
            errorCode: 'TIMEOUT',
          };
        }
        return {
          ok: false,
          outcome: 'provider_error',
          provider,
          model,
          durationMs,
          errorCode: 'NETWORK_ERROR',
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
