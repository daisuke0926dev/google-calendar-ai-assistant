// Chat Completions の接続先とキーを必ず対で選ぶ。未設定は既存の OpenAI。
const aiProviders = {
  openai: {
    label: 'OpenAI',
    key: 'openaiKey',
    url: 'https://api.openai.com/v1/chat/completions'
  },
  gemini: {
    label: 'Google Gemini',
    key: 'geminiKey',
    url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-4-neon'
  },
  deftrouter: {
    label: 'Deftrouter',
    key: 'deftrouterKey',
    url: 'https://api.deftrouter.com/v1/chat/completions',
    model: 'google-gemini-4-neon'
  }
};

function getAIProvider(id = 'openai') {
  if (!Object.hasOwn(aiProviders, id)) {
    throw new Error('設定でAIの接続先を選び直してください');
  }
  return aiProviders[id];
}

function hostPermission(provider) {
  return { origins: [new URL(provider.url).origin + '/*'] };
}

async function readAISettings() {
  const { local } = chrome.storage;
  const data = await local.get([
    'aiProvider', 'openaiModel', 'openaiKey', 'geminiKey', 'deftrouterKey'
  ]);
  const provider = getAIProvider(data.aiProvider);
  const permitted = provider === aiProviders.openai ||
    await chrome.permissions.contains(hostPermission(provider));
  return {
    provider,
    permitted,
    apiKey: data[provider.key],
    model: provider.model || data.openaiModel || 'gpt-4o'
  };
}
