import { LIMITS, MODEL } from "../src/config/network.ts";

/* Reads an OpenAI-style chat request out of untrusted JSON. What we do not support is refused by name instead of being ignored. */

export type Message = { role: "system" | "user" | "assistant"; content: string };
export type Job = {
  messages: Message[];
  max_tokens: number;
  temperature?: number;
  top_p?: number;
  seed?: number;
  stop?: string[];
  frequency_penalty?: number;
  presence_penalty?: number;
};
export type Parsed = { job: Job; stream: boolean; includeUsage: boolean; model: string };
export type Refusal = { status: number; code: string; message: string; param?: string };
const no = (code: string, message: string, param?: string): Refusal => ({ status: 400, code, message, param });

/** Without a system message the model's own template would add a long one that the user would pay for. */
const DEFAULT_SYSTEM: Message = { role: "system", content: "You are a helpful assistant." };
const UNSUPPORTED = ["tools", "tool_choice", "functions", "function_call", "logprobs", "top_logprobs", "logit_bias", "audio", "modalities", "prediction", "web_search_options"];

export function parseChat(v: unknown, modelId: string = MODEL.id): Parsed | Refusal {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return no("invalid_json", "The body must be a JSON object.");
  const o = v as Record<string, unknown>;
  if (o.model !== modelId) return { status: 404, code: "model_not_found", message: `This network serves one model: ${modelId}.`, param: "model" };
  for (const k of UNSUPPORTED) if (o[k] !== undefined && o[k] !== null && o[k] !== false) return no("unsupported_parameter", `${k} is not supported.`, k);
  if (o.n !== undefined && o.n !== null && o.n !== 1) return no("unsupported_parameter", "n can only be 1.", "n");
  const format = o.response_format as { type?: unknown } | undefined | null;
  if (format && format.type !== "text") return no("unsupported_parameter", "response_format can only be text.", "response_format");
  if (!Array.isArray(o.messages) || o.messages.length === 0 || o.messages.length > LIMITS.messages) return no("invalid_messages", `messages must hold 1 to ${LIMITS.messages} entries.`, "messages");
  const messages: Message[] = [];
  for (const m of o.messages as unknown[]) {
    const e = m as { role?: unknown; content?: unknown } | null;
    const role = e?.role === "developer" ? "system" : e?.role;
    if (role !== "system" && role !== "user" && role !== "assistant") return no("invalid_messages", "A role must be system, user or assistant.", "messages");
    let content = e?.content;
    if (Array.isArray(content)) {
      if (!content.every((p) => p && typeof p === "object" && (p as { type?: unknown }).type === "text" && typeof (p as { text?: unknown }).text === "string")) return no("unsupported_content", "Only text content is supported.", "messages");
      content = content.map((p) => (p as { text: string }).text).join("\n");
    }
    if (typeof content !== "string" || !content) return no("invalid_messages", "Every message needs text content.", "messages");
    if (!content.isWellFormed()) return no("invalid_messages", "A message holds half of a character pair, which the model cannot read.", "messages");
    messages.push({ role, content });
  }
  // The model's own template takes no other order; the engine would reject it after a machine was already chosen.
  const talk = messages[0].role === "system" ? messages.slice(1) : messages;
  if (talk.length % 2 === 0 || talk.some((m, i) => m.role !== (i % 2 ? "assistant" : "user"))) return no("invalid_messages", "After one optional system message, user and assistant must take turns, and the last message must come from the user.", "messages");
  if (messages[0].role !== "system") messages.unshift(DEFAULT_SYSTEM);

  const num = (k: string, min: number, max: number, int = false): number | undefined | Refusal => {
    const x = o[k];
    if (x === undefined || x === null) return undefined;
    if (typeof x !== "number" || !Number.isFinite(x) || x < min || x > max || (int && !Number.isInteger(x))) return no("invalid_parameter", `${k} must be ${int ? "a whole number" : "a number"} from ${min} to ${max}.`, k);
    return x;
  };
  const job: Job = { messages, max_tokens: LIMITS.defaultTokens };
  const max = num(o.max_completion_tokens !== undefined && o.max_completion_tokens !== null ? "max_completion_tokens" : "max_tokens", 1, LIMITS.maxTokens, true);
  if (typeof max === "object") return max;
  if (max !== undefined) job.max_tokens = max;
  for (const [k, lo, hi, int] of [["temperature", 0, 2, false], ["top_p", 0, 1, false], ["seed", 0, 4294967295, true], ["frequency_penalty", -2, 2, false], ["presence_penalty", -2, 2, false]] as const) {
    const r = num(k, lo, hi, int);
    if (typeof r === "object") return r;
    if (r !== undefined) job[k] = r;
  }
  if (o.stop !== undefined && o.stop !== null) {
    const list = Array.isArray(o.stop) ? o.stop : [o.stop];
    if (list.length > 4 || !list.every((s) => typeof s === "string" && s.length > 0 && s.length <= 64 && s.isWellFormed())) return no("invalid_parameter", "stop takes up to 4 texts of up to 64 characters.", "stop");
    if (list.length) job.stop = list as string[];
  }
  // Even counted as low as possible it does not fit, so no machine has to find that out.
  if (promptRange(messages).least + job.max_tokens > MODEL.context) return no("context_length_exceeded", `Prompt and answer together can use ${MODEL.context} tokens. Shorten the prompt or lower max_tokens.`, "messages");
  if (o.stream !== undefined && o.stream !== null && typeof o.stream !== "boolean") return no("invalid_parameter", "stream must be true or false.", "stream");
  const options = o.stream_options as { include_usage?: unknown } | undefined | null;
  return { job, stream: o.stream === true, includeUsage: options?.include_usage === true, model: modelId };
}

/** The most prompt tokens these messages can become: a token holds at least one byte, plus room for the template's own marks. */
export const promptCeiling = (messages: Message[]) => Math.min(MODEL.context, messages.reduce((n, m) => n + Buffer.byteLength(m.content) + 16, 32));

/**
 * What these messages can plausibly be in tokens, seen from here without the model's own word list. `least`: one per word. `most`: one per
 * two letters, one per digit, sign or line break (a single space belongs to its word), and one per two bytes of other scripts, plus the template's marks. The machine reports the
 * count; what is billed stays inside these two. The amount set aside before a request is still the full ceiling above.
 */
export type PromptRange = { least: number; most: number };
export function promptRange(messages: Message[]): PromptRange {
  let least = 0;
  let most = 32;
  for (const { content } of messages) {
    const letters = content.match(/[A-Za-z]+/g) ?? [];
    const signs = content.match(/[^A-Za-z\s\u0080-\uffff]/g)?.length ?? 0;
    const gaps = content.match(/\s+/g)?.reduce((n, g) => n + (g === " " ? 0 : Math.ceil(g.length / 2)), 0) ?? 0;
    const other = content.replace(/[\x00-\x7f]+/g, "");
    least += content.split(/\s+/).filter(Boolean).length;
    most += 16 + letters.reduce((n, w) => n + Math.ceil(w.length / 2), 0) + signs + gaps + Math.ceil(Buffer.byteLength(other) / 2);
  }
  const ceiling = promptCeiling(messages);
  return { least: Math.min(least, ceiling), most: Math.min(most, ceiling) };
}
