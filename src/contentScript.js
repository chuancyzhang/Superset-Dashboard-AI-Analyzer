// Inject the script immediately to catch network requests
(function injectInterceptor() {
    const s = document.createElement("script");
    s.src = chrome.runtime.getURL("src/inject.js");
    s.onload = function() { this.remove(); };
    (document.head || document.documentElement).appendChild(s);
})();

function createFloatingHint() {
    // 检查是否已存在
    if (document.getElementById('superset-ai-helper-hint')) return;
    // 检查是否已忽略或已刷新
    if (sessionStorage.getItem('superset_hint_dismissed')) return;

    const div = document.createElement('div');
    div.id = 'superset-ai-helper-hint';
    div.style.cssText = `
        position: fixed;
        bottom: 20px;
        right: 20px;
        z-index: 999999;
        background: #fff;
        border: 1px solid #e5e7eb;
        box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
        border-radius: 8px;
        padding: 16px;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        font-size: 14px;
        color: #374151;
        display: flex;
        flex-direction: column;
        gap: 8px;
        width: 300px;
        transition: opacity 0.3s ease;
    `;

    const title = document.createElement('div');
    title.style.fontWeight = '600';
    title.style.marginBottom = '4px';
    title.textContent = 'Superset AI 助手已就绪';
    
    const msg = document.createElement('div');
    msg.style.lineHeight = '1.5';
    msg.innerHTML = '为确保图表数据提取最准确（使用网络拦截模式），<b style="color:#2563eb">建议您刷新一下当前页面</b>。';

    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.justifyContent = 'flex-end';
    btnRow.style.marginTop = '8px';
    btnRow.style.gap = '8px';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = '知道了';
    closeBtn.style.cssText = `
        background: transparent;
        border: 1px solid #d1d5db;
        color: #374151;
        padding: 4px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
    `;
    closeBtn.onmouseover = () => closeBtn.style.background = '#f3f4f6';
    closeBtn.onmouseout = () => closeBtn.style.background = 'transparent';
    closeBtn.onclick = () => {
        div.remove();
        sessionStorage.setItem('superset_hint_dismissed', '1');
    };

    const refreshBtn = document.createElement('button');
    refreshBtn.textContent = '立即刷新';
    refreshBtn.style.cssText = `
        background: #2563eb;
        border: none;
        color: #fff;
        padding: 4px 12px;
        border-radius: 4px;
        cursor: pointer;
        font-size: 12px;
    `;
    refreshBtn.onmouseover = () => refreshBtn.style.background = '#1d4ed8';
    refreshBtn.onmouseout = () => refreshBtn.style.background = '#2563eb';
    refreshBtn.onclick = () => {
        sessionStorage.setItem('superset_hint_dismissed', '1');
        location.reload();
    };

    btnRow.appendChild(closeBtn);
    btnRow.appendChild(refreshBtn);

    div.appendChild(title);
    div.appendChild(msg);
    div.appendChild(btnRow);

    document.body.appendChild(div);
}

// 在页面加载完成后稍作延迟显示
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => setTimeout(createFloatingHint, 1000));
} else {
    setTimeout(createFloatingHint, 1000);
}

function extractTables(root = document) {
  const tables = [];
  const tableEls = Array.from(root.querySelectorAll("table"));
  for (const t of tableEls) {
    const headers = [];
    const thead = t.querySelector("thead");
    if (thead) {
      const ths = Array.from(thead.querySelectorAll("th"));
      for (const th of ths) headers.push(th.textContent.trim());
    } else {
      const firstRow = t.querySelector("tr");
      if (firstRow) {
        const tds = Array.from(firstRow.querySelectorAll("td, th"));
        for (const c of tds) headers.push(c.textContent.trim());
      }
    }
    const rows = [];
    const trs = Array.from(t.querySelectorAll("tbody tr"));
    for (const tr of trs.slice(0, 50)) {
      const cells = Array.from(tr.querySelectorAll("td"));
      rows.push(cells.map(c => c.textContent.trim()));
    }
    if (headers.length || rows.length) {
      tables.push({ headers, rows });
    }
  }
  return tables;
}

function extractMetrics(root = document) {
  const metrics = [];
  const candidates = [
    ...root.querySelectorAll('[data-test*="big-number"], .big-number, .ant-statistic-content-value')
  ];
  for (const el of candidates) {
    const text = el.textContent.trim();
    if (!text) continue;
    const hasNumber = /[-+]?\d{1,3}(?:[\s,]?\d{3})*(?:\.\d+)?/.test(text);
    if (hasNumber) metrics.push(text);
  }
  return Array.from(new Set(metrics)).slice(0, 100);
}

