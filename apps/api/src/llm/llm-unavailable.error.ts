export class LlmUnavailableError extends Error {
  constructor(message = 'LLM provider unavailable') {
    super(message);
    this.name = 'LlmUnavailableError';
  }
}
