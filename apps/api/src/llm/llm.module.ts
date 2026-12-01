import { Module } from '@nestjs/common';
import { GeminiProvider } from './gemini.provider.js';
import { LlmService } from './llm.service.js';

@Module({
  providers: [GeminiProvider, { provide: 'LlmProvider', useExisting: GeminiProvider }, LlmService],
  exports: [LlmService],
})
export class LlmModule {}
