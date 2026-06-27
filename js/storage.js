// storage.js — localStorage 키/설정 관리 (작은 값만; 글·벡터는 vectorStore.js)
const PREFIX = "autoposting.v1.";
const K = {
  claudeKey: PREFIX + "claudeApiKey",
  voyageKey: PREFIX + "voyageApiKey",
  settings: PREFIX + "settings",
};

// 기본 설정값
const DEFAULT_SETTINGS = {
  model: "claude-sonnet-4-6",
  embedModel: "voyage-3.5",
  tone: "친근한 블로그체",
  length: "medium",
  topK: 3,
  perspective: "",
};

function read(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

export function getKeys() {
  return {
    claude: read(K.claudeKey, ""),
    voyage: read(K.voyageKey, ""),
  };
}

export function setKeys({ claude, voyage }) {
  try {
    if (claude !== undefined) localStorage.setItem(K.claudeKey, claude);
    if (voyage !== undefined) localStorage.setItem(K.voyageKey, voyage);
  } catch (e) {
    console.warn("키 저장 실패", e);
  }
}

export function getSettings() {
  try {
    const raw = localStorage.getItem(K.settings);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch) {
  const merged = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(K.settings, JSON.stringify(merged));
  } catch (e) {
    console.warn("설정 저장 실패", e);
  }
  return merged;
}
