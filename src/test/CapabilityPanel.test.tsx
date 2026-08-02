import { render, screen } from '@testing-library/react';
import { CapabilityPanel } from '../components/CapabilityPanel';

it('shows the complete feature-loss register and local diagnostics', () => {
  render(<CapabilityPanel onClose={vi.fn()} status={{
    state: 'degraded', provider: 'ollama', model: 'qwen3:4b-instruct', modelDigest: 'sha256:123456789abcdef', visionModel: 'vision', ollama: true, text: true, vision: false, tools: true,
    queue: { running: false, pending: 0 }, promptVersion: 'tempo-core-v1', lastInference: { model: 'qwen3:4b-instruct', promptVersion: 'tempo-core-v1', latencyMs: 42, outcome: 'ok' },
    localTools: { available: true, tools: [{ name: 'datetime.resolve.v1', available: true }, { name: 'schedule.build.v1', available: true }] },
  }} />);
  expect(screen.getByText('Deadline extraction')).toBeInTheDocument();
  expect(screen.getByText('Manual availability')).toBeInTheDocument();
  expect(screen.getByText('Calendar connectors')).toBeInTheDocument();
  expect(screen.getByText('Cloud deployment')).toBeInTheDocument();
  expect(screen.getByText('Local-model output quality')).toBeInTheDocument();
  expect(screen.getByText(/ok, 42 ms/)).toBeInTheDocument();
  expect(screen.getByText('tempo-core-v1')).toBeInTheDocument();
});
