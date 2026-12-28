/**
 * Reads a binary file. Many hosts hand out only known kinds of files, so the build
 * keeps these as base64 in JSON (see vite.config.ts).
 */
export async function readBinary(url: string): Promise<ArrayBuffer> {
  const r = await fetch(import.meta.env.PROD ? url.replace(/bin$/, 'json') : url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  if (!import.meta.env.PROD) return r.arrayBuffer();
  const text = atob((await r.json()) as string), bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
  return bytes.buffer;
}
