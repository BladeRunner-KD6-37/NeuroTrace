const env = require('../config/env');

const DEFAULT_TIMEOUT_MS = 4500;

class LLMUnavailableError extends Error {
  constructor(message = 'The language model service is unavailable') {
    super(message);
    this.name = 'LLMUnavailableError';
    this.code = 'LLM_UNAVAILABLE';
  }
}

async function chatCompletion({
  messages,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  responseFormat = { type: 'json_object' },
}) {
  if (!env.LLM_API_KEY) {
    throw new LLMUnavailableError('LLM_API_KEY is not configured');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const requestBody = {
      model: env.LLM_MODEL,
      messages,
      temperature: 0,
    };
    if (responseFormat) {
      requestBody.response_format = responseFormat;
    }

    const response = await fetch(`${env.LLM_BASE_URL.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.LLM_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new LLMUnavailableError(`LLM request failed with status ${response.status}`);
    }

    const result = await response.json();
    const content = result && result.choices && result.choices[0] &&
      result.choices[0].message && result.choices[0].message.content;
    if (typeof content !== 'string') {
      throw new LLMUnavailableError('LLM response did not contain message content');
    }
    return content;
  } catch (error) {
    if (error instanceof LLMUnavailableError) {
      throw error;
    }
    throw new LLMUnavailableError(
      error && error.name === 'AbortError'
        ? 'LLM request timed out'
        : 'LLM request could not be completed',
    );
  } finally {
    clearTimeout(timeout);
  }
}

module.exports = { LLMUnavailableError, chatCompletion };
