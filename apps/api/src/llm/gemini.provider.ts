import axios, { type AxiosInstance } from 'axios';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmUnavailableError } from './llm-unavailable.error.js';
import type { GenerateJsonInput, LlmProvider } from './llm-provider.interface.js';

@Injectable()
export class GeminiProvider implements LlmProvider {
  private readonly logger = new Logger(GeminiProvider.name);
  private readonly client: AxiosInstance;
  private readonly apiKey: string | undefined;
  private readonly model: string;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>('GEMINI_API_KEY');
    this.model = config.get<string>('GEMINI_MODEL') ?? '';
    this.client = axios.create({ timeout: 20000 });
  }

  async generateJson<T>(input: GenerateJsonInput): Promise<T> {
    const startedAt = Date.now();
    if (!this.apiKey || !this.model) {
      this.logFailure(input.purpose, undefined, Date.now() - startedAt);
      throw new LlmUnavailableError('Gemini is not configured');
    }
    let attempts = 0;
    while (true) {
      attempts++;
      try {
        const response = await this.client.post(
          `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent`,
          {
            systemInstruction: { parts: [{ text: input.system }] },
            contents: [{ role: 'user', parts: [{ text: input.user }] }],
            generationConfig: {
              responseMimeType: 'application/json',
              responseSchema: input.schema,
              temperature: 0.2,
              maxOutputTokens: input.maxOutputTokens ?? 2048,
            },
          },
          { headers: { 'x-goog-api-key': this.apiKey } },
        );
        const text = response.data?.candidates?.[0]?.content?.parts?.[0]?.text;
        try {
          const result = JSON.parse(text);
          this.logSuccess(input.purpose, response.status, Date.now() - startedAt, response.data?.usageMetadata);
          return result as T;
        } catch {
          this.logFailure(input.purpose, response.status, Date.now() - startedAt);
          throw new LlmUnavailableError('Gemini returned invalid JSON');
        }
      } catch (error) {
        if (error instanceof LlmUnavailableError) throw error;
        const status = axios.isAxiosError(error) ? error.response?.status : undefined;
        const timedOut = axios.isAxiosError(error) && (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT');
        if (status === 429 || (status !== undefined && status < 500)) {
          this.logFailure(input.purpose, status, Date.now() - startedAt);
          throw new LlmUnavailableError();
        }
        if ((status !== undefined && status >= 500 || timedOut) && attempts < 2) continue;
        this.logFailure(input.purpose, status, Date.now() - startedAt);
        throw new LlmUnavailableError();
      }
    }
  }

  private logSuccess(purpose: string, status: number, duration: number, usage?: Record<string, number>): void {
    this.logger.log(`LLM purpose=${purpose} model=${this.model} duration=${duration}ms HTTP status=${status} promptTokens=${usage?.promptTokenCount ?? 'unknown'} candidateTokens=${usage?.candidatesTokenCount ?? 'unknown'} totalTokens=${usage?.totalTokenCount ?? 'unknown'}`);
  }

  private logFailure(purpose: string, status: number | undefined, duration: number): void {
    this.logger.warn(`LLM purpose=${purpose} model=${this.model} duration=${duration}ms HTTP status=${status ?? 'timeout/unknown'}`);
  }
}
