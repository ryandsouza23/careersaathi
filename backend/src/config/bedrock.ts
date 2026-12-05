import { env } from './environment';

/**
 * Reasoning engine settings. AWS Bedrock is reached either directly (AI_PROVIDER=bedrock,
 * standard AWS credential chain) or through OpenRouter restricted to the "amazon-bedrock"
 * upstream with fallbacks disabled (AI_PROVIDER=openrouter), which is the event's route.
 */
export const bedrockConfig = {
  provider: env.AI_PROVIDER,
  timeoutMs: env.AI_REQUEST_TIMEOUT_MS,
  openRouter: {
    apiKey: env.OPENROUTER_API_KEY,
    baseUrl: env.OPENROUTER_BASE_URL.replace(/\/$/, ''),
    model: env.OPENROUTER_MODEL,
    onlyProvider: env.OPENROUTER_PROVIDER,
  },
  aws: {
    region: env.AWS_REGION,
    modelId: env.BEDROCK_MODEL_ID,
  },
};

export function describeReasoningModel(): string {
  switch (bedrockConfig.provider) {
    case 'openrouter':
      return `OpenRouter -> ${bedrockConfig.openRouter.onlyProvider || '(key routing)'} / ${bedrockConfig.openRouter.model ?? '(OPENROUTER_MODEL not set)'}`;
    case 'bedrock':
      return `AWS Bedrock (${bedrockConfig.aws.region ?? 'region not set'}) / ${bedrockConfig.aws.modelId ?? '(BEDROCK_MODEL_ID not set)'}`;
    default:
      return 'mock reasoning (local development only)';
  }
}
