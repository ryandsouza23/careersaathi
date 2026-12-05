/**
 * Verifies the reasoning route end to end:  npm run check:bedrock
 * Sends one tiny prompt and prints which provider/model actually answered.
 */
import { describeReasoningModel } from '../src/config/bedrock';
import { generate } from '../src/services/bedrockService';

async function main() {
  console.log(`Configured reasoning engine: ${describeReasoningModel()}`);
  const started = Date.now();
  const result = await generate({
    system: 'You are a connectivity check. Reply with exactly: OK',
    prompt: 'Reply with OK.',
    maxTokens: 10,
    temperature: 0,
  });
  console.log(`Reply: ${JSON.stringify(result.text.trim())} in ${Date.now() - started} ms`);
  console.log(`Provider: ${result.provider}  Model: ${result.model}  Served by: ${result.servedBy ?? '(not reported)'}`);
  if (result.isMock) console.log('WARNING: AI_PROVIDER=mock. This is not AWS Bedrock.');
  else if (result.servedBy && !/bedrock/i.test(result.servedBy)) {
    console.log('WARNING: the request was NOT served by Amazon Bedrock.');
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error('Reasoning check failed:', err instanceof Error ? err.message : err);
  process.exit(1);
});
