export interface Subtask {
  title: string;
  estimatedMinutes?: number;
  completed?: boolean;
}

export interface Task {
  id: string;
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  deadline?: string;
  dueDate?: string;
  completedAt?: string;
  urgency: number;
  draft?: string;
  subtasks: (string | Subtask)[];
  snoozedUntil?: string;
  dismissed?: boolean;
  createdAt?: string;
  lastTouched?: string;
  snapbackEnabled?: boolean;
}

export type CapabilityState = 'available' | 'degraded' | 'unavailable';

export interface AiStatus {
  state: CapabilityState;
  provider: 'ollama';
  model: string;
  modelDigest?: string;
  visionModel: string;
  ollama: boolean;
  text: boolean;
  vision: boolean;
  tools: boolean;
  queue: { running: boolean; pending: number };
  promptVersion: string;
  lastInference?: { model: string; modelDigest?: string; promptVersion: string; latencyMs: number; outcome: string };
  detail?: string;
  localTools?: { available: boolean; tools: Array<{ name: string; available: boolean }> };
}

export interface Habit {
  id: string;
  title: string;
  frequency: 'Daily' | 'Weekly';
  completedDates: string[]; // ISO date strings
  streak: number;
}

