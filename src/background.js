const DEFAULT_SETTINGS = {
  apiBase: "https://api.openai.com/v1/chat/completions",
  apiKey: "",
  model: "gpt-4o-mini",
  systemPrompt: "你是数据分析助手。根据提供的表格和指标，总结关键发现、趋势、异常，并给出业务建议。输出简洁的要点。"
};

const activeStreams = new Map();

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function callLLM(payload) {
  const settings = await getSettings();
  if (!settings.apiKey) throw new Error("未配置API Key");
  const messages = [
    { role: "system", content: settings.systemPrompt },
    { role: "user", content: payload }
  ];
  const res = await fetch(settings.apiBase, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${settings.apiKey}`
    },
    body: JSON.stringify({
      model: settings.model,
      messages,
      temperature: 0.2
    })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || "LLM 请求失败");
  }
  const data = await res.json();
  const choice = data.choices && data.choices[0];
  const content = choice && choice.message && choice.message.content;
  return content || "无有效返回";
}

async function callLLMStream(payload, streamId, onDelta) {
  const settings = await getSettings();
  if (!settings.apiKey) throw new Error("未配置API Key");
  const messages = [
    { role: "system", content: settings.systemPrompt },
    { role: "user", content: payload }
  ];
  const controller = new AbortController();
  activeStreams.set(streamId, controller);
  let res;
  try {
  res = await fetch(settings.apiBase, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${settings.apiKey}`
    },
    body: JSON.stringify({
      model: settings.model,
      messages,
      temperature: 0.2,
      stream: true
    }),
    signal: controller.signal
  });
  if (!res.ok || !res.body) {
    const text = await res.text();
    throw new Error(text || "LLM 请求失败");
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let done = false;
  let buffer = "";
  while (!done) {
    const { value, done: d } = await reader.read();
    done = d;
    if (value) {
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\n\n/);
      buffer = parts.pop() || "";
      for (const chunk of parts) {
        const lines = chunk.split(/\n/).filter(l => l.startsWith("data:"));
        for (const line of lines) {
          const dataStr = line.replace(/^data:\s*/, "");
          if (dataStr === "[DONE]") { onDelta(null, true); continue; }
          try {
            const json = JSON.parse(dataStr);
            const delta = json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content;
            if (delta) onDelta(delta, false);
          } catch (_) { /* ignore malformed */ }
        }
      }
    }
  }
  } catch (e) {
    if (controller.signal.aborted) {
      chrome.runtime.sendMessage({ type: "analyzeCanceled", streamId });
      return;
    }
    throw e;
  } finally {
    activeStreams.delete(streamId);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "analyzeData") {
    const { dashboardTitle, url, data } = message.payload || {};
    const text = JSON.stringify({ dashboardTitle, url, data });
    callLLM(text)
      .then(result => sendResponse({ ok: true, result }))
      .catch(err => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }
  if (message.type === "analyzeDataStream") {
    const { dashboardTitle, url, data } = message.payload || {};
    const streamId = message.streamId || String(Date.now());
    const text = JSON.stringify({ dashboardTitle, url, data });
    for (const [id, ctrl] of activeStreams) { try { ctrl.abort(); } catch (_) {} activeStreams.delete(id); }
    callLLMStream(text, streamId, (delta, done) => {
      if (done) {
        chrome.runtime.sendMessage({ type: "analyzeComplete", streamId });
      } else {
        chrome.runtime.sendMessage({ type: "analyzeProgress", streamId, delta });
      }
    })
      .then(() => sendResponse({ ok: true, streamId }))
      .catch(err => sendResponse({ ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }
  if (message.type === "cancelAnalyzeStream") {
    const { streamId } = message;
    const ctrl = streamId ? activeStreams.get(streamId) : null;
    if (ctrl) { try { ctrl.abort(); } catch (_) {} activeStreams.delete(streamId); }
    sendResponse({ ok: true });
    return true;
  }
});
