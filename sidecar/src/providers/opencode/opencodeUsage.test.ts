import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { readOpenCodeUsage } from './opencodeUsage.js';

async function dataRoot(t: TestContext): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'opencode-usage-'));
  const previous = { data: process.env.OPENCODE_DATA_DIR, key: process.env.OPENCODE_API_KEY };
  process.env.OPENCODE_DATA_DIR = root;
  delete process.env.OPENCODE_API_KEY;
  t.after(async () => {
    if (previous.data === undefined) delete process.env.OPENCODE_DATA_DIR;
    else process.env.OPENCODE_DATA_DIR = previous.data;
    if (previous.key === undefined) delete process.env.OPENCODE_API_KEY;
    else process.env.OPENCODE_API_KEY = previous.key;
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

test('reads OpenCode Go windows with the active OpenCode credential', async (t) => {
  const root = await dataRoot(t);
  const database = new DatabaseSync(join(root, 'opencode.db'));
  database.exec(`
    CREATE TABLE credential (
      id text PRIMARY KEY,
      integration_id text,
      label text NOT NULL,
      value text NOT NULL,
      connector_id text,
      method_id text,
      active integer,
      time_created integer NOT NULL,
      time_updated integer NOT NULL
    )
  `);
  const insert = database.prepare(
    'INSERT INTO credential (id, integration_id, label, value, active, time_created, time_updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  insert.run(
    'active',
    'opencode',
    'OpenCode',
    JSON.stringify({ type: 'key', key: 'go-key', metadata: { orgID: 'wrk-1' } }),
    1,
    1,
    1,
  );
  insert.run(
    'other',
    'opencode',
    'Default',
    JSON.stringify({ type: 'oauth', access: 'other-token', metadata: { orgID: 'wrk-2' } }),
    0,
    2,
    99,
  );
  database.close();

  const resets = [
    new Date(Date.now() + 5 * 3_600_000).toISOString(),
    new Date(Date.now() + 3 * 24 * 3_600_000).toISOString(),
    new Date(Date.now() + 20 * 24 * 3_600_000).toISOString(),
  ];
  t.mock.method(globalThis, 'fetch', (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    assert.equal(String(url), 'https://opencode.ai/inference/go/v1/usage');
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer go-key');
    assert.equal(headers.get('x-opencode-org-id'), 'wrk-1');
    return Promise.resolve(
      Response.json({
        usage: {
          rolling: { status: 'ok', percent: 4, resetsAt: resets[0] },
          weekly: { status: 'rate-limited', percent: 98, resetsAt: resets[1] },
          monthly: { status: 'ok', percent: 52, resetsAt: resets[2] },
        },
      }),
    );
  });
  const reading = await readOpenCodeUsage(AbortSignal.timeout(1_000));
  assert.deepEqual(
    reading.meters.map(({ id, window, usedPercent, resetsAt }) => [
      id,
      window,
      usedPercent,
      resetsAt,
    ]),
    [
      ['go_rolling', 'five_hour', 4, Date.parse(resets[0])],
      ['go_weekly', 'weekly', 100, Date.parse(resets[1])],
      ['go_monthly', 'monthly', 52, Date.parse(resets[2])],
    ],
  );
});

test('falls back to the legacy auth file and treats a missing Go plan as unmetered', async (t) => {
  const root = await dataRoot(t);
  await writeFile(
    join(root, 'auth.json'),
    JSON.stringify({ opencode: { type: 'api', key: 'legacy-key' } }),
  );
  t.mock.method(globalThis, 'fetch', (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    assert.equal(headers.get('authorization'), 'Bearer legacy-key');
    assert.equal(headers.get('x-opencode-org-id'), null);
    return Promise.resolve(new Response(null, { status: 403 }));
  });
  assert.deepEqual(await readOpenCodeUsage(AbortSignal.timeout(1_000)), {
    meters: [],
    unavailable: 'no_plan_limits',
  });
});
