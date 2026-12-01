export type JsonSchema = Record<string, unknown>;

export type GenerateJsonInput = {
  purpose: string;
  system: string;
  user: string;
  schema: JsonSchema;
  maxOutputTokens?: number;
};

export interface LlmProvider {
  generateJson<T>(input: GenerateJsonInput): Promise<T>;
}
