const DEFAULTS = {
  apiBase: "https://api.openai.com/v1/chat/completions",
  apiKey: "",
  model: "gpt-4o-mini",
  systemPrompt: "你是数据分析助手。根据提供的表格和指标，总结关键发现、趋势、异常，并给出业务建议。输出简洁的要点。"
};

async function load() {
  const saved = await chrome.storage.local.get(Object.keys(DEFAULTS));
  const s = { ...DEFAULTS, ...saved };
  document.getElementById("apiBase").value = s.apiBase;
  document.getElementById("apiKey").value = s.apiKey;
  document.getElementById("model").value = s.model;
  document.getElementById("systemPrompt").value = s.systemPrompt;
}

async function save() {
  const apiBase = document.getElementById("apiBase").value.trim();
  const apiKey = document.getElementById("apiKey").value.trim();
  const model = document.getElementById("model").value.trim();
  const systemPrompt = document.getElementById("systemPrompt").value.trim();
  await chrome.storage.local.set({ apiBase, apiKey, model, systemPrompt });
  const s = document.getElementById("status");
  s.textContent = "已保存";
  setTimeout(() => { s.textContent = ""; }, 1500);
}

document.addEventListener("DOMContentLoaded", load);
document.getElementById("saveBtn").addEventListener("click", save);

