import { Inject, Injectable } from '@nestjs/common';
import type { GenerateJsonInput, LlmProvider } from './llm-provider.interface.js';

@Injectable()
export class LlmService {
  constructor(@Inject('LlmProvider') private readonly provider: LlmProvider) {}

  generateJson<T>(input: GenerateJsonInput): Promise<T> {
    return this.provider.generateJson<T>(input);
  }
}
