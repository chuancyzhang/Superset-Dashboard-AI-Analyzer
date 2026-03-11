function setStatus(text) {
  const el = document.getElementById("status");
  el.textContent = text || "";
}

function escapeHtml(s) {
  return (s || "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
}

function markdownToHtml(md) {
  md = (md || "").replace(/\r\n/g, "\n");
  const blocks = [];
  // 1. Extract code blocks first to protect them from escaping
  md = md.replace(/```(?:[\w+-]+)?\n([\s\S]*?)```/g, (_, code) => {
    const html = `<pre><code>${escapeHtml(code)}</code></pre>`;
    const i = blocks.push(html) - 1;
    return `@@CODEBLOCK_${i}@@`;
  });
  
  // 2. Escape the rest of the markdown
  let esc = escapeHtml(md);
  
  // 3. Process inline code (backticks)
  esc = esc.replace(/`([^`]+)`/g, (_, c) => `<code>${escapeHtml(c)}</code>`);
  
  // 4. Process links and bold/italic
  esc = esc.replace(/\[([^\]]+)\]\((https?:\/\/[^\)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1<\/a>');
  esc = esc.replace(/\*\*(.+?)\*\*/g, '<strong>$1<\/strong>');
  esc = esc.replace(/(?<!\*)\*(?!\s)(.+?)\*(?!\*)/g, '<em>$1<\/em>');
  
  const lines = esc.split(/\n/);
  let out = "";
  let inUl = false;
  let inOl = false;
  for (let line of lines) {
    if (line.trim() === "") {
      if (inUl) { out += "</ul>"; inUl = false; }
      if (inOl) { out += "</ol>"; inOl = false; }
      continue;
    }
    const h = line.match(/^#{1,6}\s+(.*)$/);
    if (h) {
      const level = line.match(/^#{1,6}/)[0].length;
      if (inUl) { out += "</ul>"; inUl = false; }
      if (inOl) { out += "</ol>"; inOl = false; }
      out += `<h${level}>${h[1]}</h${level}>`;
      continue;
    }
    if (/^[-*]\s+/.test(line)) {
      const item = line.replace(/^[-*]\s+/, "");
      if (!inUl) { out += "<ul>"; inUl = true; }
      out += `<li>${item}</li>`;
      continue;
    }
    if (/^\d+\.\s+/.test(line)) {
      const item = line.replace(/^\d+\.\s+/, "");
      if (!inOl) { out += "<ol>"; inOl = true; }
      out += `<li>${item}</li>`;
      continue;
    }
    if (inUl) { out += "</ul>"; inUl = false; }
    if (inOl) { out += "</ol>"; inOl = false; }
    out += `<p>${line}</p>`;
  }
  if (inUl) out += "</ul>";
  if (inOl) out += "</ol>";
  
  // 5. Restore code blocks
  out = out.replace(/@@CODEBLOCK_(\d+)@@/g, (_, i) => blocks[Number(i)] || "");
  return out;
}

function setResult(text) {
  const el = document.getElementById("result");
  el.innerHTML = markdownToHtml(text || "");
}

function hideResult() {
  const el = document.getElementById("result");
  el.setAttribute("hidden", "");
  el.innerHTML = "";
}

function showResult() {
  const el = document.getElementById("result");
  el.removeAttribute("hidden");
}

let currentStreamId = null;

function startStreamAnalyze(payload, opts = {}) {
  return new Promise(async (resolve, reject) => {
    try {
      if (currentStreamId) {
        try { await chrome.runtime.sendMessage({ type: "cancelAnalyzeStream", streamId: currentStreamId }); } catch (_) {}
      }
      const streamId = String(Date.now());
      currentStreamId = streamId;
      let text = "";
      const onMsg = (message) => {
        if (!message || !message.type) return;
        if (message.streamId !== streamId) return;
        if (message.type === "analyzeProgress") {
          text += message.delta || "";
          setResult(text);
        } else if (message.type === "analyzeComplete") {
          chrome.runtime.onMessage.removeListener(onMsg);
          currentStreamId = null;
          resolve(text);
        } else if (message.type === "analyzeCanceled") {
          chrome.runtime.onMessage.removeListener(onMsg);
          if (typeof opts.onCancel === 'function') { try { opts.onCancel(); } catch (_) {} }
          currentStreamId = null;
          reject(new Error("已取消"));
        }
      };
      chrome.runtime.onMessage.addListener(onMsg);
      const res = await chrome.runtime.sendMessage({ type: "analyzeDataStream", payload, streamId });
      if (!res || !res.ok) {
        chrome.runtime.onMessage.removeListener(onMsg);
        currentStreamId = null;
        reject(new Error(res && res.error ? res.error : "启动流式分析失败"));
        return;
      }
    } catch (e) {
      currentStreamId = null;
      reject(e);
    }
  });
}

const HISTORY_KEY = "analysisHistory";

async function addHistory(entry) {
  const data = await chrome.storage.local.get([HISTORY_KEY]);
  let list = data[HISTORY_KEY] || [];
  list.unshift(entry);
  if (list.length > 100) list = list.slice(0, 100);
  await chrome.storage.local.set({ [HISTORY_KEY]: list });
}

async function getHistory() {
  const data = await chrome.storage.local.get([HISTORY_KEY]);
  return data[HISTORY_KEY] || [];
}

function renderHistory(list) {
  const panel = document.getElementById("historyPanel");
  if (!list.length) {
    panel.innerHTML = '<div class="history-empty">暂无历史</div>';
    return;
  }
  const head = `<div class="history-head"><span class="count">共 ${list.length} 条</span><span class="hint">点击条目回看</span></div>`;
  const items = list
    .map((x, idx) => {
      const t = x.time ? new Date(x.time).toLocaleString() : "";
      const title = x.dashboardTitle || "未命名看板";
      const url = x.url || "";
      return `<div class="history-item" data-idx="${idx}"><div class="title">${escapeHtml(title)}</div><div class="meta">${escapeHtml(t)} • ${escapeHtml(url)}</div></div>`;
    })
    .join("");
  panel.innerHTML = head + items;
}

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab && tab.id;
}

// Removed analyze function and its listener
// document.getElementById("analyzeBtn").addEventListener("click", analyze);

let chartList = [];

async function loadCharts() {
  setStatus("正在读取图表列表...");
  const tabId = await getActiveTabId();
  if (!tabId) {
    setStatus("未找到活动标签页");
    return;
  }
  try {
    let res;
    try {
      res = await chrome.tabs.sendMessage(tabId, { type: "listCharts" });
    } catch (_) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["src/contentScript.js"] });
      res = await chrome.tabs.sendMessage(tabId, { type: "listCharts" });
    }
    if (!res || !res.ok) {
      setStatus("读取失败");
      return;
    }
    chartList = res.payload.items || [];
    renderChartList(chartList);
    setStatus("已加载图表列表");
  } catch (e) {
    setStatus("出错");
    setResult(String(e));
  }
}

function renderChartList(list) {
  const panel = document.getElementById("chartSelectPanel");
  const filtered = (list || []).filter(x => (x.title && String(x.title).trim().length));
  if (!filtered.length) {
    panel.innerHTML = '<div class="chart-empty">未检测到图表</div>';
    return;
  }
  panel.innerHTML = filtered.map(x => `
    <div class="chart-item" data-idx="${x.index}">
      <input type="checkbox" class="chart-check" data-idx="${x.index}" />
      <div class="info">
        <div class="title">${escapeHtml(x.title)}</div>
        <div class="meta">${x.id ? `ID: ${x.id} • ` : ''}${x.href ? escapeHtml(x.href) : ''}</div>
      </div>
      <span class="status"></span>
    </div>
  `).join("");
}

// Removed toggleChartPanel function

async function analyzeSelectedChartsByList() {
  const el = document.getElementById("result");
  el.setAttribute("hidden", "");
  el.innerHTML = "";
  
  const checks = Array.from(document.querySelectorAll('.chart-check'));
  const indices = checks.filter(c => c.checked).map(c => Number(c.getAttribute('data-idx')));
  if (!indices.length) {
    setStatus("请先选择图表");
    return;
  }
  const names = indices.map(i => {
    const item = chartList.find(x => x.index === i);
    return item ? item.title : `图表 ${i}`;
  });
  setStatus(`分析中：${names.join('、')}`);
  const analyzeBtn = document.getElementById("analyzeSelectedChartsBtn");
  analyzeBtn.disabled = true;
  for (const i of indices) {
    const item = document.querySelector(`.chart-item[data-idx="${i}"]`);
    if (item) { item.classList.add('analyzing'); const s = item.querySelector('.status'); if (s) s.textContent = '分析中'; }
  }
  const tabId = await getActiveTabId();
  try {
    const res = await chrome.tabs.sendMessage(tabId, { type: "extractSelectedCharts", indices });
    if (!res || !res.ok) {
      const errMsg = res && res.error ? res.error : "提取失败";
      setStatus(errMsg);
      for (const i of indices) {
        const item = document.querySelector(`.chart-item[data-idx="${i}"]`);
        if (item) { 
          item.classList.remove('analyzing'); 
          const s = item.querySelector('.status'); 
          if (s) {
            s.textContent = '失败';
            s.title = errMsg;
          }
        }
      }
      analyzeBtn.disabled = false;
      return;
    }
    const charts = (res.payload && res.payload.data && res.payload.data.charts) ? res.payload.data.charts : [];
    const missing = charts.filter(c => !(c.series && c.series[0] && c.series[0].data && c.series[0].data.length));
    for (const m of missing) {
      const item = document.querySelector(`.chart-item[data-idx="${m.index}"]`);
      if (item) { item.classList.remove('analyzing'); const s = item.querySelector('.status'); if (s) s.textContent = `无数据(${m.type || '未知'})`; }
    }
    const validCharts = charts.filter(c => (c.series && c.series[0] && c.series[0].data && c.series[0].data.length));
    const validIndices = validCharts.map(c => c.index);
    setStatus(`正在调用大模型分析（流式）... 无数据：${missing.length}`);
    showResult();
    const finalText = await startStreamAnalyze(res.payload, {
      onCancel: () => {
        for (const i of indices) {
          const item = document.querySelector(`.chart-item[data-idx="${i}"]`);
          if (item) { item.classList.remove('analyzing'); const s = item.querySelector('.status'); if (s) s.textContent = '已取消'; }
        }
        const btn = document.getElementById("analyzeSelectedChartsBtn");
        btn.disabled = false;
      }
    });
    setStatus("分析完成（结果已保存至历史）");
    for (const i of validIndices) {
      const item = document.querySelector(`.chart-item[data-idx="${i}"]`);
      if (item) { item.classList.remove('analyzing'); const s = item.querySelector('.status'); if (s) s.textContent = '完成'; }
    }
    analyzeBtn.disabled = false;
    await addHistory({
      dashboardTitle: res.payload.dashboardTitle,
      url: res.payload.url,
      md: finalText,
      data: res.payload.data,
      time: Date.now()
    });
    // hideResult(); // Keep result visible
  } catch (e) {
    setStatus("出错: " + e.message);
    for (const i of indices) {
      const item = document.querySelector(`.chart-item[data-idx="${i}"]`);
      if (item) { 
        item.classList.remove('analyzing'); 
        const s = item.querySelector('.status'); 
        if (s) {
          s.textContent = '失败';
          s.title = e.message;
        }
      }
    }
    const analyzeBtn = document.getElementById("analyzeSelectedChartsBtn");
    analyzeBtn.disabled = false;
  }
}

document.getElementById("analyzeSelectedChartsBtn").addEventListener("click", analyzeSelectedChartsByList);
// Removed selectChartBtn listener
document.getElementById("selectAllChartsBtn").addEventListener("click", () => {
  const checks = Array.from(document.querySelectorAll('.chart-check'));
  const allChecked = checks.every(c => c.checked);
  for (const c of checks) c.checked = !allChecked;
});

// Auto load charts
loadCharts();


document.getElementById("toggleHistoryBtn").addEventListener("click", async () => {
  const panel = document.getElementById("historyPanel");
  const showing = !panel.hasAttribute("hidden");
  if (showing) {
    panel.setAttribute("hidden", "");
    return;
  }
  const list = await getHistory();
  renderHistory(list);
  panel.removeAttribute("hidden");
});

document.getElementById("clearHistoryBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ [HISTORY_KEY]: [] });
  renderHistory([]);
  setStatus("已清空历史");
});

document.getElementById("historyPanel").addEventListener("click", async (e) => {
  const item = e.target.closest(".history-item");
  if (!item) return;
  const idx = Number(item.getAttribute("data-idx"));
  const list = await getHistory();
  const h = list[idx];
  if (!h) return;
  setResult(h.md || "");
  setStatus("已加载历史");
  const el = document.getElementById("result");
  el.removeAttribute("hidden");
});

document.getElementById("extractPageDataBtn").addEventListener("click", async () => {
  const tabId = await getActiveTabId();
  if (!tabId) { setStatus("未找到活动标签页"); return; }
  setStatus("正在注入脚本提取页面数据...");
  try {
    let res;
    try {
      res = await chrome.tabs.sendMessage(tabId, { type: "extractAllInjectedData" });
    } catch (_) {
      await chrome.scripting.executeScript({ target: { tabId }, files: ["src/contentScript.js"] });
      res = await chrome.tabs.sendMessage(tabId, { type: "extractAllInjectedData" });
    }
    if (!res || !res.ok) { setStatus("提取失败"); showResult(); setResult(String(res && res.error ? res.error : "")); return; }
    const payload = res.payload || [];
    const data = Array.isArray(payload) ? payload : (payload.results || []);
    const debug = Array.isArray(payload) ? null : (payload.debug || null);
    const count = data.length;
    const summary = `提取到 ${count} 个图表原始数据`;
    showResult();
    const preview = JSON.stringify({ results: data.slice(0, 3), debug }, null, 2);
    setResult(summary + "\n\n```json\n" + preview + "\n```");
    setStatus(count > 0 ? "页面数据已提取" : "页面数据提取完成（未获取到任何图表数据）");
    await addHistory({ dashboardTitle: document.title + " 页面原始数据", url: "", md: summary, data: { injected: data, debug }, time: Date.now() });
  } catch (e) {
    setStatus("出错");
    showResult();
    setResult(String(e));
  }
});
