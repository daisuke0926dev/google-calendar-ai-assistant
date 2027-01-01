// node --test tests/ai-provider.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

async function setup(settings, permitted = true) {
  const requests = [];
  const context = vm.createContext({
    URL,
    chrome: {
      storage: { local: { get: async () => ({ ...settings }) } },
      permissions: { contains: async () => permitted }
    },
    fetch: async (url, options) => {
      const body = JSON.parse(options.body);
      requests.push({ url, ...options, body });
      const content = body.response_format ? '{"action":"query"}' : 'こんにちは';
      return { ok: true, json: async () => ({ choices: [{ message: { content } }] }) };
    }
  });
  for (const file of ['ai-provider', 'openai-api']) {
    vm.runInContext(readFileSync(require.resolve('../scripts/' + file + '.js'), 'utf8'), context);
  }
  const api = vm.runInContext('openaiAPI', context);
  await api.loadSettings();
  return { api, requests, context };
}

for (const [aiProvider, host, model, key] of [
  [undefined, 'api.openai.com', 'gpt-4o-mini', 'old'],
  ['gemini', 'generativelanguage.googleapis.com', 'gemini-4-neon', 'direct'],
  ['deftrouter', 'api.deftrouter.com', 'google-gemini-4-neon', 'gateway']
]) {
  test(host + ' への意図解析・候補生成・会話でキーと形式を使い分ける', async () => {
    const { api, requests } = await setup({
      aiProvider, openaiModel: 'gpt-4o-mini', openaiKey: 'old',
      geminiKey: 'direct', deftrouterKey: 'gateway'
    });
    const message = ' 木曜の予定を確認 🗓️ mañana 내일 '.repeat(80);
    assert.equal((await api.parseScheduleIntent(message)).action, 'query');
    await api.generateSuggestions({}, [{ start: new Date(), duration: 30 }]);
    assert.equal(await api.generateResponse(message), 'こんにちは');
    assert.equal(requests.length, 3);
    assert.equal(requests[0].body.temperature, aiProvider ? undefined : 0.3);
    for (const req of requests) {
      assert.equal(new URL(req.url).hostname, host);
      assert.equal(req.headers.Authorization, 'Bearer ' + key);
      assert.equal(req.body.model, model);
      assert.equal(req.redirect, 'error');
    }
    assert.equal(requests[0].body.messages.at(-1).content, message);
    assert.equal(requests[2].body.messages.at(-1).content, message);
    assert.deepEqual(requests.map(r => r.body.response_format?.type),
      ['json_object', 'json_object', undefined]);
  });
}

test('接続先の変更・キーの未設定・権限の取り消し時は送信しない', async () => {
  for (const [key, permitted] of [['', true], ['direct', false], ['direct', true]]) {
    const settings = { aiProvider: 'gemini', geminiKey: key, openaiKey: 'old' };
    const { api, requests } = await setup(settings, permitted);
    if (key && permitted) settings.aiProvider = 'openai';
    await assert.rejects(api.generateResponse('以前の会話'));
    assert.equal(requests.length, 0);
  }
  await assert.rejects(setup({ aiProvider: 'unknown' }));
});

test('制限・不正なJSONで再送や接続先の変更をしない', async () => {
  const { api, context } = await setup({ aiProvider: 'deftrouter', deftrouterKey: 'gateway' });
  let calls = 0;
  context.fetch = async () => {
    calls++;
    return { ok: false, status: 429 };
  };
  await assert.rejects(api.generateResponse('テスト'), /429/);
  assert.equal(calls, 1);
  context.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ choices: [{ message: { content: '予定' } }] }) };
  };
  await assert.rejects(api.parseScheduleIntent('テスト'), /応答形式/);
  assert.equal(calls, 2);
});

test('既存のテンプレートをサイドパネルで再読み込みする', async () => {
  const { api, context } = await setup({ openaiKey: 'old' });
  let loaded = false;
  context.promptTemplateManager = { loadSettings: async () => { loaded = true; } };
  await api.loadSettings();
  assert.ok(loaded);
});