function extractTitles(root = document) {
  const titles = [];
  const t1 = root.querySelector('[data-test="dashboard-title"], .dashboard-title');
  if (t1) titles.push(t1.textContent.trim());
  const chartTitles = root.querySelectorAll('[data-test*="chart" i] h1, [data-test*="chart" i] h2, [data-test*="slice" i] h1, [data-test*="slice" i] h2, .chart-header, .dashboard-component-header');
  for (const el of chartTitles) {
    const txt = el.textContent.trim();
    if (txt) titles.push(txt);
  }
  return Array.from(new Set(titles)).slice(0, 50);
}

function extractDashboard() {
  const tables = extractTables();
  const metrics = extractMetrics();
  const titles = extractTitles();
  const payload = { titles, metrics, tables };
  return payload;
}

function findChartCandidates() {
  const selectors = [
    '.dashboard-component-chart',
    '.chart-container',
    '.slice-container',
    '[data-test*="chart"]',
    '[data-test*="slice"]',
    '.dashboard-chart',
    '.dashboard-component',
    '.grid-container .dashboard-component-chart',
    '.dashboard-grid .dashboard-component-chart'
  ];
  const nodes = [];
  for (const sel of selectors) {
    for (const el of document.querySelectorAll(sel)) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) nodes.push(el);
    }
  }
  const uniqueNodes = Array.from(new Set(nodes));

  // Strategy: Deduplicate by Slice ID (Prefer Inner Node)
  const nodeMap = new Map(); // id -> node
  const noIdNodes = [];

  for (const el of uniqueNodes) {
    const id = parseSliceId(el);
    if (id) {
      if (nodeMap.has(id)) {
        const existing = nodeMap.get(id);
        // If existing contains el, el is inner -> replace existing with el
        if (existing.contains(el)) {
          nodeMap.set(id, el);
        }
        // If el contains existing, existing is inner -> keep existing
        // If disjoint, keep existing (first found)
      } else {
        nodeMap.set(id, el);
      }
    } else {
      noIdNodes.push(el);
    }
  }

  const finalNodes = Array.from(nodeMap.values());

  // Filter no-id nodes
  // 1. Keep only innermost no-id nodes
  const innerNoIdNodes = noIdNodes.filter(n => !noIdNodes.some(other => n !== other && n.contains(other)));

  // 2. Discard no-id nodes that are related to accepted ID nodes
  for (const el of innerNoIdNodes) {
    const isRelated = finalNodes.some(p => p.contains(el) || el.contains(p));
    if (!isRelated) {
      finalNodes.push(el);
    }
  }

  // Sort by visual position (top-left to bottom-right)
  finalNodes.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    if (Math.abs(ra.top - rb.top) > 10) return ra.top - rb.top;
    return ra.left - rb.left;
  });

  return finalNodes;
}

function getText(el) {
  return (el && (el.textContent || el.innerText) || '').trim();
}

function getChartTitle(el) {
  const tries = [
    ...el.querySelectorAll('.editable-title, .editable-title a, .dashboard-component-header, .chart-header, .slice-header, .chart-title, [data-test="slice-title"], [data-test="chart-title"], [role="heading"], h1, h2, h3')
  ];
  for (const n of tries) {
    const t = getText(n);
    if (t) return t;
  }
  const aria = el.getAttribute('aria-label');
  if (aria && aria.trim()) return aria.trim();
  const parent = el.closest('.dashboard-component, .dashboard-component-chart, .chart-container, .slice-container');
  if (parent) {
    const h = parent.querySelector('.dashboard-component-header, .chart-header, .slice-header, .chart-title, [role="heading"], h1, h2, h3');
    const t = getText(h);
    if (t) return t;
  }
  let prev = el.previousElementSibling;
  for (let i = 0; i < 3 && prev; i++) {
    const t = getText(prev);
    if (t) return t;
    prev = prev.previousElementSibling;
  }
  return '';
}

function getChartType(el) {
  const slice = el.closest('.chart-slice') || el.querySelector('.chart-slice');
  const vt = slice && slice.getAttribute('data-test-viz-type');
  if (vt) return vt;
  const svg = el.querySelector('svg.nvd3-svg');
  if (svg) return 'nvd3';
  const classes = Array.from((el.getAttribute('class') || '').split(/\s+/));
  const ech = classes.find(c => /^echarts_/.test(c));
  if (ech) return ech;
  if (el.querySelector('.echarts_area')) return 'echarts_area';
  if (el.querySelector('.echarts_timeseries_bar')) return 'echarts_timeseries_bar';
  if (el.querySelector('.pie')) return 'echarts_pie';
  return 'unknown';
}

