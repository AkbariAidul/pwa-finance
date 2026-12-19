import test from 'node:test';
import assert from 'node:assert/strict';
import { AiError } from './env.js';
import { extractFromReceipt, extractFromText, parseJsonContent } from './ai.js';
import type { Category } from './types.js';

const CATEGORIES: Category[] = [
  { nama: 'Makan', tipe: 'expense' },
  { nama: 'Gaji', tipe: 'income' },
  { nama: 'Lainnya', tipe: 'both' }
];

const GROQ_REPLY = JSON.stringify({
  transactions: [
    {
      type: 'expense',
      amount: 25000,
      category: 'Makan',
      date: '2026-12-19',
      note: 'makan siang',
      merchant: '',
      subtotal: null,
      tax: null,
      discount: null,
      items: []
    }
  ],
  clarification: null
});

async function withFetchStub(stub: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>, run: () => Promise<void>) {
  const originalFetch = globalThis.fetch;
  const previousKey = process.env.GROQ_API_KEY;
  const previousModel = process.env.GROQ_MODEL;
  const previousVision = process.env.GROQ_VISION_MODEL;
  process.env.GROQ_API_KEY = 'test-groq-key';
  process.env.GROQ_MODEL = 'test-groq-text';
  delete process.env.GROQ_VISION_MODEL;
  globalThis.fetch = stub as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = originalFetch;
    if (previousKey === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = previousKey;
    if (previousModel === undefined) delete process.env.GROQ_MODEL;
    else process.env.GROQ_MODEL = previousModel;
    if (previousVision === undefined) delete process.env.GROQ_VISION_MODEL;
    else process.env.GROQ_VISION_MODEL = previousVision;
  }
}

test('parseJsonContent accepts plain, fenced and wrapped JSON', () => {
  assert.deepEqual(parseJsonContent('{"a":1}'), { a: 1 });
  assert.deepEqual(parseJsonContent('```json\n{"a":2}\n```'), { a: 2 });
  assert.deepEqual(parseJsonContent('```\n{"a":3}\n```'), { a: 3 });
  assert.deepEqual(parseJsonContent('Berikut hasilnya: {"a":4} terima kasih'), { a: 4 });
  assert.throws(() => parseJsonContent('bukan json'), AiError);
  assert.throws(() => parseJsonContent(''), AiError);
  assert.throws(() => parseJsonContent('{rusak'), AiError);
});

test('extractFromText calls Groq chat completions with JSON mode', async () => {
  let seenUrl = '';
  let seenInit: RequestInit | undefined;
  await withFetchStub(
    async (input, init) => {
      seenUrl = String(input);
      seenInit = init;
      return new Response(JSON.stringify({ choices: [{ message: { content: GROQ_REPLY } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    },
    async () => {
      const result = await extractFromText({ text: 'makan siang 25rb', categories: CATEGORIES });
      assert.equal(result.transactions.length, 1);
      assert.equal(result.transactions[0].amount, 25000);
      assert.equal(result.transactions[0].category, 'Makan');
    }
  );

  assert.equal(seenUrl, 'https://api.groq.com/openai/v1/chat/completions');
  const headers = seenInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer test-groq-key');
  const body = JSON.parse(String(seenInit?.body)) as {
    model: string;
    response_format: { type: string };
    messages: Array<{ role: string }>;
  };
  assert.equal(body.model, 'test-groq-text');
  assert.equal(body.response_format.type, 'json_object');
  assert.equal(body.messages[0].role, 'system');
});

test('extractFromReceipt uses GROQ_VISION_MODEL and sends image input', async () => {
  let seenBody: Record<string, unknown> = {};
  await withFetchStub(
    async (_input, init) => {
      seenBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  transactions: [{ type: 'expense', amount: 131000, category: 'Makan', date: '2026-12-19', items: [] }],
                  clarification: null
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
    async () => {
      process.env.GROQ_VISION_MODEL = 'test-groq-vision';
      const result = await extractFromReceipt('data:image/jpeg;base64,/9j/4A==', CATEGORIES);
      assert.equal(result.transactions.length, 1);
      assert.equal(result.transactions[0].amount, 131000);
    }
  );

  assert.equal(seenBody.model, 'test-groq-vision');
  const messages = seenBody.messages as Array<{ role: string; content: unknown }>;
  const parts = messages[1].content as Array<{ type: string; image_url?: { url: string } }>;
  assert.equal(parts[1].type, 'image_url');
  assert.equal(parts[1].image_url?.url, 'data:image/jpeg;base64,/9j/4A==');
});
