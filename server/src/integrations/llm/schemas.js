/**
 * Strict Zod validation for external LLM provider HTTP response envelopes
 * and extracted exercise text payloads.
 */
import { z } from 'zod';

export const openAiEnvelopeSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().min(1),
        }),
      }),
    )
    .min(1),
});

export const geminiEnvelopeSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({
          parts: z
            .array(
              z.object({
                text: z.string().min(1),
              }),
            )
            .min(1),
        }),
      }),
    )
    .min(1),
});

export const generatedTextPayloadSchema = z.object({
  text: z.string().min(1),
});

/** Strip optional markdown code fences before attempting JSON parsing. */
function stripCodeFence(raw) {
  const trimmed = raw.trim();
  const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return match ? match[1].trim() : trimmed;
}

/**
 * Validate a provider's JSON envelope and extract the candidate exercise text.
 * Rejects malformed envelopes or empty payloads without throwing.
 * @param {'openai'|'gemini'} provider Configured LLM provider family.
 * @param {unknown} rawBody Parsed JSON response from the provider.
 * @returns {{ok: true, text: string} | {ok: false, errorCode: string, message: string}}
 */
export function extractGeneratedText(provider, rawBody) {
  let content;

  if (provider === 'openai') {
    const parsed = openAiEnvelopeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'MALFORMED_ENVELOPE',
        message: 'Provider response did not match OpenAI chat completion schema',
      };
    }
    content = parsed.data.choices[0].message.content;
  } else if (provider === 'gemini') {
    const parsed = geminiEnvelopeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'MALFORMED_ENVELOPE',
        message: 'Provider response did not match Gemini generateContent schema',
      };
    }
    content = parsed.data.candidates[0].content.parts[0].text;
  } else {
    return {
      ok: false,
      errorCode: 'UNSUPPORTED_PROVIDER',
      message: `Unsupported LLM provider: ${String(provider)}`,
    };
  }

  const candidate = stripCodeFence(content);
  if (candidate.startsWith('{')) {
    try {
      const parsedJson = JSON.parse(candidate);
      const payload = generatedTextPayloadSchema.safeParse(parsedJson);
      if (!payload.success) {
        return {
          ok: false,
          errorCode: 'MALFORMED_PAYLOAD',
          message: 'Generated JSON payload did not contain a valid text field',
        };
      }
      return { ok: true, text: payload.data.text.trim() };
    } catch {
      return {
        ok: false,
        errorCode: 'MALFORMED_JSON',
        message: 'Generated content looked like JSON but failed to parse',
      };
    }
  }

  const normalized = candidate.trim();
  if (!normalized) {
    return {
      ok: false,
      errorCode: 'EMPTY_TEXT',
      message: 'Generated text was empty',
    };
  }
  return { ok: true, text: normalized };
}