function parseSliceId(el) {
  const a = el.querySelector('.editable-title a, a[href*="slice_id="]');
  if (!a) return null;
  try {
    const href = a.getAttribute('href') || '';
    const url = new URL(href, location.origin);
    const id = url.searchParams.get('slice_id');
    return id ? Number(id) : null;
  } catch (_) {
    return null;
  }
}

function parseNumber(text) {
  if (!text) return null;
  const t = String(text).replace(/[\\s,，%]/g, '');
  const n = Number(t);
  return isNaN(n) ? null : n;
}

function extractNVD3Data(el) {
  const svg = el.querySelector('svg.nvd3-svg');
  if (!svg) return null;
  const xTicks = Array.from(svg.querySelectorAll('.nv-x .tick text')).map(t => (t.textContent || '').trim()).filter(Boolean);
  const labels = Array.from(el.querySelectorAll('.bar-chart-label-group .bar-chart-label')).map(t => (t.textContent || '').trim()).filter(Boolean);
  const values = labels.map(parseNumber).filter(v => v !== null);
  if (!xTicks.length || !values.length) return null;
  const len = Math.min(xTicks.length, values.length);
  const data = [];
  for (let i = 0; i < len; i++) data.push({ x: xTicks[i], y: values[i] });
  return { type: 'nvd3-multibar', series: [{ name: 'value', data }] };
}

function extractNVD3DistBar(el) {
  const svg = el.querySelector('svg.nvd3-svg');
  if (!svg) return null;
  const rects = Array.from(svg.querySelectorAll('.nv-barsWrap .nv-group rect, .nv-barsWrap .nv-bar'));
  if (!rects.length) return null;
  const groups = new Map();
  for (const r of rects) {
    const d = r.__data__;
    if (!d) continue;
    const seriesIdx = typeof d.series === 'number' ? d.series : 0;
    const arr = groups.get(seriesIdx) || [];
    const x = (typeof d.x === 'string' ? d.x : String(d.x || '')) || '';
    const y = typeof d.y === 'number' ? d.y : parseNumber(d.y);
    if (y !== null) arr.push({ x, y });
    groups.set(seriesIdx, arr);
  }
  let data = [];
  if (groups.size) {
    const first = groups.values().next().value || [];
    data = first.filter(it => it.x || it.y !== null);
  }
  if (!data.length) {
    const xTicks = Array.from(svg.querySelectorAll('.nv-x .tick text')).map(t => (t.textContent || '').trim()).filter(Boolean);
    const bars = Array.from(svg.querySelectorAll('.nv-barsWrap .nv-group rect'));
    const ys = bars.map(r => {
      const d = r.__data__; 
      if (!d) return null;
      return typeof d.y === 'number' ? d.y : parseNumber(d.y);
    }).filter(v => v !== null);
    const len = Math.min(xTicks.length, ys.length);
    for (let i = 0; i < len; i++) data.push({ x: xTicks[i], y: ys[i] });
  }
  return data.length ? { type: 'nvd3-distbar', series: [{ name: 'value', data }] } : null;
}

