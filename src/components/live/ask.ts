/* One free question to the gateway, read as a stream. */
export type Said = { role: "user" | "assistant"; content: string };
export type Done = { machine: string | null; input: number; output: number; error: string | null };

export async function askFree(messages: Said[], onText: (all: string) => void, signal: AbortSignal): Promise<Done> {
  const end: Done = { machine: null, input: 0, output: 0, error: null };
  try {
    const r = await fetch("/api/try", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages }), signal });
    if (!r.ok || !r.body) return { ...end, error: ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "The gateway did not answer. Try again in a minute." };
    const text = new TextDecoder();
    const reader = r.body.getReader();
    let [rest, all, closed] = ["", "", false];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      rest += text.decode(value, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        if (line === "data: [DONE]") closed = true;
        if (!line.startsWith("data: {")) continue;
        const d = JSON.parse(line.slice(6)) as { choices?: { delta?: { content?: string } }[]; usage?: { prompt_tokens: number; completion_tokens: number }; colbyte?: { machine: string }; error?: { message: string } };
        if (d.error) return { ...end, error: d.error.message };
        if (d.usage) Object.assign(end, { input: d.usage.prompt_tokens, output: d.usage.completion_tokens, machine: d.colbyte?.machine ?? null });
        const t = d.choices?.[0]?.delta?.content;
        if (t) onText((all += t));
      }
    }
    return closed ? end : { ...end, error: "The connection broke before the answer was complete." };
  } catch {
    return { ...end, error: signal.aborted ? null : "The gateway could not be reached. Try again in a minute." };
  }
}
