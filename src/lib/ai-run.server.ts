import { GatewayError, streamResponse } from '@lovable.dev/ai-gateway';
import { AI_MODEL } from './ai-activity';

/** One structured (JSON schema) AI call. Errors carry no prompt, input or output text. */
export async function runStructured(name: string, instructions: string, input: unknown, schema: Record<string, unknown>): Promise<unknown> {
  try {
    const stream = await streamResponse({ model: AI_MODEL, instructions,
      input: [{ role: 'user', content: JSON.stringify(input) }],
      text: { format: { type: 'json_schema', name, strict: true, schema } },
    });
    let output = ''; let completed = false;
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') output += event.delta;
      if (event.type === 'response.completed') completed = event.response.status === 'completed';
      if (event.type === 'response.incomplete' || event.type === 'response.refusal.done') throw new Error('AI unavailable');
    }
    if (!completed) throw new Error('AI did not complete');
    return JSON.parse(output) as unknown;
  } catch (error) {
    if (error instanceof GatewayError) console.warn('AI unavailable', { name, code: error.code, ids: error.ids });
    throw new Error('AI unavailable');
  }
}
