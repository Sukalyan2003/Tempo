// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { executeLocalTool } from '../../server/toolService';

describe('Node tool policy layer', () => {
  it('rejects unregistered tools', async () => {
    await expect(executeLocalTool({ name: 'python.run.v1', arguments: {} })).rejects.toMatchObject({ code: 'INVALID_INPUT', statusCode: 400 });
  });

  it('requires per-call approval for sensitive reads', async () => {
    await expect(executeLocalTool({ name: 'file.read.v1', arguments: { path: '/tmp/note' } })).rejects.toMatchObject({ code: 'INVALID_INPUT', statusCode: 403 });
  });
});
