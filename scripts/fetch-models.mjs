import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const CONFIG_PATH = path.join(ROOT_DIR, 'config', 'site.config.json');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const CANDIDATE_PATH = path.join(DATA_DIR, 'models.candidate.json');

export async function loadConfig() {
  const raw = await fs.readFile(CONFIG_PATH, 'utf8');
  return JSON.parse(raw);
}

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'unknown';
}

export function toPer1M(perTokenStr) {
  if (perTokenStr === null || perTokenStr === undefined || perTokenStr === '') return null;
  const num = Number(perTokenStr);
  if (!Number.isFinite(num)) return null;
  if (num < 0) return -1;
  return Math.round(num * 1_000_000 * 10000) / 10000;
}

const PROVIDER_LABELS = new Map([
  ['openai', 'OpenAI'],
  ['anthropic', 'Anthropic'],
  ['google', 'Google'],
  ['deepseek', 'DeepSeek'],
  ['qwen', 'Qwen'],
  ['meta-llama', 'Meta Llama'],
  ['x-ai', 'xAI'],
  ['mistralai', 'Mistral AI'],
  ['cohere', 'Cohere'],
  ['perplexity', 'Perplexity'],
  ['amazon', 'Amazon'],
  ['nvidia', 'NVIDIA'],
  ['microsoft', 'Microsoft'],
  ['minimax', 'MiniMax'],
  ['moonshotai', 'Moonshot AI'],
  ['z-ai', 'Z.ai'],
  ['baidu', 'Baidu'],
  ['bytedance', 'ByteDance'],
  ['stepfun', 'StepFun'],
  ['xiaomi', 'Xiaomi'],
  ['allenai', 'AllenAI'],
  ['nousresearch', 'Nous Research']
]);

export function formatProviderName(providerId) {
  if (PROVIDER_LABELS.has(providerId)) return PROVIDER_LABELS.get(providerId);
  return providerId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function normalizeModel(raw) {
  const id = String(raw?.id || '').trim();
  if (!id) return null;
  const slashIdx = id.indexOf('/');
  const provider = slashIdx > 0 ? id.slice(0, slashIdx).toLowerCase() : 'other';
  const inputPer1M = toPer1M(raw?.pricing?.prompt);
  const outputPer1M = toPer1M(raw?.pricing?.completion);
  const requestUsd = raw?.pricing?.request !== undefined ? Number(raw.pricing.request) : 0;

  // Skip router meta-models with negative dynamic sentinel prices (-1)
  if (inputPer1M === null || outputPer1M === null || inputPer1M < 0 || outputPer1M < 0) {
    return null;
  }

  // Blended price assumes a standard 3:1 input-to-output workload ratio
  const blendedPer1M = Math.round(((inputPer1M * 3 + outputPer1M) / 4) * 10000) / 10000;
  const isFree = inputPer1M === 0 && outputPer1M === 0;
  const inputModalities = Array.isArray(raw?.architecture?.input_modalities)
    ? raw.architecture.input_modalities.map((m) => String(m).toLowerCase())
    : [];
  const outputModalities = Array.isArray(raw?.architecture?.output_modalities)
    ? raw.architecture.output_modalities.map((m) => String(m).toLowerCase())
    : [];
  const supportedParams = Array.isArray(raw?.supported_parameters)
    ? raw.supported_parameters.map((p) => String(p).toLowerCase())
    : [];
  const contextLength = Number(raw?.context_length ?? raw?.top_provider?.context_length ?? 0);
  const maxCompletionTokens = Number(raw?.top_provider?.max_completion_tokens ?? 0);
  const createdTs = Number(raw?.created ?? 0);

  return {
    id,
    slug: slugify(id),
    provider,
    providerLabel: formatProviderName(provider),
    name: String(raw?.name || id).trim(),
    description: String(raw?.description || '').replace(/\s+/g, ' ').trim().slice(0, 320),
    contextLength: Number.isFinite(contextLength) && contextLength > 0 ? contextLength : 0,
    maxCompletionTokens: Number.isFinite(maxCompletionTokens) && maxCompletionTokens > 0 ? maxCompletionTokens : 0,
    inputPer1M,
    outputPer1M,
    blendedPer1M,
    requestUsd: Number.isFinite(requestUsd) && requestUsd > 0 ? requestUsd : 0,
    isFree,
    supportsVision: inputModalities.includes('image') || String(raw?.architecture?.modality || '').includes('image'),
    supportsAudio: inputModalities.includes('audio'),
    supportsTools: supportedParams.includes('tools') || supportedParams.includes('tool_choice'),
    supportsReasoning: supportedParams.includes('reasoning') || supportedParams.includes('include_reasoning'),
    inputModalities,
    outputModalities,
    createdAt: createdTs > 0 ? new Date(createdTs * 1000).toISOString().slice(0, 10) : null
  };
}

export function normalizePayload(rawPayload, fetchedAt = new Date().toISOString()) {
  const list = Array.isArray(rawPayload?.data) ? rawPayload.data : [];
  const seen = new Set();
  const models = [];
  let skippedDynamic = 0;

  for (const item of list) {
    const normalized = normalizeModel(item);
    if (!normalized) {
      skippedDynamic += 1;
      continue;
    }
    if (seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    models.push(normalized);
  }

  models.sort((a, b) => {
    if (a.isFree !== b.isFree) return a.isFree ? 1 : -1;
    if (a.blendedPer1M !== b.blendedPer1M) return a.blendedPer1M - b.blendedPer1M;
    return a.id.localeCompare(b.id);
  });

  return {
    schemaVersion: 1,
    fetchedAt,
    source: 'https://openrouter.ai/api/v1/models',
    rawCount: list.length,
    skippedCount: skippedDynamic,
    modelCount: models.length,
    models
  };
}

export async function fetchCandidate(options = {}) {
  const config = await loadConfig();
  const endpoint = options.endpoint || config.dataSource.endpoint;
  const timeoutMs = options.timeoutMs || config.dataSource.timeoutMs || 20000;
  const outPath = options.outPath || CANDIDATE_PATH;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(endpoint, {
      headers: {
        'accept': 'application/json',
        'user-agent': 'AI-Cost-Radar/1.0 (+https://ai-cost-radar.pages.dev)'
      },
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Upstream OpenRouter API returned HTTP ${response.status}`);
    }
    const rawPayload = await response.json();
    const candidate = normalizePayload(rawPayload);
    await fs.mkdir(path.dirname(outPath), { recursive: true });
    await fs.writeFile(outPath, JSON.stringify(candidate, null, 2) + '\n', 'utf8');
    return candidate;
  } finally {
    clearTimeout(timer);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await fetchCandidate();
  console.log(`[fetch] Fetched ${result.rawCount} raw models -> ${result.modelCount} normalized (${result.skippedCount} dynamic/unpriced skipped).`);
}
