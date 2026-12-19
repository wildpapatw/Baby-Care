/* ============================================================
   BabyCare 育兒幫手 — 主程式
   ============================================================ */
'use strict';

const LS_CODE = 'babyca…code';
const LS_TAB = 'babyca…tab';
const LS_BABY = 'babyca…baby';

const FEED_KINDS = {
  breast_milk: { label: '母乳', emoji: '🤱', cls: 'feed' },
  formula: { label: '配方奶', emoji: '🍼', cls: 'feed' },
  probiotics: { label: '益生菌', emoji: '💧', cls: 'probiotics' },
  solids: { label: '副食品', emoji: '🥣', cls: 'feed' }
};
const DIAPER_KINDS = {
  wet: { label: '濕', emoji: '💧', cls: 'wet' },
  dirty: { label: '大便', emoji: '💩', cls: 'dirty' },
  dry: { label: '乾', emoji: '✨', cls: 'dry' }
};
const AMOUNT_PRESETS = [30, 60, 90, 120, 150, 180];

const state = {
  code: localStorage.getItem(LS_CODE) || '',
  data: null,          // { family, babies, feeds, diapers }
  activeBabyId: localStorage.getItem(LS_BABY) || '',
  tab: localStorage.getItem(LS_TAB) || 'today',
  syncing: false,
  lastSync: 0
};

/* ---------- Supabase ---------- */

function isConfigured() {
  const c = window.APP_CONFIG || {};
  return typeof c.SUPABASE_URL === 'string' &&
    c.SUPABASE_URL.startsWith('https://') && !c.SUPABASE_URL.includes('YOUR-') &&
    typeof c.SUPABASE_ANON_KEY === 'string' && c.SUPABASE_ANON_KEY &&
    !c.SUPABASE_ANON_KEY.includes('YOUR-');
}

let sb = null;
function client() {
  if (!sb) sb = supabase.createClient(APP_CONFIG.SUPABASE_URL, APP_CONFIG.SUPABASE_ANON_KEY);
  return sb;
}

async function rpc(name, args = {}) {
  const { data, error } = await client().rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

/* ---------- 工具 ---------- */

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function fmtTime(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function dayKey(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

function dayLabel(key) {
  const today = dayKey(new Date());
  const yest = dayKey(new Date(Date.now() - 86400000));
  if (key === today) return '今天';
  if (key === yest) return '昨天';
  const [, m, d] = key.split('-');
  return `${Number(m)}月${Number(d)}日`;
}

function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.hidden = true; }, ms);
}

function setSync(status) {
  const chip = $('#sync-status');
  chip.classList.toggle('syncing', status === 'syncing');
  chip.classList.toggle('error', status === 'error');
  $('#sync-text').textContent =
    status === 'syncing' ? '同步中' :
    status === 'error' ? '同步失敗' :
    status === 'offline' ? '離線' : '已同步';
}

/* ---------- 年齡計算 ---------- */

function calcAge(birthDate, birthTime) {
  const birth = new Date(`${birthDate}T${(birthTime || '08:00')}:00`);
  if (isNaN(birth)) return null;
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  let days = now.getDate() - birth.getDate();
  if (days < 0) {
    months -= 1;
    const prev = new Date(now.getFullYear(), now.getMonth(), 0);
    days += prev.getDate();
  }
  if (months < 0) { months += 12; years -= 1; }
  const totalDays = Math.floor((now - birth) / 86400000);
  return { years, months, days, totalDays };
}

function formatAge(age) {
  if (!age) return '—';
  if (age.years >= 1) return `${age.years} 歲 ${age.months} 個月`;
  if (age.months >= 1) return `${age.months} 個月 ${age.days} 天`;
  if (age.totalDays >= 7) {
    const w = Math.floor(age.totalDays / 7);
    return `${w} 週 ${age.totalDays - w * 7} 天`;
  }
  return `出生後第 ${age.totalDays + 1} 天`;
}

/* ---------- 資料載入 ---------- */

