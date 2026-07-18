// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiProviderError, OllamaAiProvider } from '../../server/aiProvider';

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('OllamaAiProvider validation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('distinguishes a missing configured model', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ models: [] }));
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).rejects.toMatchObject({ code: 'MODEL_MISSING' });
  });

  it('rejects malformed structured model output', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] })
      : jsonResponse({ message: { content: '{bad json' } }));
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).rejects.toEqual(expect.objectContaining<Partial<AiProviderError>>({ code: 'INVALID_OUTPUT' }));
    expect(fetch).toHaveBeenCalledTimes(6);
  });

  it('retries a rejected structured response and accepts a corrected result', async () => {
    const valid = [{ title: 'Pay bill', priority: 'High', urgency: 8, subtasks: [] }];
    let chats = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chats += 1;
      return jsonResponse({ message: { content: chats === 1 ? '{bad json' : JSON.stringify(valid) } });
    });
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).resolves.toEqual(valid);
    expect(chats).toBe(2);
  });

  it('rejects agent calls that reference unknown task IDs', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] }))
      .mockResolvedValueOnce(jsonResponse({ message: { content: '', tool_calls: [{ function: { name: 'completeTask', arguments: { taskId: 'unknown' } } }] } }));
    const provider = new OllamaAiProvider();
    await expect(provider.resolveAgentActions({ message: 'Complete it', tasks: [{ id: 'known', title: 'Known' }] })).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
  });
});
