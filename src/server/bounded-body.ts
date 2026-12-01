export async function readBoundedBody(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
  if (!request.body) return undefined;

  const reader = request.body.getReader();
  const body = new Uint8Array(maxBytes);
  let length = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return body.subarray(0, length);
      if (length + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new RangeError("Request body is too large.");
      }
      body.set(value, length);
      length += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
}