function processEChartsOption(opt) {
  if (!opt) return null;
  const xAxisData = opt && opt.xAxis && opt.xAxis[0] && opt.xAxis[0].data ? opt.xAxis[0].data : null;
  const yAxisData = opt && opt.yAxis && opt.yAxis[0] && opt.yAxis[0].data ? opt.yAxis[0].data : null;
  function flattenTree(nodes) {
    const out = [];
    const stack = Array.isArray(nodes) ? [...nodes] : [];
    while (stack.length) {
      const n = stack.shift();
      if (!n) continue;
      const val = typeof n.value === 'number' ? n.value : parseNumber(n.value);
      if (val !== null && (n.name || n.label)) out.push({ x: formatXValue(n.name || n.label || ''), y: val });
      const children = n.children || n.data || n.items || n.nodes;
      if (children && children.length) stack.push(...children);
    }
    return out;
  }
  function fromDataset(s) {
    const ds = opt && opt.dataset && opt.dataset[0];
    const src = ds && ds.source;
    const dims = ds && ds.dimensions;
    const header = ds && ds.sourceHeader ? true : false;
    const enc = s && s.encode;
    if (!src || !enc) return null;
    function keyOf(v) {
      if (Array.isArray(v)) v = v[0];
      if (typeof v === 'number' && Array.isArray(dims)) return dims[v];
      return v;
    }
    const xKey = keyOf(enc.x);
    const yKey = keyOf(enc.y);
    if (xKey == null || yKey == null) return null;
    if (Array.isArray(src) && src.length && Array.isArray(src[0])) {
      let rows = src;
      let useDims = Array.isArray(dims) ? dims : null;
      if (!useDims && header) {
        useDims = src[0];
        rows = src.slice(1);
      }
      const xi = typeof xKey === 'number' ? xKey : (Array.isArray(useDims) ? useDims.indexOf(xKey) : 0);
      const yi = typeof yKey === 'number' ? yKey : (Array.isArray(useDims) ? useDims.indexOf(yKey) : 1);
      const data = rows.map(row => {
        const xv = row[xi];
        const yv = row[yi];
        return { x: formatXValue(xv), y: (typeof yv === 'number' ? yv : parseNumber(yv)) };
      }).filter(d => d.y !== null);
      return data;
    } else {
      const data = src.map(row => {
        const xv = row[xKey];
        const yv = row[yKey];
        return { x: formatXValue(xv), y: (typeof yv === 'number' ? yv : parseNumber(yv)) };
      }).filter(d => d.y !== null);
      return data;
    }
  }
  const series = (opt.series || []).map(s => {
    let data = [];
    if (s && s.type && (s.type === 'treemap' || s.type === 'sunburst')) {
      data = flattenTree(s.data || []);
    } else if (s && s.type === 'boxplot') {
      const xs = xAxisData && xAxisData.length ? xAxisData : null;
      data = (s.data || []).map((arr, i) => {
        const m = Array.isArray(arr) && arr.length >= 3 ? arr[2] : null;
        const y = typeof m === 'number' ? m : parseNumber(m);
        return { x: formatXValue(xs ? xs[i] : i + 1), y };
      }).filter(d => d.y !== null);
    } else if (s && s.type === 'heatmap') {
      data = (s.data || []).map(d => {
        const val = Array.isArray(d) ? d[2] : (d && d.value && Array.isArray(d.value) ? d.value[2] : d && d.value);
        const xi = Array.isArray(d) ? d[0] : (d && d.value && Array.isArray(d.value) ? d.value[0] : null);
        const yi = Array.isArray(d) ? d[1] : (d && d.value && Array.isArray(d.value) ? d.value[1] : null);
        const xl = xAxisData && xi != null ? xAxisData[xi] : xi;
        const yl = yAxisData && yi != null ? yAxisData[yi] : yi;
        const y = typeof val === 'number' ? val : parseNumber(val);
        return { x: formatXValue(xl) + '-' + formatXValue(yl), y };
      }).filter(d => d.y !== null);
    } else if (s && s.type === 'radar') {
      const ind = opt && opt.radar && opt.radar[0] && opt.radar[0].indicator ? opt.radar[0].indicator.map(i => i.name) : null;
      const v = s.data && s.data[0] && (Array.isArray(s.data[0].value) ? s.data[0].value : null);
      if (v && v.length) {
        data = v.map((y, i) => ({ x: formatXValue(ind && ind[i] ? ind[i] : i + 1), y: (typeof y === 'number' ? y : parseNumber(y)) })).filter(d => d.y !== null);
      }
    } else if (Array.isArray(s.data)) {
      if (s.data.length && typeof s.data[0] === 'object' && s.data[0] !== null) {
        const d0 = s.data[0];
        if ('value' in d0 && Array.isArray(d0.value)) {
          data = s.data.map(d => {
            const arr = d.value;
            const x = arr && arr.length ? arr[0] : null;
            const yv = arr && arr.length > 1 ? arr[1] : null;
            const y = typeof yv === 'number' ? yv : parseNumber(yv);
            return { x: formatXValue(x || ''), y };
          }).filter(d => d.y !== null);
        } else if ('value' in d0) {
          data = s.data.map(d => ({ x: formatXValue(d.name || ''), y: (typeof d.value === 'number' ? d.value : parseNumber(d.value)) })).filter(d => d.y !== null);
        } else if (Array.isArray(d0)) {
          data = s.data.map(arr => {
            const x = arr && arr.length ? arr[0] : null;
            const yv = arr && arr.length > 1 ? arr[1] : null;
            const y = typeof yv === 'number' ? yv : parseNumber(yv);
            return { x: formatXValue(x || ''), y };
          }).filter(d => d.y !== null);
        } else {
          const ds = fromDataset(s);
          if (ds && ds.length) data = ds;
        }
      } else {
        const xs = xAxisData && xAxisData.length ? xAxisData : s.data.map((_, i) => String(i + 1));
        data = s.data.map((v, i) => ({ x: formatXValue(xs[i] || ''), y: (typeof v === 'number' ? v : parseNumber(v)) })).filter(d => d.y !== null);
      }
    } else {
      const ds = fromDataset(s);
      if (ds && ds.length) data = ds;
    }
    return { name: s.name || '', data };
  }).filter(s => s.data && s.data.length);
  return series.length ? { type: 'echarts', series } : null;
}

