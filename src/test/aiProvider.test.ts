// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AiProviderError, InferenceQueue, OllamaAiProvider } from '../../server/aiProvider';

function jsonResponse(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockOllama(implementation: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (String(input).endsWith('/api/show')) {
      const model = JSON.parse(String(init?.body)).model;
      return jsonResponse({ capabilities: model.includes('vl:') ? ['completion', 'vision'] : ['completion', 'tools'] });
    }
    return implementation(input, init);
  });
}

describe('OllamaAiProvider validation', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

  it('distinguishes a missing configured model', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse({ models: [] }));
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).rejects.toMatchObject({ code: 'MODEL_MISSING' });
  });

  it('rejects malformed structured model output', async () => {
    mockOllama(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] })
      : jsonResponse({ message: { content: '{bad json' } }));
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).rejects.toEqual(expect.objectContaining<Partial<AiProviderError>>({ code: 'INVALID_OUTPUT' }));
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/api/chat'))).toHaveLength(3);
  });

  it('retries a rejected structured response and accepts a corrected result', async () => {
    const valid = [{ title: 'Pay bill', priority: 'High', urgency: 8, subtasks: [] }];
    let chats = 0;
    mockOllama(async (input) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chats += 1;
      return jsonResponse({ message: { content: chats === 1 ? '{bad json' : JSON.stringify(valid) } });
    });
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).resolves.toEqual(valid);
    expect(chats).toBe(2);
  });

  it('normalizes empty optional date fields from small local models', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    mockOllama(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] })
      : jsonResponse({ message: { content: JSON.stringify([{ title: 'Pay bill', priority: 'High', urgency: 8, deadline: '', dueDate: '', subtasks: [] }]) } }));
    const provider = new OllamaAiProvider();
    await expect(provider.parseTasks('Pay the bill')).resolves.toEqual([{ title: 'Pay bill', priority: 'High', urgency: 8, deadline: undefined, dueDate: undefined, subtasks: [] }]);
  });

  it('rejects agent calls that reference unknown task IDs', async () => {
    mockOllama(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] })
      : jsonResponse({ message: { content: '', tool_calls: [{ function: { name: 'completeTask', arguments: { taskId: 'unknown' } } }] } }));
    const provider = new OllamaAiProvider();
    await expect(provider.resolveAgentActions({ message: 'Complete it', tasks: [{ id: 'known', title: 'Known' }] })).rejects.toMatchObject({ code: 'INVALID_OUTPUT' });
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).endsWith('/api/chat'))).toHaveLength(3);
  });

  it('retries too many agent calls and accepts a corrected response', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const chatBodies: any[] = [];
    mockOllama(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chatBodies.push(JSON.parse(String(init?.body)));
      const calls = chatBodies.length === 1
        ? Array.from({ length: 4 }, (_, index) => ({ function: { name: 'answer', arguments: { message: `Answer ${index}` } } }))
        : [{ function: { name: 'answer', arguments: { message: 'Corrected answer' } } }];
      return jsonResponse({ message: { content: '', tool_calls: calls } });
    });

    const provider = new OllamaAiProvider();
    await expect(provider.resolveAgentActions({ message: 'Help me choose', tasks: [] })).resolves.toEqual([
      { name: 'answer', args: { message: 'Corrected answer' } },
    ]);
    expect(chatBodies).toHaveLength(2);
    expect(chatBodies[1].messages[1].content).toContain('at most three total tool calls');
  });

  it('asks for deadline wording on created tasks and rejects a malformed new task', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const chatBodies: any[] = [];
    mockOllama(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chatBodies.push(JSON.parse(String(init?.body)));
      const args = chatBodies.length === 1 ? { title: 'Pay the bill', deadline: 20261120 } : { title: 'Pay the bill', deadline: 'by Friday' };
      return jsonResponse({ message: { content: '', tool_calls: [{ function: { name: 'createTask', arguments: args } }] } });
    });

    const provider = new OllamaAiProvider();
    await expect(provider.resolveAgentActions({ message: 'Add paying the bill by Friday', tasks: [] })).resolves.toEqual([
      { name: 'createTask', args: { title: 'Pay the bill', deadline: 'by Friday' } },
    ]);
    expect(chatBodies).toHaveLength(2);
    const createTool = chatBodies[0].tools.find((tool: any) => tool.function.name === 'createTask').function;
    expect(Object.keys(createTool.parameters.properties)).toEqual(['title', 'priority', 'deadline', 'urgency']);
    expect(chatBodies[1].messages[1].content).toContain('invalid new task');
  });

  it('tells the model not to claim proposed mutations already happened', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    let chatBody: any;
    mockOllama(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chatBody = JSON.parse(String(init?.body));
      return jsonResponse({ message: { content: 'No mutation needed.' } });
    });

    const provider = new OllamaAiProvider();
    await provider.resolveAgentActions({ message: 'What should I change?', tasks: [] });

    expect(chatBody.messages[0].content).toContain('the change is proposed and has not happened yet');
    expect(chatBody.messages[0].content).toContain('emit the appropriate mutation tool now');
    expect(chatBody.messages[0].content).toContain('do not ask whether to proceed');
    expect(chatBody.messages[0].content).toContain('use rescheduleTasks');
    expect(chatBody.messages[0].content).toContain('Never create a summary or meta-task');
  });

  it('accepts one validated bulk reschedule for multiple existing tasks', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    mockOllama(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] })
      : jsonResponse({ message: { content: '', tool_calls: [{ function: { name: 'rescheduleTasks', arguments: { taskIds: ['1', '2', '3'], deadline: 'before 6:30 PM' } } }] } }));

    const provider = new OllamaAiProvider();
    await expect(provider.resolveAgentActions({
      message: 'The three urgent tasks must be worked on before 6:30 PM',
      timezone: 'UTC',
      tasks: ['1', '2', '3'].map(id => ({ id, title: `Urgent ${id}`, priority: 'High', urgency: 9 })),
    })).resolves.toEqual([{ name: 'rescheduleTasks', args: { taskIds: ['1', '2', '3'], deadline: 'before 6:30 PM' } }]);
  });

  it('reports model identity and privacy-safe inference diagnostics', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    mockOllama(async (input) => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'qwen3:4b-instruct', digest: 'sha256:test' }] })
      : jsonResponse({ message: { content: 'draft result' } }));
    const provider = new OllamaAiProvider();
    await provider.createDraft({ task: 'Private task', action: 'Write a draft' });
    const status = await provider.status();
    expect(status).toMatchObject({ modelDigest: 'sha256:test', promptVersion: 'tempo-core-v2', queue: { running: false, pending: 0 }, lastInference: { outcome: 'ok', modelDigest: 'sha256:test' } });
    expect(console.info).not.toHaveBeenCalledWith(expect.stringContaining('Private task'));
  });

  it('requests readable draft content without task metadata', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    let chatBody: any;
    mockOllama(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }] });
      chatBody = JSON.parse(String(init?.body));
      return jsonResponse({ message: { content: '## Draft' } });
    });

    const provider = new OllamaAiProvider();
    await provider.createDraft({ task: 'Organize desk drawer', action: 'Create a guide' });

    expect(chatBody.messages[1].content).toContain('Return readable Markdown only, never JSON.');
    expect(chatBody.messages[1].content).toContain('Do not add or change task metadata');
  });

  it('discovers any completion model and ignores embeddings regardless of model names', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'a-embed', digest: 'embed' }, { name: 'my-chat', digest: 'chat' }] });
      const name = JSON.parse(String(init?.body)).model;
      return jsonResponse({ capabilities: name === 'a-embed' ? ['embedding'] : ['completion', 'vision', 'tools'] });
    });
    await expect(new OllamaAiProvider().status()).resolves.toMatchObject({ model: 'my-chat', visionModel: 'my-chat', modelDigest: 'chat', text: true, vision: true, tools: true });
  });

  it('does not silently replace a missing explicitly pinned model', async () => {
    vi.stubEnv('OLLAMA_TEXT_MODEL', 'missing-pin');
    mockOllama(async () => jsonResponse({ models: [{ name: 'other-chat' }] }));
    const status = await new OllamaAiProvider().status();
    expect(status.text).toBe(false);
    expect(status.detail).toContain('Install a chat model');
    expect(status.detail).not.toContain('missing-pin');
  });

  it('keeps text usable when tool or image support is absent', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async input => String(input).endsWith('/api/tags')
      ? jsonResponse({ models: [{ name: 'plain-chat' }] }) : jsonResponse({ capabilities: ['completion'] }));
    const provider = new OllamaAiProvider();
    await expect(provider.status()).resolves.toMatchObject({ text: true, vision: false, tools: false });
    await expect(provider.resolveAgentActions({ message: 'Help', tasks: [] })).rejects.toMatchObject({ code: 'CAPABILITY_UNAVAILABLE' });
  });

  it('sends vision inputs locally and keeps the shared model warm', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const chatBodies: any[] = [];
    mockOllama(async (input, init) => {
      if (String(input).endsWith('/api/tags')) return jsonResponse({ models: [{ name: 'qwen3:4b-instruct' }, { name: 'qwen3-vl:2b-instruct-q4_K_M' }] });
      chatBodies.push(JSON.parse(String(init?.body)));
      return jsonResponse({ message: { content: JSON.stringify([{ title: 'Read note', priority: 'Medium', urgency: 5, subtasks: [] }]) } });
    });
    const provider = new OllamaAiProvider();
    await provider.parseImage({ data: 'aGVsbG8=', mimeType: 'image/png' });
    expect(chatBodies[0]).toMatchObject({ model: 'qwen3-vl:2b-instruct-q4_K_M', keep_alive: "10m" });
    expect(chatBodies[0].messages[1].images).toEqual(['aGVsbG8=']);
  });
});

describe('InferenceQueue', () => {
  it('runs only one inference at a time', async () => {
    const queue = new InferenceQueue();
    let active = 0;
    let maximum = 0;
    const run = () => queue.run(async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return true;
    });
    await Promise.all([run(), run(), run()]);
    expect(maximum).toBe(1);
  });

  it('cancels a request while it is waiting in the queue', async () => {
    const queue = new InferenceQueue();
    let release!: () => void;
    const first = queue.run(() => new Promise<void>((resolve) => { release = resolve; }));
    const controller = new AbortController();
    const second = queue.run(async () => 'should not run', controller.signal);
    controller.abort();
    await expect(second).rejects.toMatchObject({ code: 'CANCELLED', statusCode: 499 });
    release();
    await first;
  });
});
