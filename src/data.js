const HISTORY_KEY = "analysisHistory";

function escapeHtml(s) {
  return (s || "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
}

async function getHistory() {
  const data = await chrome.storage.local.get([HISTORY_KEY]);
  return data[HISTORY_KEY] || [];
}

function renderHistory(list) {
  const panel = document.getElementById("historyList");
  if (!list.length) {
    panel.innerHTML = '<div class="history-item"><div class="meta">暂无历史</div></div>';
    return;
  }
  panel.innerHTML = list.map((x, idx) => {
    const t = x.time ? new Date(x.time).toLocaleString() : "";
    const title = x.dashboardTitle || "未命名看板";
    return `<div class="history-item" data-idx="${idx}"><div class="title">${escapeHtml(title)}</div><div class="meta">${escapeHtml(t)}</div></div>`;
  }).join("");
}

function renderData(entry) {
  const meta = document.getElementById("meta");
  const json = document.getElementById("json");
  if (!entry) {
    meta.textContent = "";
    json.textContent = "";
    return;
  }
  const t = entry.time ? new Date(entry.time).toLocaleString() : "";
  const head = `${entry.dashboardTitle || "未命名看板"} • ${entry.url || ""} • ${t}`;
  meta.textContent = head;
  json.textContent = JSON.stringify(entry.data || {}, null, 2);
}

document.addEventListener("DOMContentLoaded", async () => {
  const list = await getHistory();
  renderHistory(list);
  renderData(list[0]);
  const panel = document.getElementById("historyList");
  panel.addEventListener("click", (e) => {
    const item = e.target.closest(".history-item");
    if (!item) return;
    const idx = Number(item.getAttribute("data-idx"));
    const entry = list[idx];
    renderData(entry);
  });
});