function getDashboardId() {
  const match = location.pathname.match(/\/superset\/dashboard\/(\d+|[a-zA-Z0-9_-]+)\/?/);
  if (match) return match[1];
  const params = new URLSearchParams(location.search);
  if (params.get('dashboard_id')) return params.get('dashboard_id');
  return null;
}

async function fetchExploreJson(sliceId, dashboardId) {
  if (!sliceId) return null;
  try {
    const params = new URLSearchParams();
    params.append('form_data', JSON.stringify({ slice_id: sliceId }));
    if (dashboardId) params.append('dashboard_id', dashboardId);
    
    const url = `${location.origin}/superset/explore_json/?${params.toString()}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch (e) {
    console.warn('Fetch explore_json failed', e);
    return null;
  }
}

function formatXValue(val) {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  if (s === "") return "";
  const num = Number(val);
  if (!isNaN(num)) {
    // timestamp in ms (approx year 2000+)
    if (num > 946684800000) { 
        try { return new Date(num).toISOString().slice(0, 10); } catch(e) { return s; }
    }
    // timestamp in s (approx year 2000+)
    if (num > 946684800 && num < 100000000000) {
        try { return new Date(num * 1000).toISOString().slice(0, 10); } catch(e) { return s; }
    }
  }
  return s;
}

function processExploreJson(json) {
  if (!json || !json.data) return null;
  // Check for NVD3-like format: [{key: 'Name', values: [{x,y}, ...]}]
  if (Array.isArray(json.data) && json.data.length > 0 && json.data[0].values && Array.isArray(json.data[0].values)) {
    const series = json.data.map(item => ({
      name: item.key,
      data: item.values.map(v => ({
        x: formatXValue(v.x),
        y: v.y
      }))
    }));
    return { series };
  }
  return processSupersetProps(json);
}

function processSupersetProps(raw) {
  if (!raw) return null;
  // Support standard Superset API response structure
  // Handle various locations of data array:
  // 1. raw.data (direct)
  // 2. raw.result[0].data (Superset v1 API)
  // 3. raw.results[0].data (Legacy)
  let dataset = raw;
  if (raw.result && Array.isArray(raw.result) && raw.result[0] && raw.result[0].data) {
      dataset = raw.result[0];
  } else if (raw.results && Array.isArray(raw.results) && raw.results[0] && raw.results[0].data) {
      dataset = raw.results[0];
  }

  const data = dataset.data || raw.data;
  const colnames = dataset.colnames || raw.colnames;

  if (!Array.isArray(data) || data.length === 0) return null;
  
  // Helper to check if a value is numeric
  const isNum = (v) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v));

  let xKey, yKey;
  
  // Robust key detection using colnames if available
  if (colnames && Array.isArray(colnames) && colnames.length > 0) {
      // Analyze columns based on first row of data
      const firstRow = data[0];
      const colTypes = colnames.map(k => {
          const val = firstRow[k];
          return { key: k, isNum: isNum(val) };
      });
      
      // Strategy: Find X (Time/Category) and Y (Value)
       
       // 1. Try to find explicit Time/Category keywords for X
       const xKeywords = /time|date|ds|dttm|timestamp/i;
       let xCol = colTypes.find(c => xKeywords.test(c.key));
       
       // 2. If no keyword match, prefer non-numeric (Category)
       if (!xCol) {
           xCol = colTypes.find(c => !c.isNum);
       }
       
       if (xCol) {
           xKey = xCol.key;
           // Y is the first numeric column that is NOT X
           const yCol = colTypes.find(c => c.isNum && c.key !== xKey);
           yKey = yCol ? yCol.key : null;
           
           // If no numeric Y found, just take the first other column
           if (!yKey) {
               const other = colTypes.find(c => c.key !== xKey);
               yKey = other ? other.key : null;
           }
       } else {
           // All numeric? (e.g. TimeSeries with timestamp). Assume [0] is X, [1] is Y.
           xKey = colnames[0];
           yKey = colnames[1] || colnames[0];
       }
  } else {
      // Fallback to object keys if colnames missing
      const keys = Object.keys(data[0]);
      if (keys.length === 0) return null;
      
      // Analyze keys
      const firstRow = data[0];
      const keyTypes = keys.map(k => ({ key: k, isNum: isNum(firstRow[k]) }));
      
      const numCol = keyTypes.find(c => c.isNum);
      if (numCol) {
          yKey = numCol.key;
          const xCol = keyTypes.find(c => c.key !== yKey);
          xKey = xCol ? xCol.key : keys[0];
      } else {
          xKey = keys[0];
          yKey = keys[1] || keys[0];
      }
  }

  // Final check to ensure we have keys
  if (!xKey || !yKey) return null;

  const seriesData = data.map(d => ({
    x: formatXValue(d[xKey]),
    y: typeof d[yKey] === 'number' ? d[yKey] : parseNumber(d[yKey])
  })).filter(d => d.y !== null);
  
  if (seriesData.length === 0) return null;

  // Also construct a full table view from the raw data
  // This is critical for pivot tables or when DOM extraction fails
  let table = null;
  if (colnames && Array.isArray(colnames) && colnames.length > 0) {
      const headers = colnames;
      // Identify time columns to format them in the table view as well
      const timeCols = colnames.filter(k => /time|date|ds|dttm|timestamp/i.test(k));
      const rows = data.map(row => {
          return headers.map(h => {
              const val = row[h];
              if (timeCols.includes(h)) {
                  return formatXValue(val);
              }
              return val;
          });
      });
      table = { headers, rows };
  } else {
      // Fallback: use keys from first object
      const keys = Object.keys(data[0]);
      if (keys.length > 0) {
        const headers = keys;
        const timeCols = keys.filter(k => /time|date|ds|dttm|timestamp/i.test(k));
        const rows = data.map(row => {
            return headers.map(h => {
                const val = row[h];
                if (timeCols.includes(h)) {
                    return formatXValue(val);
                }
                return val;
            });
        });
        table = { headers, rows };
      }
  }
  
  return { type: 'superset_props', series: [{ name: yKey, data: seriesData }], table };
}

function extractEChartsData(el) {
  try {
    const container = el.querySelector('[id^="chart-id-"]') || el.querySelector('.echarts_area, .pie, .echarts_timeseries_bar');
    if (!container) return null;
    const echarts = window.echarts;
    if (!echarts) return null;
    let inst = echarts.getInstanceByDom(container);
    if (!inst) {
      let idAttr = container.getAttribute('_echarts_instance_');
      if (!idAttr) {
        const nodeWithId = container.querySelector('[_echarts_instance_]');
        if (nodeWithId) idAttr = nodeWithId.getAttribute('_echarts_instance_');
      }
      if (idAttr && echarts.getInstanceById) inst = echarts.getInstanceById(idAttr);
    }
    if (!inst || !inst.getOption) return null;
    const opt = inst.getOption();
    return processEChartsOption(opt);
  } catch (_) {
    return null;
  }
}

let selecting = false;
let cleanupSelect = null;

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "extractDashboardData") {
    try {
      const dashboardTitle = document.title;
      const url = location.href;
      const data = extractDashboard();
      sendResponse({ ok: true, payload: { dashboardTitle, url, data } });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
    return;
  }
  if (message.type === "selectChartOnce") {
    try {
      if (selecting && cleanupSelect) cleanupSelect();
      selecting = true;
      const style = document.createElement('style');
      style.textContent = '.__ai-select{position:relative;cursor:pointer;border-radius:8px;box-shadow:0 0 0 2px #2563eb,0 0 0 6px rgba(37,99,235,0.15);transition:box-shadow .2s ease}.__ai-select:hover{box-shadow:0 0 0 2px #1d4ed8,0 0 0 8px rgba(29,78,216,0.15)}';
      document.head.appendChild(style);
      const cands = findChartCandidates();
      for (const el of cands) el.classList.add('__ai-select');
      const onClick = (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const target = cands.find(el => el.contains(ev.target));
        if (!target) return;
        finish(target);
      };
      const onKey = (ev) => {
        if (ev.key === 'Escape') finish(null, '已取消');
      };
      document.addEventListener('click', onClick, true);
      document.addEventListener('keydown', onKey, true);
      const timer = setTimeout(() => finish(null, '超时'), 30000);
      function finish(target, err) {
        clearTimeout(timer);
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('keydown', onKey, true);
        for (const el of cands) el.classList.remove('__ai-select');
        style.remove();
        selecting = false;
        if (!target) {
          sendResponse({ ok: false, error: err || '未选中图表' });
          return;
        }
        try {
          const titles = extractTitles(target);
          const metrics = extractMetrics(target);
          const tables = extractTables(target);
          const data = { titles, metrics, tables };
          const dashboardTitle = titles[0] || (document.title + ' 选中图表');
          const url = location.href;
          sendResponse({ ok: true, payload: { dashboardTitle, url, data } });
        } catch (e) {
          sendResponse({ ok: false, error: String(e) });
        }
      }
      cleanupSelect = () => finish(null, '已取消');
      return true;
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  }
  if (message.type === "listCharts") {
    try {
      const cands = findChartCandidates();
      const items = cands.map((el, idx) => {
        const title = getChartTitle(el) || '';
        const id = parseSliceId(el);
        const a = el.querySelector('.editable-title a, a[href*="slice_id="]');
        const href = a ? a.getAttribute('href') : '';
        const type = getChartType(el);
        return { index: idx, title, id, href, type };
      });
      sendResponse({ ok: true, payload: { items } });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  }
  if (message.type === "extractSelectedCharts") {
    (async () => {
      try {
        const { indices } = message;
        
        // 1. 尝试通过注入脚本获取页面原生数据 (ECharts options, React Props)
        let injectedData = { results: [] };
        try {
          injectedData = await fetchInjectedData();
        } catch (e) {
          console.warn("注入获取数据失败:", e);
        }

        const cands = findChartCandidates();
        const charts = [];
        for (const i of indices || []) {
          try {
            const el = cands[i];
            if (!el) continue;
            const titles = Array.from(new Set([getChartTitle(el), ...extractTitles(el)])).filter(Boolean);
            const metrics = extractMetrics(el);
            const tables = extractTables(el);
            let series = null;

            // 尝试匹配注入的数据
            const sliceId = parseSliceId(el);
            let injectedItem = null;
            if (sliceId) {
              injectedItem = injectedData.results.find(r => r.id == sliceId);
            }
            
            // 策略1: 使用注入的ECharts Option
            if (injectedItem && injectedItem.echarts) {
              try {
                const parsed = processEChartsOption(injectedItem.echarts);
                if (parsed && parsed.series && parsed.series.length) {
                  series = parsed.series;
                }
              } catch(e) { console.warn("Error processing injected echarts:", e); }
            }

            // 策略1.5: 使用注入的React Props
            if (injectedItem && injectedItem.props) {
              try {
                // Check if we found an ECharts option inside props (from inject.js detection)
                if (injectedItem.props.echarts) {
                   const parsed = processEChartsOption(injectedItem.props.echarts);
                   if (parsed && parsed.series && parsed.series.length) {
                     if (!series) series = parsed.series;
                   }
                } else {
                   const pData = processSupersetProps(injectedItem.props);
                   if (pData) {
                     if (!series && pData.series) series = pData.series;
                     if (pData.table) tables.unshift(pData.table);
                   }
                }
              } catch(e) { console.warn("Error processing injected props:", e); }
            }

            // 策略1.8: 使用注入的 Network Data (最稳)
            let networkJson = null;
            if (injectedItem && injectedItem.network) {
              try {
                let netData = injectedItem.network;
                // Handle full response vs single item
                if (netData.result && Array.isArray(netData.result)) {
                     netData = netData.result[0];
                }
                networkJson = netData;
                const pData = processSupersetProps(netData);
                if (pData) {
                  if (!series && pData.series) series = pData.series;
                  if (pData.table) tables.unshift(pData.table);
                }
              } catch(e) { console.warn("Error processing injected network data:", e); }
            }
            
            // 策略1.9: 主动获取 explore_json (补充或兜底)
            let exploreJson = null;
            // Always try to fetch explore_json if we don't have a good table or series, OR if we just want to be sure.
            // But to avoid too many requests, maybe only if sliceId is present.
            // Given the user request, we should prioritize this data for "tables" if available.
            if (sliceId) { 
              try {
                  const dashId = getDashboardId();
                  // We can skip if we already got a table from network/props that looks good? 
                  // But often explore_json has the rawest data.
                  // Let's only fetch if we haven't found a table yet OR if series is missing.
                  const hasGoodTable = tables.some(t => t.rows && t.rows.length > 0 && t.headers && t.headers.length > 0 && t.headers[0] !== "");
                  
                  if (!series || !hasGoodTable) {
                    exploreJson = await fetchExploreJson(sliceId, dashId);
                    if (exploreJson) {
                        const pData = processExploreJson(exploreJson);
                        if (pData) {
                            if (pData.series) series = pData.series; // 优先使用 active fetch 的结果
                            if (pData.table) tables.unshift(pData.table);
                        }
                    }
                  }
              } catch(e) { console.warn("Active fetch explore_json failed:", e); }
            }

            // 策略2: 原有DOM提取 (NVD3等)
            if (!series) {
              try {
                const nvd3 = extractNVD3Data(el);
                if (nvd3 && nvd3.series && nvd3.series[0] && nvd3.series[0].data && nvd3.series[0].data.length) {
                  series = nvd3.series;
                }
              } catch(e) {}
            }
            if (!series) {
              try {
                const dist = extractNVD3DistBar(el);
                if (dist && dist.series && dist.series[0] && dist.series[0].data && dist.series[0].data.length) {
                  series = dist.series;
                }
              } catch(e) {}
            }
            if (!series) {
              const ech = extractEChartsData(el);
              if (ech && ech.series && ech.series[0] && ech.series[0].data && ech.series[0].data.length) {
                series = ech.series;
              }
            }
            const type = getChartType(el);
            
            // Debug info construction
            let debugInfo = { source: 'dom' };
            if (injectedItem) {
                debugInfo = {
                    source: 'injected',
                    idMatch: true,
                    hasEcharts: !!injectedItem.echarts,
                    hasProps: !!injectedItem.props,
                    hasNetwork: !!injectedItem.network,
                    injectDebug: injectedItem.debug
                };
            }
            
            // Final pass: ensure all x values are formatted
            if (series) {
                series.forEach(s => {
                    if (Array.isArray(s.data)) {
                        s.data.forEach(d => {
                            d.x = formatXValue(d.x);
                        });
                    }
                });
            }

            charts.push({ index: i, titles, metrics, tables, series, type, debug: debugInfo });
          } catch (err) {
            console.error("Error extracting chart index " + i, err);
            // Push an error entry so the UI knows it failed for this specific chart
            charts.push({ index: i, error: String(err), type: 'error' });
          }
        }
        const titles = Array.from(new Set(charts.flatMap(x => x.titles))).slice(0, 100);
        const seriesVals = charts.flatMap(c => (c.series && c.series[0] ? c.series[0].data.map(d => d.y) : []));
        const allMetrics = Array.from(new Set([...charts.flatMap(x => x.metrics), ...seriesVals.map(v => String(v))])).slice(0, 200);
        const tables = charts.flatMap(x => x.tables);
        const dashboardTitle = (titles[0] || document.title) + ` 已选择${charts.length}图表`;
        const url = location.href;
        sendResponse({ ok: true, payload: { dashboardTitle, url, data: { titles, metrics: allMetrics, tables, charts } } });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }
  if (message.type === "extractAllInjectedData") {
    (async () => {
      try {
        const data = await fetchInjectedData();
        sendResponse({ ok: true, payload: data });
      } catch (e) {
        sendResponse({ ok: false, error: String(e) });
      }
    })();
    return true;
  }
});

function fetchInjectedData() {
  return new Promise((resolve) => {
    // Check if we already have the data in our own cache (communicated via window messages previously)
    // Actually, we can just ask the injected script to return what it has.
    
    let resolved = false;
    const onMsg = (event) => {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.type !== "SUPERSET_DATA_Response") return;
      window.removeEventListener("message", onMsg);
      resolved = true;
      resolve(d.payload);
    };
    window.addEventListener("message", onMsg);
    
    // Trigger the extraction/retrieval
    window.postMessage({ type: "SUPERSET_DATA_Request" }, "*");

    setTimeout(() => {
      if (!resolved) {
        window.removeEventListener("message", onMsg);
        resolve({ results: [], debug: { error: "注入脚本响应超时" } });
      }
    }, 5000);
  });
}

// Inject the script immediately to catch network requests
(function injectInterceptor() {
    const s = document.createElement("script");
    s.src = chrome.runtime.getURL("src/inject.js");
    s.onload = function() { this.remove(); };
    (document.head || document.documentElement).appendChild(s);
})();
