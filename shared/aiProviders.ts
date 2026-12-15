import type { AiProviderId } from './types';

export interface AiProviderPreset {
  id: AiProviderId;
  name: string;
  endpoint: string;
  defaultModel: string;
  suggestedModels: string[];
  requiresKey: boolean;
  keyPlaceholder: string;
  hint: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    endpoint: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o', 'o4-mini'],
    requiresKey: true,
    keyPlaceholder: 'sk-...',
    hint: 'Also powers built-in Whisper voice transcription automatically.',
  },
  {
    id: 'nvidia',
    name: 'NVIDIA NIM',
    endpoint: 'https://integrate.api.nvidia.com/v1',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    suggestedModels: [
      'meta/llama-3.3-70b-instruct',
      'nvidia/llama-3.3-nemotron-super-49b-v1',
      'qwen/qwen2.5-72b-instruct',
      'deepseek-ai/deepseek-r1',
    ],
    requiresKey: true,
    keyPlaceholder: 'nvapi-...',
    hint: 'NVIDIA Build / NIM API (build.nvidia.com). Click "Fetch Live Models" below to browse all active models on your key.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Claude',
    endpoint: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-3-5-sonnet-latest',
    suggestedModels: ['claude-3-5-sonnet-latest', 'claude-3-5-haiku-latest', 'claude-3-7-sonnet-latest'],
    requiresKey: true,
    keyPlaceholder: 'sk-ant-...',
    hint: 'Uses Anthropic Messages API directly.',
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    requiresKey: true,
    keyPlaceholder: 'AIza...',
    hint: 'Uses Google AI Studio OpenAI-compatible endpoint.',
  },
  {
    id: 'groq',
    name: 'Groq',
    endpoint: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen-qwq-32b'],
    requiresKey: true,
    keyPlaceholder: 'gsk_...',
    hint: 'Ultra-fast inference + automatically enables Groq whisper-large-v3-turbo voice input!',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    endpoint: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.5-sonnet',
    suggestedModels: ['anthropic/claude-3.5-sonnet', 'openai/gpt-4o-mini', 'google/gemini-2.5-flash'],
    requiresKey: true,
    keyPlaceholder: 'sk-or-...',
    hint: 'Access 200+ models from one key.',
  },
  {
    id: 'ollama',
    name: 'Ollama (Local Offline)',
    endpoint: 'http://localhost:11434/v1',
    defaultModel: 'llama3.2',
    suggestedModels: ['llama3.2', 'qwen2.5:7b', 'mistral', 'gemma2'],
    requiresKey: false,
    keyPlaceholder: '(No key needed)',
    hint: '100% offline local inference on your machine.',
  },
  {
    id: 'custom',
    name: 'Custom OpenAI-Compatible',
    endpoint: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: [],
    requiresKey: false,
    keyPlaceholder: 'Optional API key...',
    hint: 'Works with LM Studio, vLLM, DeepSeek, Together, Mistral, Fireworks, Azure, or any OpenAI-compatible server.',
  },
];

export function getAiProviderPreset(id: AiProviderId): AiProviderPreset {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id) ?? AI_PROVIDER_PRESETS[0];
}
