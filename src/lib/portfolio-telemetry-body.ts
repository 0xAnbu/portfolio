export async function boundedText(request: Request, limit: number): Promise<{ text: string } | { status: 400 | 413 }> {
  if (Number(request.headers.get("content-length")) > limit) return { status: 413 };
  const reader = request.body?.getReader();
  if (!reader) return { status: 400 };
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "", bytes = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > limit) { void reader.cancel().catch(() => undefined); return { status: 413 }; }
      text += decoder.decode(chunk.value, { stream: true });
    }
    return { text: text + decoder.decode() };
  } catch {
    void reader.cancel().catch(() => undefined);
    return { status: 400 };
  } finally { reader.releaseLock(); }
}
