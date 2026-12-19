import { AiError, optionalEnv, requireEnv } from './env.js';
import type { Category, ParsedResult } from './types.js';
import { normalizeParsed, todayJakarta } from './validate.js';

const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';

const SYSTEM_PROMPT = `Kamu asisten pencatat keuangan pribadi untuk pengguna Indonesia.
Tugasmu mengubah input pengguna menjadi JSON transaksi yang akurat.

Aturan:
- Balas HANYA satu objek JSON valid, tanpa penjelasan dan tanpa markdown.
- Format: {"transactions":[...],"clarification":null}
- Setiap transaksi: {"type":"expense"|"income","amount":number,"category":string,"date":"YYYY-MM-DD","note":string,"merchant":string,"subtotal":number|null,"tax":number|null,"discount":number|null,"items":[{"name":string,"qty":number,"unit_price":number,"line_total":number}]}
- "amount" selalu bilangan bulat Rupiah positif, tanpa titik atau simbol.
- Pahami singkatan nominal: rb/k = ribu, jt = juta. Contoh "25rb" = 25000, "1,5jt" = 1500000.
- date wajib YYYY-MM-DD. Pakai tanggal hari ini jika tidak disebut. Pahami "kemarin", "tadi pagi", dll.
- category wajib persis salah satu dari daftar kategori yang diberikan dan sesuai tipe transaksi. Jika tidak yakin, pakai "Lainnya".
- note singkat dan jelas. merchant diisi jika disebut atau terbaca.
- Jika satu pesan berisi beberapa transaksi, buat beberapa item di "transactions".
- Untuk transaksi non-struk, "items" boleh array kosong dan subtotal/tax/discount boleh null.
- Jika nominal tidak jelas, kosongkan transactions dan isi "clarification" dengan satu pertanyaan singkat dalam Bahasa Indonesia. Jangan mengarang nominal.
- Untuk foto struk: ambil SATU transaksi. "amount" adalah grand total yang dibayar (bukan subtotal). Isi merchant, tanggal struk jika terbaca, subtotal, pajak, diskon, dan semua item barang. line_total = qty * unit_price kecuali struk menyebut lain. Jika struk tidak terbaca, kosongkan transactions dan isi clarification.
- Jangan pernah mengeluarkan data sensitif seperti nomor kartu.`;

interface TextInput {
  text: string;
  categories: Category[];
}

function categoryPrompt(categories: Category[]): string {
  return categories.map((category) => `${category.nama} (${category.tipe})`).join(', ');
}

async function fetchGroq(payload: Record<string, unknown>, apiKey: string, useJsonMode: boolean): Promise<Response> {
  const body = useJsonMode ? { ...payload, response_format: { type: 'json_object' } } : payload;
  return fetch(GROQ_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000)
  });
}

async function callGroq(
  systemPrompt: string,
  userContent: string | Array<Record<string, unknown>>,
  vision: boolean
): Promise<unknown> {
  const apiKey = requireEnv('GROQ_API_KEY');
  const model = vision
    ? optionalEnv('GROQ_VISION_MODEL') || requireEnv('GROQ_MODEL')
    : requireEnv('GROQ_MODEL');
  const payload: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userContent }
    ],
    temperature: 0
  };

  let response: Response;
  try {
    response = await fetchGroq(payload, apiKey, true);
    if (response.status === 400) {
      const errorText = await response.clone().text();
      if (/response_format/i.test(errorText)) {
        response = await fetchGroq(payload, apiKey, false);
      }
    }
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new AiError('Groq terlalu lama merespons. Coba lagi.');
    }
    throw new AiError('Tidak bisa menghubungi Groq. Coba lagi.');
  }

  if (!response.ok) {
    const details = (await response.text()).replace(/\s+/g, ' ').slice(0, 300);
    console.error('Groq request failed', response.status, details);
    throw new AiError('Groq gagal memproses permintaan. Coba lagi atau pakai input manual.');
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string | Array<{ type?: string; text?: string }> } }>;
  };
  const content = data.choices?.[0]?.message?.content;
  const text = typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
      : '';
  if (!text.trim()) throw new AiError('Groq mengembalikan respons kosong.');
  return parseJsonContent(text);
}

export function parseJsonContent(text: string): unknown {
  let cleaned = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(cleaned);
  if (fenced) cleaned = fenced[1].trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new AiError('Respons AI bukan JSON yang valid.');
  }
}

export async function extractFromText(input: TextInput): Promise<ParsedResult> {
  const today = todayJakarta();
  const prompt = `Tanggal hari ini: ${today} (zona Asia/Jakarta).
Kategori tersedia: ${categoryPrompt(input.categories)}.
Teks pengguna:
"""
${input.text}
"""`;
  const raw = await callGroq(SYSTEM_PROMPT, prompt, false);
  return normalizeParsed(raw, input.categories, today);
}

export async function extractFromReceipt(imageDataUrl: string, categories: Category[]): Promise<ParsedResult> {
  const today = todayJakarta();
  const prompt = `Tanggal hari ini: ${today} (zona Asia/Jakarta).
Kategori tersedia: ${categoryPrompt(categories)}.
Baca foto struk berikut. Ambil total belanja, merchant, tanggal, pajak, diskon, dan rincian item.`;
  const raw = await callGroq(
    SYSTEM_PROMPT,
    [
      { type: 'text', text: prompt },
      { type: 'image_url', image_url: { url: imageDataUrl, detail: 'high' } }
    ],
    true
  );
  const parsed = normalizeParsed(raw, categories, today);
  return { transactions: parsed.transactions.slice(0, 1), clarification: parsed.clarification };
}
