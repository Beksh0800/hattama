// Вызов OpenRouter (адаптировано из natije-ai: apps/api/src/modules/reviews/openrouter-client.ts).
// Две модели одной ценовой категории: если основная недоступна, OpenRouter сам переключается на резервную.
const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
export const OPENROUTER_TIMEOUT_MS = 60_000;

export interface AiUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

export interface OpenRouterResult {
  content: string;
  // Какая модель фактически ответила (основная или резервная)
  model: string;
  usage: AiUsage | null;
}

export interface ChatRequest {
  models: string[];
  system: string;
  user: string;
  maxTokens: number;
}

export async function callOpenRouter(apiKey: string, req: ChatRequest, fetchFn: typeof fetch = fetch): Promise<OpenRouterResult> {
  const body = {
    models: req.models,
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    // Рассуждение входит в max_tokens: держим его коротким, иначе на сам текст не остаётся бюджета
    max_tokens: req.maxTokens,
    reasoning: { effort: 'low', exclude: true },
    temperature: 0.3,
    // Только провайдеры, которые не используют запросы для обучения
    provider: { data_collection: 'deny' },
  };
  const res = await fetchFn(ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'X-Title': 'ZHI-Hattama' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(OPENROUTER_TIMEOUT_MS),
  });
  if (!res.ok) {
    // В лог — только статус и код ошибки провайдера, без содержимого запроса
    let code = '';
    try {
      code = ((await res.json()) as { error?: { message?: string } }).error?.message?.slice(0, 200) ?? '';
    } catch {
      // ответ без JSON
    }
    throw new Error(`OpenRouter HTTP ${res.status}${code ? `: ${code}` : ''}`);
  }
  const data = (await res.json()) as OpenRouterBody;
  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('empty response');
  // Обрезанный по лимиту черновик не отдаём
  if (choice?.finish_reason === 'length') throw new Error('truncated response');
  return { content: cleanDraft(content), model: data.model ?? req.models[0] ?? '', usage: toUsage(data.usage) };
}

// Некоторые модели оборачивают ответ в ``` или добавляют markdown-звёздочки
export function cleanDraft(content: string): string {
  return content
    .trim()
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/\s*```$/, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#+\s*/gm, '')
    .trim();
}

interface OpenRouterBody {
  model?: string;
  choices?: { message?: { content?: unknown }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number | null };
}

const numberOrNull = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : null);

function toUsage(usage: OpenRouterBody['usage']): AiUsage | null {
  if (!usage) return null;
  return { inputTokens: numberOrNull(usage.prompt_tokens), outputTokens: numberOrNull(usage.completion_tokens), costUsd: numberOrNull(usage.cost) };
}