async function refresh() {
  if (!state.code) return;
  setSync('syncing');
  try {
    state.data = await rpc('tracker_connect', { p_code: state.code });
    // 確認有效的Active寶寶
    const babies = state.data.babies || [];
    if (babies.length) {
      if (!babies.some((b) => b.id === state.activeBabyId)) {
        state.activeBabyId = babies[0].id;
      }
      localStorage.setItem(LS_BABY, state.activeBabyId);
    }
    state.lastSync = Date.now();
    setSync('ok');
    render();
  } catch (e) {
    console.error(e);
    setSync('error');
    toast('同步失敗：' + e.message, 3000);
  }
}

async function callAndRefresh(fnName, args, okMsg) {
  setSync('syncing');
  try {
    state.data = await rpc(fnName, { p_code: state.code, ...args });
    state.lastSync = Date.now();
    setSync('ok');
    render();
    if (okMsg) toast(okMsg);
  } catch (e) {
    setSync('error');
    toast('操作失敗：' + e.message, 3000);
  }
}

function activeBaby() {
  const babies = (state.data && state.data.babies) || [];
  return babies.find((b) => b.id === state.activeBabyId) || babies[0] || null;
}

/* ---------- 渲染 ---------- */

function render() {
  const view = $('#view');
  view.scrollTop = 0;
  switch (state.tab) {
    case 'today': view.innerHTML = tplToday(); break;
    case 'stats': view.innerHTML = tplStats(); break;
    case 'baby': view.innerHTML = tplBaby(); break;
    case 'settings': view.innerHTML = tplSettings(); break;
  }
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === state.tab));
}

