/** Incremental server-sent-events parser: feed it text chunks (split anywhere), it calls back once per complete `data:` event. */
export function makeSseParser(onData: (json: unknown) => void) {
  let buffer = "";
  return (chunk: string) => {
    buffer += chunk;
    let at: number;
    while ((at = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, at);
      buffer = buffer.slice(at + 2);
      const data = block.split("\n").find((l) => l.startsWith("data:"))?.slice(5).trim();
      if (!data) continue;
      try { onData(JSON.parse(data)); } catch { /* ignore a malformed line */ }
    }
  };
}