function tplToday() {
  const { feeds, diapers } = state.data;
  const today = dayKey(new Date());
  const todayFeeds = feeds.filter((f) => dayKey(f.created_at) === today);
  const todayDiapers = diapers.filter((d) => dayKey(d.created_at) === today);
  const totalMl = todayFeeds.reduce((s, f) => s + (f.amount_ml || 0), 0);
  const mlLabel = totalMl > 0 ? `${totalMl} mL` : '—';
  const wet = todayDiapers.filter((d) => d.kind === 'wet').length;
  const dirty = todayDiapers.filter((d) => d.kind === 'dirty').length;

  const babies = state.data.babies || [];
  let html = '';

  if (babies.length > 1) {
    html += `<div class="baby-switcher">` + babies.map((b) =>
      `<button class="baby-chip${b.id === state.activeBabyId ? ' active' : ''}" data-baby="${b.id}">
        👶 ${esc(b.name)}
      </button>`).join('') + `</div>`;
  }

  html += `
  <div class="card">
    <div class="card-title">今日總覽 ${babies[0] ? '· ' + esc((activeBaby() || {}).name || '') : ''}</div>
    <div class="summary-grid">
      <div class="summary-item feed">
        <div class="num">${todayFeeds.length}</div>
        <div class="label">餵奶</div>
      </div>
      <div class="summary-item feed">
        <div class="num">${mlLabel}</div>
        <div class="label">總奶量</div>
      </div>
      <div class="summary-item ${todayDiapers.length ? 'wet' : ''}">
        <div class="num">${todayDiapers.length}</div>
        <div class="label">次尿布</div>
      </div>
    </div>
  </div>

  <div class="card">
    <div class="card-title">快速記錄</div>
    <div class="quick-grid">
      <button class="quick-btn feed-btn" data-feed="breast_milk"><span class="emoji">🤱</span>母乳</button>
      <button class="quick-btn feed-btn" data-feed="formula"><span class="emoji">🍼</span>配方奶</button>
      <button class="quick-btn pro-btn" data-feed="probiotics"><span class="emoji">💧</span>益生菌</button>
      <button class="quick-btn wet-btn" data-diaper="wet"><span class="emoji">💧</span>濕</button>
      <button class="quick-btn dirty-btn" data-diaper="dirty"><span class="emoji">💩</span>大便</button>
      <button class="quick-btn dry-btn" data-diaper="dry"><span class="emoji">✨</span>乾</button>
    </div>
  </div>`;

  const all = [
    ...feeds.map((f) => ({ ...f, _t: 'feed' })),
    ...diapers.map((d) => ({ ...d, _t: 'diaper' }))
  ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

  if (!all.length) {
    html += `<div class="empty-state"><div class="big">👶</div>還沒有紀錄<br>按上面的按鈕開始記錄吧！</div>`;
  } else {
    let lastDay = '';
    for (const log of all.slice(0, 60)) {
      const dk = dayKey(log.created_at);
      if (dk !== lastDay) {
        html += `<div class="timeline-day">${dayLabel(dk)}</div>`;
        lastDay = dk;
      }
      html += logRowHtml(log);
    }
  }
  return html;
}

function logRowHtml(log) {
  let icon, title, sub, cls;
  if (log._t === 'feed') {
    const meta = FEED_KINDS[log.kind] || { label: '餵奶', emoji: '🍼' };
    cls = log.kind === 'probiotics' ? 'probiotics' : 'feed';
    icon = meta.emoji;
    title = meta.label;
    sub = log.amount_ml ? `${log.amount_ml} mL${log.note ? ' · ' + esc(log.note) : ''}` : (log.note ? esc(log.note) : '未記劑量');
  } else {
    const meta = DIAPER_KINDS[log.kind] || { label: '', emoji: '📝', cls: '' };
    cls = meta.cls;
    icon = meta.emoji;
    title = meta.label ? `尿布（${meta.label}）` : '尿布';
    sub = log.note ? esc(log.note) : '';
  }
  return `
  <div class="log-row ${cls}">
    <div class="icon">${icon}</div>
    <div class="info">
      <div class="title">${title}</div>
      ${sub ? `<div class="sub">${sub}</div>` : ''}
    </div>
    <span class="time">${fmtTime(log.created_at)}</span>
    <button class="del" data-del="${log._t || ''}|${log.id}" title="刪除">✕</button>
  </div>`;
}

function tplStats() {
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000);
    days.push(dayKey(d));
  }
  const { feeds, diapers } = state.data;
  const stats = days.map((dk) => {
    const f = feeds.filter((x) => dayKey(x.created_at) === dk);
    const d = diapers.filter((x) => dayKey(x.created_at) === dk);
    return {
      dk,
      feeds: f.length,
      ml: f.reduce((s, x) => s + (x.amount_ml || 0), 0),
      diapers: d.length
    };
  });
  const maxV = Math.max(1, ...stats.map((s) => Math.max(s.feeds, s.diapers)));

  const today = stats[stats.length - 1];
  const weekFeeds = stats.reduce((s, x) => s + x.feeds, 0);
  const weekDiapers = stats.reduce((s, x) => s + x.diapers, 0);
  const weekMl = stats.reduce((s, x) => s + x.ml, 0);

  let html = `
  <div class="card stat-card">
    <div class="card-title">近 7 天總計</div>
    <div class="summary-grid">
      <div class="summary-item feed"><div class="num">${weekFeeds}</div><div class="label">餵奶</div></div>
      <div class="summary-item feed"><div class="num">${weekMl > 0 ? weekMl : '—'}</div><div class="label">總奶量 mL</div></div>
      <div class="summary-item wet"><div class="num">${weekDiapers}</div><div class="label">次尿布</div></div>
    </div>
  </div>

  <div class="card stat-card">
    <div class="card-title">每日趨勢</div>
    <div class="chart">
      ${stats.map((s, i) => {
        const isToday = i === stats.length - 1;
        const fh = Math.round((s.feeds / maxV) * 90);
        const dh = Math.round((s.diapers / maxV) * 90);
        return `<div class="bar-col" title="${s.dk}">
          <div style="display:flex;gap:3px;align-items:flex-end;height:90px;width:100%;justify-content:center">
            <div class="bar" style="height:${fh || 3}px;width:12px"></div>
            <div class="bar diaper" style="height:${dh || 3}px;width:12px"></div>
          </div>
          <div class="bar-label">${isToday ? '今天' : s.dk.slice(8)}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="stat-legend">
      <span><span class="swatch" style="background:var(--blue)"></span>餵奶</span>
      <span><span class="swatch" style="background:var(--green)"></span>尿布</span>
    </div>
  </div>`;

  const baby = activeBaby();
  if (baby && baby.birth_date) {
    const age = calcAge(baby.birth_date, baby.birth_time);
    html += `
    <div class="card">
      <div class="card-title">${esc(baby.name)} 的生長追蹤</div>
      <div class="summary-grid" style="grid-template-columns:repeat(2,1fr)">
        <div class="summary-item"><div class="num" style="font-size:18px">${age ? age.totalDays : '—'}</div><div class="label">出生天數</div></div>
        <div class="summary-item"><div class="num" style="font-size:18px">${age ? (age.totalDays < 0 ? '—' : Math.floor(age.totalDays / 30.44) + ' 個月') : '—'}</div><div class="label">出生月數</div></div>
      </div>
    </div>`;
  }
  return html;
}

function tplBaby() {
  const babies = state.data.babies || [];
  let html = '';

  if (!babies.length) {
    html += `<div class="empty-state"><div class="big">👶</div>還沒有建立寶寶資料</div>`;
  }

  for (const b of babies) {
    const age = b.birth_date ? calcAge(b.birth_date, b.birth_time) : null;
    let corrected = '';
    if (b.due_date && b.birth_date && b.birth_date < b.due_date) {
      const cAge = calcAge(b.due_date, null);
      corrected = `校正年齡：${formatAge(cAge)}（以預產期 ${b.due_date} 計算）`;
    }
    html += `
    <div class="age-hero" style="${b.id === state.activeBabyId ? '' : 'background:linear-gradient(150deg,#8b5cf6,#b794f6)'}">
      <div class="baby-name">${esc(b.name)}${b.birth_date ? '' : '（未設出生日期）'}</div>
      <div class="age-main">${age ? formatAge(age) : ''}</div>
      ${age ? `<div class="age-sub">出生 ${age.totalDays} 天 · ${b.birth_date}${b.birth_time ? ' ' + b.birth_time : ''}</div>` : ''}
      ${corrected ? `<div class="corrected">${corrected}</div>` : ''}
    </div>`;
  }

  html += `
  <div class="card">
    <div class="card-title">${babies.length ? '編輯／新增寶寶' : '建立寶寶資料'}</div>
    <form id="baby-form">
      <input type="hidden" name="id" value="">
      <div class="field">
        <label>名字</label>
        <input type="text" name="name" placeholder="寶寶的名字" required maxlength="30">
      </div>
      <div class="field-row">
        <div class="field">
          <label>出生日期</label>
          <input type="date" name="birth_date">
        </div>
        <div class="field">
          <label>出生時間</label>
          <input type="time" name="birth_time">
        </div>
      </div>
      <div class="field-row">
        <div class="field">
          <label>預產期（選填，用於校正年齡）</label>
          <input type="date" name="due_date">
        </div>
        <div class="field">
          <label>出生妊娠週數（選填）</label>
          <input type="number" name="premature_weeks" min="20" max="45" placeholder="如 36">
        </div>
      </div>
      <button type="submit" class="btn btn-primary btn-block">儲存</button>
    </form>
  </div>`;

  if (babies.length > 1) {
    html += `<p class="setup-hint" style="text-align:center">提示：點「今天」頁的頭像可切換寶寶</p>`;
  }
  return html;
}

function tplSettings() {
  return `
  <div class="card">
    <div class="card-title">家庭代碼（家人輸入同一組代碼即可同步）</div>
    <div class="code-display">
      <div class="code">${esc(state.code)}</div>
      <div class="hint">長按或點下方按鈕複製</div>
      <button class="btn btn-ghost" id="copy-code" style="margin-top:10px">📋 複製代碼</button>
    </div>
  </div>

  <div class="card">
    <div class="card-title">換家庭／離開</div>
    <p style="font-size:14px;color:var(--text-2);margin-bottom:12px">
      清除這台裝置儲存的代碼。之後可以輸入別的家庭代碼，加入別人的家庭。
    </p>
    <button class="btn btn-danger btn-block" id="leave-family">登出（清除代碼）</button>
  </div>

  <div class="card">
    <div class="card-title">關於</div>
    <p style="font-size:13px;color:var(--text-2);line-height:1.8">
      BabyCare 育兒幫手 v1.0<br>
      資料存於你自己的 Supabase 資料庫，只有知道家庭代碼的人看得到。<br>
      建議將此頁加入主畫面：Safari → 分享 → 「加到主畫面」。
    </p>
  </div>`;
}

/* ---------- 彈窗 ---------- */

function openModal(html) {
  const root = $('#modal-root');
  root.innerHTML = `
    <div class="modal-overlay">
      <div class="modal-sheet">
        <div class="modal-handle"></div>
        ${html}
      </div>
    </div>`;
  root.querySelector('.modal-overlay').addEventListener('click', (e) => {
    if (e.target.classList.contains('modal-overlay')) closeModal();
  });
  return root;
}

function closeModal() {
  $('#modal-root').innerHTML = '';
}

function openFeedModal(kind) {
  const meta = FEED_KINDS[kind];
  let amount = kind === 'probiotics' ? 0 : 90;
  const root = openModal(`
    <div class="modal-title">${meta.emoji} ${meta.label}</div>
    <div class="amount-stepper">
      <button type="button" id="amt-minus">−</button>
      <div class="amount-value"><span id="amt-num">${amount}</span> <span class="unit">mL</span></div>
      <button type="button" id="amt-plus">＋</button>
    </div>
    <div class="amount-presets">
      ${AMOUNT_PRESETS.map((v) => `<button class="preset-chip" data-amt="${v}">${v}</button>`).join('')}
    </div>
    <div class="field">
      <label>備註（選填）</label>
      <input type="text" id="feed-note" placeholder="例如：親餵 15 分鐘" maxlength="50">
    </div>
    <div class="modal-actions">
      <button class="btn btn-ghost" id="feed-cancel">取消</button>
      <button class="btn btn-primary" id="feed-save">記錄</button>
    </div>
  `);

  const numEl = root.querySelector('#amt-num');
  const setAmt = (v) => {
    amount = Math.max(0, Math.min(999, v));
    numEl.textContent = amount;
  };
  root.querySelector('#amt-minus').onclick = () => setAmt(amount - 10);
  root.querySelector('#amt-plus').onclick = () => setAmt(amount + 10);
  root.querySelectorAll('.preset-chip').forEach((b) => {
    b.onclick = () => setAmt(Number(b.dataset.amt));
  });
  root.querySelector('#feed-cancel').onclick = closeModal;
  root.querySelector('#feed-save').onclick = async () => {
    const baby = activeBaby();
    if (!baby) { toast('請先建立寶寶資料'); closeModal(); return; }
    const note = root.querySelector('#feed-note').value.trim();
    closeModal();
    await callAndRefresh('tracker_add_feed', {
      p_baby_id: baby.id,
      p_kind: kind,
      p_amount_ml: amount > 0 ? amount : null,
      p_note: note || null
    }, `已記錄${meta.label}${amount > 0 ? ' ' + amount + ' mL' : ''}`);
  };
}

/* ---------- 事件 ---------- */

function bindEvents() {
  // 頁簽
  $$('.tab').forEach((t) => {
    t.addEventListener('click', () => {
      state.tab = t.dataset.tab;
      localStorage.setItem(LS_TAB, state.tab);
      render();
    });
  });

  // 同步按鈕
  $('#sync-status').addEventListener('click', refresh);

  // 內容區事件代理
  $('#view').addEventListener('click', async (e) => {
    const feedBtn = e.target.closest('[data-feed]');
    if (feedBtn) { openFeedModal(feedBtn.dataset.feed); return; }

    const diaperBtn = e.target.closest('[data-diaper]');
    if (diaperBtn) {
      const baby = activeBaby();
      if (!baby) { toast('請先到「寶寶」頁建立資料'); return; }
      const kind = diaperBtn.dataset.diaper;
      const meta = DIAPER_KINDS[kind];
      setSync('syncing');
      try {
        state.data = await rpc('tracker_add_diaper', {
          p_code: state.code, p_baby_id: baby.id, p_kind: kind, p_note: null
        });
        setSync('ok');
        render();
        toast(`已記錄${meta.label}尿布`);
      } catch (err) {
        setSync('error');
        toast('失敗：' + err.message, 3000);
      }
      return;
    }

    const babyChip = e.target.closest('[data-baby]');
    if (babyChip) {
      state.activeBabyId = babyChip.dataset.baby;
      localStorage.setItem(LS_BABY, state.activeBabyId);
      render();
      return;
    }

    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const [kind, id] = delBtn.dataset.del.split('|');
      if (!kind || !id) { render(); return; }
      if (!confirm('確定要刪除這筆紀錄？')) return;
      await callAndRefresh('tracker_delete_log', { p_kind: kind, p_id: id }, '已刪除');
      return;
    }

    const copyBtn = e.target.closest('#copy-code');
    if (copyBtn) {
      try {
        await navigator.clipboard.writeText(state.code);
        toast('已複製家庭代碼');
      } catch {
        prompt('家庭代碼：', state.code);
      }
      return;
    }

    const leaveBtn = e.target.closest('#leave-family');
    if (leaveBtn) {
      if (confirm('確定登出？這會清除這台裝置上的家庭代碼。')) {
        localStorage.removeItem(LS_CODE);
        location.reload();
      }
      return;
    }
  });

  // 寶寶表單
  $('#view').addEventListener('submit', async (e) => {
    if (e.target.id !== 'baby-form') return;
    e.preventDefault();
    const fd = new FormData(e.target);
    const id = fd.get('id') || null;
    await callAndRefresh('tracker_save_baby', {
      p_id: id,
      p_name: (fd.get('name') || '').trim(),
      p_birth_date: fd.get('birth_date') || null,
      p_birth_time: fd.get('birth_time') || null,
      p_due_date: fd.get('due_date') || null,
      p_premature_weeks: fd.get('premature_weeks') ? Number(fd.get('premature_weeks')) : null
    }, '已儲存');
  });

  // 自動同步
  window.addEventListener('focus', () => {
    if (Date.now() - state.lastSync > 30000) refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - state.lastSync > 30000) refresh();
  });
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 60000);
}

/* ---------- 啟動 ---------- */

function showSetup() {
  $('#setup-screen').hidden = false;
}

async function boot() {
  if (!isConfigured()) {
    showSetup();
    return;
  }
  $('#app').hidden = false;
  bindEvents();

  if (!state.code) {
    showJoinScreen();
    return;
  }
  await refresh();
}

function showJoinScreen() {
  const view = $('#view');
  view.innerHTML = `
    <div class="card" style="margin-top:40px;text-align:center">
      <div style="font-size:44px;margin-bottom:8px">👨‍👩‍👧</div>
      <div class="card-title" style="font-size:16px;color:var(--text)">歡迎使用 BabyCare</div>
      <p style="font-size:14px;color:var(--text-2);margin-bottom:16px">
        輸入家庭代碼加入（或建立新家庭）。<br>家人之間共享同一組代碼，紀錄即時同步。
      </p>
      <div class="field">
        <input type="text" id="join-code" placeholder="例：BB-2024" maxlength="12"
          style="text-align:center;font-size:20px;font-weight:700;letter-spacing:2px;text-transform:uppercase">
      </div>
      <button class="btn btn-primary btn-block" id="join-btn">開始使用</button>
      <p class="setup-hint" style="margin-top:12px">沒有代碼？隨便取一個，它就是你們家的專屬代碼</p>
    </div>`;
  const input = view.querySelector('#join-code');
  input.focus();
  const join = async () => {
    const code = input.value.trim().toUpperCase();
    if (code.length < 4) { toast('代碼至少 4 個字元'); return; }
    state.code = code;
    localStorage.setItem(LS_CODE, code);
    await refresh();
  };
  view.querySelector('#join-btn').addEventListener('click', join);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
