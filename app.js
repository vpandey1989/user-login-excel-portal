(() => {
  'use strict';

  const STORAGE_KEYS = {
    users: 'accessledger_users_v1',
    activity: 'accessledger_activity_v1',
    session: 'accessledger_session_v1',
    meta: 'accessledger_meta_v1',
    nseCustom: 'accessledger_nse_custom_v1',
  };

  const PAGE_SIZE = 25;
  const SEED_DATA = window.ACCESS_LEDGER_DATA || {
    snapshotDate: '31 Dec 2026',
    index: { name: 'NIFTY 50', level: 25290.0, changePts: 40.4, changePct: 0.16 },
    stocks: [],
    mutualFunds: [],
  };

  // ================= APP STATE =================
  const state = {
    activeTab: 'overview',
    stocks: SEED_DATA.stocks.slice(),
    stocksMeta: {
      isCustom: false,
      label: `Snapshot: ${SEED_DATA.snapshotDate}`,
      indexLevel: SEED_DATA.index.level,
      indexChangePts: SEED_DATA.index.changePts,
      indexChangePct: SEED_DATA.index.changePct,
      hasWeight: true,
    },
    stockSort: { field: 'weight', dir: 'desc' },
    stockPage: 1,
    moverMode: 'pct',
    mfRiskFilter: 'all',
    mfList: SEED_DATA.mutualFunds.map((f) => ({ ...f })),
    mfSourceLabel: `AMFI Snapshot: ${SEED_DATA.mfSnapshotDate || '24 Dec 2026'}`,
    calcMode: 'sip',
  };

  // ================= STORAGE HELPERS =================
  function readJson(storage, key, fallback) {
    try {
      const raw = storage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function writeJson(storage, key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  }

  function getUsers() {
    const data = readJson(localStorage, STORAGE_KEYS.users, []);
    return Array.isArray(data) ? data : [];
  }

  function saveUsers(users) {
    writeJson(localStorage, STORAGE_KEYS.users, users);
  }

  function getActivity() {
    const data = readJson(localStorage, STORAGE_KEYS.activity, []);
    return Array.isArray(data) ? data : [];
  }

  function saveActivity(entries) {
    writeJson(localStorage, STORAGE_KEYS.activity, entries.slice(0, 250));
  }

  function recordActivity(eventType, user) {
    const entries = getActivity();
    entries.unshift({
      timestamp: new Date().toISOString(),
      event: eventType,
      name: user.name || '',
      email: user.email || '',
    });
    saveActivity(entries);
  }

  function getMeta() {
    return readJson(localStorage, STORAGE_KEYS.meta, {
      lastExportAt: null,
      autoDownload: false,
    });
  }

  function saveMeta(patch) {
    const next = { ...getMeta(), ...patch };
    writeJson(localStorage, STORAGE_KEYS.meta, next);
    return next;
  }

  function getSession() {
    return (
      readJson(sessionStorage, STORAGE_KEYS.session, null) ||
      readJson(localStorage, STORAGE_KEYS.session, null)
    );
  }

  function setSession(session, remember) {
    sessionStorage.removeItem(STORAGE_KEYS.session);
    localStorage.removeItem(STORAGE_KEYS.session);
    writeJson(remember ? localStorage : sessionStorage, STORAGE_KEYS.session, session);
  }

  function clearSession() {
    sessionStorage.removeItem(STORAGE_KEYS.session);
    localStorage.removeItem(STORAGE_KEYS.session);
  }

  // ================= CRYPTO HELPERS =================
  function bytesToHex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  function generateSalt() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return bytesToHex(bytes);
  }

  async function hashPassword(password, salt) {
    if (!window.crypto || !crypto.subtle) {
      throw new Error('Secure browser hashing (Web Crypto) requires HTTPS or localhost.');
    }
    const payload = new TextEncoder().encode(`${salt}:${password}`);
    const digest = await crypto.subtle.digest('SHA-256', payload);
    return bytesToHex(new Uint8Array(digest));
  }

  // ================= FORMATTING HELPERS =================
  const el = (id) => document.getElementById(id);

  function showBanner(id, message, type = 'error') {
    const banner = el(id);
    if (!banner) return;
    banner.textContent = message;
    banner.className = `feedback-banner is-${type}`;
  }

  function hideBanner(id) {
    const banner = el(id);
    if (!banner) return;
    banner.textContent = '';
    banner.className = 'feedback-banner is-hidden';
  }

  function formatDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatNumber(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    return n.toLocaleString('en-IN', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  function formatPct(val) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return `${sign}${n.toFixed(2)}%`;
  }

  function formatSigned(val, decimals = 2) {
    const n = Number(val);
    if (!Number.isFinite(n)) return '—';
    const sign = n > 0 ? '+' : '';
    return `${sign}${formatNumber(n, decimals)}`;
  }

  function formatInrCompact(amount) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return '₹0';
    if (Math.abs(n) >= 1e7) {
      return `₹${(n / 1e7).toFixed(2)} Cr`;
    }
    if (Math.abs(n) >= 1e5) {
      return `₹${(n / 1e5).toFixed(2)} Lakh`;
    }
    return `₹${Math.round(n).toLocaleString('en-IN')}`;
  }

  function changeClass(val) {
    const n = Number(val);
    if (n > 0) return 'text-gain';
    if (n < 0) return 'text-loss';
    return 'text-flat';
  }

  function getInitials(name, email) {
    const source = (name || email || 'U').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return source.slice(0, 2).toUpperCase();
  }

  function createCell(text, className) {
    const td = document.createElement('td');
    td.textContent = text;
    if (className) td.className = className;
    return td;
  }

  function createStockCell(stock) {
    const td = document.createElement('td');
    const sym = document.createElement('span');
    sym.className = 'cell-symbol';
    sym.textContent = stock.symbol;
    const nm = document.createElement('span');
    nm.className = 'cell-company';
    nm.textContent = stock.name || stock.symbol;
    td.appendChild(sym);
    td.appendChild(nm);
    return td;
  }

  function getTier(stock) {
    if (stock.tier) return stock.tier;
    if (stock.weight >= 3.0) return 'Mega';
    if (stock.weight >= 1.0) return 'Large';
    return 'Other';
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function escapeCsvCell(value) {
    const str = String(value ?? '');
    if (/[",\n\r]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  }

  function exportRowsAsCsv(headers, rows, filename) {
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, filename);
  }

  // ================= VIEW & TAB SWITCHING =================
  function switchAuthTab(tab) {
    const isRegister = tab === 'register';
    el('tabSignIn').classList.toggle('is-active', !isRegister);
    el('tabSignIn').setAttribute('aria-selected', String(!isRegister));
    el('tabRegister').classList.toggle('is-active', isRegister);
    el('tabRegister').setAttribute('aria-selected', String(isRegister));

    el('signInForm').classList.toggle('is-hidden', isRegister);
    el('registerForm').classList.toggle('is-hidden', !isRegister);
    hideBanner('authFeedback');
  }

  const VALID_TABS = new Set(['overview', 'stocks', 'movers', 'mutualfunds', 'users']);

  function getTabFromHash() {
    const hash = String(window.location.hash || '').replace(/^#/, '').trim();
    return VALID_TABS.has(hash) ? hash : 'overview';
  }

  function switchPortalTab(tabId, updateHash = true) {
    if (!getSession()) {
      showAuthView();
      return;
    }
    const targetTab = VALID_TABS.has(tabId) ? tabId : 'overview';
    state.activeTab = targetTab;
    document.querySelectorAll('.portal-tab').forEach((btn) => {
      const active = btn.dataset.tab === targetTab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('is-hidden', panel.id !== `tab-${targetTab}`);
    });
    if (updateHash && window.location.hash !== `#${targetTab}`) {
      try {
        history.replaceState(null, '', `#${targetTab}`);
      } catch {
        // Ignore history restrictions in sandboxed iframes
      }
    }
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      window.scrollTo(0, 0);
    }
  }

  function showAuthView() {
    el('portalView').classList.add('is-hidden');
    el('authView').classList.remove('is-hidden');
    el('signInForm').reset();
    el('registerForm').reset();
    switchAuthTab('signin');
  }

  function showPortalView(session) {
    el('authView').classList.add('is-hidden');
    el('portalView').classList.remove('is-hidden');
    el('userDisplayName').textContent = session.name || session.email;
    el('userAvatar').textContent = getInitials(session.name, session.email);
    el('autoDownloadToggle').checked = Boolean(getMeta().autoDownload);
    hideBanner('portalFeedback');
    renderAll();
    switchPortalTab(state.activeTab || 'overview');
  }

  // ================= NSE DATA & IMPORT =================
  function loadSavedCustomNse() {
    const saved = readJson(localStorage, STORAGE_KEYS.nseCustom, null);
    if (saved && Array.isArray(saved.stocks) && saved.stocks.length > 0) {
      state.stocks = saved.stocks;
      state.stocksMeta = {
        ...state.stocksMeta,
        ...saved.meta,
        isCustom: true,
      };
    }
  }

  function parseCleanNumber(val) {
    if (typeof val === 'number') return Number.isFinite(val) ? val : NaN;
    const cleaned = String(val ?? '')
      .replace(/[₹,\s%]/g, '')
      .replace(/−/g, '-');
    const n = parseFloat(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }

  function pickField(rowMap, candidates) {
    for (const key of candidates) {
      if (Object.prototype.hasOwnProperty.call(rowMap, key) && rowMap[key] !== '') {
        return rowMap[key];
      }
    }
    return '';
  }

  async function importNseFile(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      showBanner('portalFeedback', 'Spreadsheet parser library is unavailable offline. Please reload and try again.', 'error');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const wb = window.XLSX.read(buffer, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        showBanner('portalFeedback', 'The uploaded file has no readable sheet.', 'error');
        return;
      }

      const rawRows = window.XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
      if (!rawRows.length) {
        showBanner('portalFeedback', 'No stock rows were found in the uploaded file.', 'error');
        return;
      }

      const parsed = [];
      let detectedWeight = false;

      for (const raw of rawRows) {
        const norm = {};
        for (const [k, v] of Object.entries(raw)) {
          norm[String(k).replace(/^\uFEFF/, '').trim().toUpperCase().replace(/\s+/g, ' ')] = v;
        }

        // Skip non-equity series if Bhavcopy SERIES column exists
        const series = String(pickField(norm, ['SERIES'])).trim().toUpperCase();
        if (series && series !== 'EQ' && series !== 'BE') continue;

        const symbol = String(
          pickField(norm, ['SYMBOL', 'TICKER', 'STOCK', 'NAME OF COMPANY'])
        ).trim().toUpperCase();
        if (!symbol || symbol.includes('NIFTY') || symbol === 'SYMBOL') continue;

        const name = String(
          pickField(norm, ['COMPANY NAME', 'COMPANY', 'NAME', 'NAME OF COMPANY', 'SECURITY']) || symbol
        ).trim();
        const sector = String(
          pickField(norm, ['SECTOR', 'INDUSTRY', 'INDEX']) || 'General / Equity'
        ).trim();

        const price = parseCleanNumber(
          pickField(norm, ['LTP', 'CLOSE_PRICE', 'CLOSE', 'LAST_PRICE', 'LAST', 'PRICE'])
        );
        const prevClose = parseCleanNumber(
          pickField(norm, ['PREV_CLOSE', 'PREV. CLOSE', 'PREVCLOSE', 'PREVIOUS CLOSE', 'OPEN_PRICE', 'OPEN'])
        );
        let changePct = parseCleanNumber(
          pickField(norm, ['%CHNG', 'PCT CHANGE', 'CHANGE %', 'CHANGE_PCT', 'PCHANGE', 'CHNG%', '% CHANGE'])
        );

        if (!Number.isFinite(changePct) && Number.isFinite(price) && Number.isFinite(prevClose) && prevClose > 0) {
          changePct = ((price - prevClose) / prevClose) * 100;
        }
        if (!Number.isFinite(price) && !Number.isFinite(changePct)) continue;

        const weightRaw = parseCleanNumber(
          pickField(norm, ['WEIGHT', 'WEIGHT %', 'WEIGHTAGE', 'INDEX WEIGHT'])
        );
        const valueRaw = parseCleanNumber(
          pickField(norm, ['MARKET CAP', 'MARKETCAP', 'VALUE (₹ CRORES)', 'VALUE', 'TURNOVER_LACS', 'TOTTRDVAL'])
        );
        const indexPtsRaw = parseCleanNumber(pickField(norm, ['INDEX PTS', 'CONTRIBUTION', 'CHNG']));

        const weight = Number.isFinite(weightRaw)
          ? weightRaw
          : Number.isFinite(valueRaw)
            ? valueRaw
            : 0;
        if (weight > 0) detectedWeight = true;

        parsed.push({
          symbol,
          name,
          sector,
          price: Number.isFinite(price) ? Number(price.toFixed(2)) : 0,
          changePct: Number.isFinite(changePct) ? Number(changePct.toFixed(2)) : 0,
          weight: Number(weight.toFixed(2)),
          indexPts: Number.isFinite(indexPtsRaw) ? Number(indexPtsRaw.toFixed(2)) : 0,
          valueMetric: Number.isFinite(valueRaw) ? valueRaw : null,
          tier: '',
        });
      }

      if (!parsed.length) {
        showBanner(
          'portalFeedback',
          'Could not detect stock columns. Ensure the file has SYMBOL and LTP/CLOSE (or %CHNG) columns.',
          'error'
        );
        return;
      }

      // Compute relative valuation tiers when weight/turnover is present
      const sortedVals = parsed.map((s) => s.weight).sort((a, b) => b - a);
      const megaCut = sortedVals[Math.min(14, sortedVals.length - 1)] || 0;
      const largeCut = sortedVals[Math.min(99, sortedVals.length - 1)] || 0;
      parsed.forEach((s) => {
        if (!detectedWeight) s.tier = 'Other';
        else if (s.weight >= megaCut && megaCut > 0) s.tier = 'Mega';
        else if (s.weight >= largeCut && largeCut > 0) s.tier = 'Large';
        else s.tier = 'Other';
      });

      state.stocks = parsed;
      state.stocksMeta = {
        isCustom: true,
        label: `Uploaded: ${file.name} (${parsed.length} stocks)`,
        indexLevel: null,
        indexChangePts: null,
        indexChangePct: null,
        hasWeight: detectedWeight,
      };
      state.stockPage = 1;
      state.stockSort = { field: detectedWeight ? 'weight' : 'change', dir: 'desc' };

      const savedOk = writeJson(localStorage, STORAGE_KEYS.nseCustom, {
        stocks: parsed.length <= 1500 ? parsed : [],
        meta: state.stocksMeta,
      });

      renderAll();
      const note = savedOk || parsed.length <= 1500
        ? ''
        : ' (Large dataset kept in memory for this session.)';
      showBanner('portalFeedback', `Loaded ${parsed.length} NSE companies from "${file.name}".${note}`, 'success');
    } catch (err) {
      showBanner('portalFeedback', `Failed to read NSE file: ${err.message || 'Invalid file.'}`, 'error');
    }
  }

  function resetNseSnapshot() {
    localStorage.removeItem(STORAGE_KEYS.nseCustom);
    state.stocks = SEED_DATA.stocks.slice();
    state.stocksMeta = {
      isCustom: false,
      label: `Snapshot: ${SEED_DATA.snapshotDate}`,
      indexLevel: SEED_DATA.index.level,
      indexChangePts: SEED_DATA.index.changePts,
      indexChangePct: SEED_DATA.index.changePct,
      hasWeight: true,
    };
    state.stockPage = 1;
    state.stockSort = { field: 'weight', dir: 'desc' };
    renderAll();
    showBanner('portalFeedback', `Reset back to the Nifty 50 snapshot (${SEED_DATA.snapshotDate}).`, 'info');
  }

  function exportStocksExcel() {
    const rows = state.stocks.map((s, idx) => ({
      Rank: idx + 1,
      Symbol: s.symbol,
      'Company Name': s.name,
      Sector: s.sector,
      Tier: getTier(s),
      'Weight / Valuation': s.weight,
      'Price (INR)': s.price,
      'Daily Change (%)': s.changePct,
      'Index Pts / Note': s.indexPts,
    }));

    if (typeof window.XLSX === 'undefined') {
      exportRowsAsCsv(Object.keys(rows[0] || {}), rows, 'nse_stocks.csv');
      showBanner('portalFeedback', 'Downloaded nse_stocks.csv (Excel library unavailable offline).', 'success');
      return;
    }

    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 6 }, { wch: 15 }, { wch: 30 }, { wch: 20 }, { wch: 10 },
      { wch: 18 }, { wch: 13 }, { wch: 16 }, { wch: 15 },
    ];
    window.XLSX.utils.book_append_sheet(wb, ws, 'NSE_Stocks');
    window.XLSX.writeFile(wb, 'nse_stocks.xlsx');
    showBanner('portalFeedback', `Exported ${rows.length} NSE companies to nse_stocks.xlsx.`, 'success');
  }

  // ================= RENDER: OVERVIEW =================
  function renderOverview() {
    const stocks = state.stocks;
    const gainers = stocks.filter((s) => s.changePct > 0);
    const losers = stocks.filter((s) => s.changePct < 0);
    const byGain = stocks.slice().sort((a, b) => b.changePct - a.changePct);
    const byLoss = stocks.slice().sort((a, b) => a.changePct - b.changePct);

    el('dataSourceBadge').textContent = state.stocksMeta.label;
    el('resetNseDataBtn').classList.toggle('is-hidden', !state.stocksMeta.isCustom);

    if (state.stocksMeta.indexLevel != null) {
      el('ovIndexLevel').textContent = formatNumber(state.stocksMeta.indexLevel, 2);
      el('ovIndexChange').textContent = `${formatSigned(state.stocksMeta.indexChangePts)} (${formatPct(state.stocksMeta.indexChangePct)})`;
      el('ovIndexChange').className = `metric-sub ${changeClass(state.stocksMeta.indexChangePct)}`;
    } else {
      const avg = stocks.length
        ? stocks.reduce((sum, s) => sum + Number(s.changePct || 0), 0) / stocks.length
        : 0;
      el('ovIndexLevel').textContent = 'Custom File';
      el('ovIndexChange').textContent = `Avg move: ${formatPct(avg)}`;
      el('ovIndexChange').className = `metric-sub ${changeClass(avg)}`;
    }

    el('ovTotalStocks').textContent = String(stocks.length);
    el('ovBreadth').textContent = `${gainers.length} Gainers · ${losers.length} Losers`;

    if (byGain[0]) {
      el('ovTopGainerSymbol').textContent = byGain[0].symbol;
      el('ovTopGainerMeta').textContent = `${formatPct(byGain[0].changePct)} · ₹${formatNumber(byGain[0].price)}`;
    }
    if (byLoss[0]) {
      el('ovTopLoserSymbol').textContent = byLoss[0].symbol;
      el('ovTopLoserMeta').textContent = `${formatPct(byLoss[0].changePct)} · ₹${formatNumber(byLoss[0].price)}`;
    }

    const fillCompact = (bodyId, list) => {
      const body = el(bodyId);
      body.textContent = '';
      list.slice(0, 5).forEach((s) => {
        const tr = document.createElement('tr');
        tr.appendChild(createStockCell(s));
        tr.appendChild(createCell(s.sector));
        tr.appendChild(createCell(formatNumber(s.price), 'num'));
        tr.appendChild(createCell(formatPct(s.changePct), `num ${changeClass(s.changePct)}`));
        body.appendChild(tr);
      });
    };
    fillCompact('ovTopGainersBody', byGain.filter((s) => s.changePct > 0));
    fillCompact('ovTopLosersBody', byLoss.filter((s) => s.changePct < 0));

    // Sector bars
    const sectorMap = new Map();
    stocks.forEach((s) => {
      const sec = s.sector || 'General';
      if (!sectorMap.has(sec)) sectorMap.set(sec, { sector: sec, sumW: 0, sumWC: 0, count: 0 });
      const entry = sectorMap.get(sec);
      const w = s.weight > 0 ? s.weight : 1;
      entry.sumW += w;
      entry.sumWC += w * Number(s.changePct || 0);
      entry.count += 1;
    });

    const sectors = Array.from(sectorMap.values())
      .map((e) => ({ sector: e.sector, avg: e.sumW > 0 ? e.sumWC / e.sumW : 0, count: e.count }))
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 14);

    const maxAbs = Math.max(0.5, ...sectors.map((s) => Math.abs(s.avg)));
    const container = el('sectorBarsContainer');
    container.textContent = '';

    sectors.forEach((sec) => {
      const row = document.createElement('div');
      row.className = 'sector-row';

      const head = document.createElement('div');
      head.className = 'sector-row-head';

      const left = document.createElement('span');
      const nameSpan = document.createElement('span');
      nameSpan.className = 'sector-name';
      nameSpan.textContent = sec.sector;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'sector-meta';
      metaSpan.textContent = `(${sec.count})`;
      left.appendChild(nameSpan);
      left.appendChild(metaSpan);

      const valSpan = document.createElement('span');
      valSpan.className = changeClass(sec.avg);
      valSpan.textContent = formatPct(sec.avg);

      head.appendChild(left);
      head.appendChild(valSpan);

      const track = document.createElement('div');
      track.className = 'sector-bar-track';
      const fill = document.createElement('div');
      fill.className = `sector-bar-fill ${sec.avg >= 0 ? 'is-gain' : 'is-loss'}`;
      fill.style.width = `${Math.max(4, (Math.abs(sec.avg) / maxAbs) * 100)}%`;
      track.appendChild(fill);

      row.appendChild(head);
      row.appendChild(track);
      container.appendChild(row);
    });
  }

  // ================= RENDER: ALL NSE STOCKS =================
  function populateSectorFilter() {
    const select = el('stockSectorFilter');
    const prev = select.value;
    const sectors = Array.from(new Set(state.stocks.map((s) => s.sector || 'General'))).sort();
    select.textContent = '';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'All Sectors';
    select.appendChild(allOpt);
    sectors.forEach((sec) => {
      const opt = document.createElement('option');
      opt.value = sec;
      opt.textContent = sec;
      select.appendChild(opt);
    });
    if (sectors.includes(prev)) select.value = prev;
  }

  function renderStocksTable() {
    const query = el('stockSearchInput').value.trim().toLowerCase();
    const sector = el('stockSectorFilter').value;
    const move = el('stockMoveFilter').value;
    const cap = el('stockCapFilter').value;

    const filtered = state.stocks.filter((s) => {
      if (query && !`${s.symbol} ${s.name} ${s.sector}`.toLowerCase().includes(query)) return false;
      if (sector && s.sector !== sector) return false;
      if (move === 'gainers' && s.changePct <= 0) return false;
      if (move === 'losers' && s.changePct >= 0) return false;
      if (cap !== 'all' && getTier(s) !== cap) return false;
      return true;
    });

    const { field, dir } = state.stockSort;
    const mult = dir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      if (field === 'symbol') return a.symbol.localeCompare(b.symbol) * mult;
      if (field === 'price') return (a.price - b.price) * mult;
      if (field === 'change') return (a.changePct - b.changePct) * mult;
      return (a.weight - b.weight) * mult;
    });

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (state.stockPage > totalPages) state.stockPage = totalPages;
    const start = (state.stockPage - 1) * PAGE_SIZE;
    const pageRows = filtered.slice(start, start + PAGE_SIZE);

    el('stockValHeader').textContent = state.stocksMeta.isCustom ? 'Value / Weight' : 'Nifty Weight %';

    const tbody = el('stocksTableBody');
    tbody.textContent = '';

    if (pageRows.length === 0) {
      el('emptyStocksState').classList.remove('is-hidden');
    } else {
      el('emptyStocksState').classList.add('is-hidden');
      pageRows.forEach((s, i) => {
        const tr = document.createElement('tr');
        tr.appendChild(createCell(String(start + i + 1)));
        tr.appendChild(createStockCell(s));
        tr.appendChild(createCell(s.sector));

        const tierTd = document.createElement('td');
        const tierSpan = document.createElement('span');
        const t = getTier(s);
        tierSpan.className = `status-tag ${t === 'Mega' ? 'is-info' : 'is-role'}`;
        tierSpan.textContent = t === 'Mega' ? 'Mega Weight' : t === 'Large' ? 'Large' : 'Other';
        tierTd.appendChild(tierSpan);
        tr.appendChild(tierTd);

        const weightText = state.stocksMeta.isCustom
          ? (s.weight > 0 ? formatNumber(s.weight, 2) : '—')
          : `${s.weight.toFixed(2)}%`;
        tr.appendChild(createCell(weightText, 'num'));
        tr.appendChild(createCell(formatNumber(s.price), 'num'));
        tr.appendChild(createCell(formatPct(s.changePct), `num ${changeClass(s.changePct)}`));
        tr.appendChild(createCell(s.indexPts ? formatSigned(s.indexPts) : '—', `num ${changeClass(s.indexPts)}`));

        const trendTd = document.createElement('td');
        const trendSpan = document.createElement('span');
        if (s.changePct > 0) {
          trendSpan.className = 'status-tag';
          trendSpan.textContent = 'Gainer';
        } else if (s.changePct < 0) {
          trendSpan.className = 'status-tag is-loss';
          trendSpan.textContent = 'Loser';
        } else {
          trendSpan.className = 'status-tag is-warn';
          trendSpan.textContent = 'Flat';
        }
        trendTd.appendChild(trendSpan);
        tr.appendChild(trendTd);

        tbody.appendChild(tr);
      });
    }

    el('stocksCountLabel').textContent = `Showing ${pageRows.length} of ${filtered.length} matching companies (${state.stocks.length} total)`;
    el('stocksPageLabel').textContent = `Page ${state.stockPage} of ${totalPages}`;
    el('stocksPrevBtn').disabled = state.stockPage <= 1;
    el('stocksNextBtn').disabled = state.stockPage >= totalPages;
  }

  // ================= RENDER: GAINERS & LOSERS =================
  function renderMovers() {
    const mode = state.moverMode;
    const gainers = state.stocks.filter((s) => s.changePct > 0);
    const losers = state.stocks.filter((s) => s.changePct < 0);

    const scoreImpact = (s) => {
      if (s.indexPts) return s.indexPts;
      return (s.weight > 0 ? s.weight : 1) * s.changePct;
    };

    if (mode === 'impact') {
      gainers.sort((a, b) => scoreImpact(b) - scoreImpact(a));
      losers.sort((a, b) => scoreImpact(a) - scoreImpact(b));
    } else {
      gainers.sort((a, b) => b.changePct - a.changePct);
      losers.sort((a, b) => a.changePct - b.changePct);
    }

    el('gainersCountCaption').textContent = `${gainers.length} companies advancing`;
    el('losersCountCaption').textContent = `${losers.length} companies declining`;

    const fill = (bodyId, emptyId, rows) => {
      const body = el(bodyId);
      body.textContent = '';
      el(emptyId).classList.toggle('is-hidden', rows.length > 0);
      rows.slice(0, 25).forEach((s, i) => {
        const tr = document.createElement('tr');
        tr.appendChild(createCell(String(i + 1)));
        tr.appendChild(createStockCell(s));
        tr.appendChild(createCell(formatNumber(s.price), 'num'));
        tr.appendChild(createCell(formatPct(s.changePct), `num ${changeClass(s.changePct)}`));
        const impactVal = s.indexPts ? `${formatSigned(s.indexPts)} pts` : `${formatNumber(scoreImpact(s), 1)}`;
        tr.appendChild(createCell(impactVal, `num ${changeClass(scoreImpact(s))}`));
        body.appendChild(tr);
      });
    };

    fill('moversGainersBody', 'emptyGainersState', gainers);
    fill('moversLosersBody', 'emptyLosersState', losers);
  }

  // ================= MUTUAL FUNDS & CALCULATOR =================
  function riskTagClass(risk) {
    if (risk === 'Low') return 'status-tag';
    if (risk === 'Moderate') return 'status-tag is-info';
    if (risk === 'High') return 'status-tag is-warn';
    return 'status-tag is-loss';
  }

  function renderMutualFunds() {
    el('mfNavSourceLabel').textContent = state.mfSourceLabel;
    const grid = el('mfCardsGrid');
    grid.textContent = '';

    const list = state.mfList.filter((f) => state.mfRiskFilter === 'all' || f.risk === state.mfRiskFilter);

    list.forEach((f) => {
      const card = document.createElement('article');
      card.className = 'mf-card';

      const top = document.createElement('div');
      top.className = 'mf-card-top';

      const badges = document.createElement('div');
      badges.className = 'mf-badges';
      const riskBadge = document.createElement('span');
      riskBadge.className = riskTagClass(f.risk);
      riskBadge.textContent = `${f.risk} Risk`;
      const catBadge = document.createElement('span');
      catBadge.className = 'status-tag is-role';
      catBadge.textContent = f.shortCategory;
      badges.appendChild(riskBadge);
      badges.appendChild(catBadge);

      const title = document.createElement('h3');
      title.className = 'mf-name';
      title.textContent = f.name;

      const meta = document.createElement('span');
      meta.className = 'mf-meta';
      meta.textContent = `AMFI #${f.code} · Horizon: ${f.horizon}`;

      const why = document.createElement('p');
      why.className = 'mf-why';
      why.textContent = f.beginnerNote;

      top.appendChild(badges);
      top.appendChild(title);
      top.appendChild(meta);
      top.appendChild(why);

      const stats = document.createElement('div');
      stats.className = 'mf-stats';
      [
        ['1Y CAGR', f.cagr1y],
        ['3Y CAGR', f.cagr3y],
        ['5Y CAGR', f.cagr5y],
      ].forEach(([lbl, val]) => {
        const box = document.createElement('div');
        const lEl = document.createElement('span');
        lEl.className = 'mf-stat-label';
        lEl.textContent = lbl;
        const vEl = document.createElement('span');
        vEl.className = `mf-stat-value ${val != null && val < 0 ? 'text-loss' : ''}`;
        vEl.textContent = val != null ? formatPct(val) : '—';
        box.appendChild(lEl);
        box.appendChild(vEl);
        stats.appendChild(box);
      });

      const navRow = document.createElement('div');
      navRow.className = 'mf-nav-row';
      const navSpan = document.createElement('span');
      navSpan.textContent = 'Latest NAV: ';
      const navStrong = document.createElement('strong');
      navStrong.textContent = f.nav != null ? `₹${formatNumber(f.nav, 2)}` : '—';
      navSpan.appendChild(navStrong);
      const dateSpan = document.createElement('span');
      dateSpan.textContent = f.navDate || '';
      navRow.appendChild(navSpan);
      navRow.appendChild(dateSpan);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-secondary btn-sm btn-full';
      btn.textContent = 'Predict This Fund →';
      btn.addEventListener('click', () => {
        el('calcFundSelect').value = String(f.code);
        applySelectedFundToCalc();
        el('mfCalculatorPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });

      card.appendChild(top);
      card.appendChild(stats);
      card.appendChild(navRow);
      card.appendChild(btn);
      grid.appendChild(card);
    });
  }

  function populateCalcFundSelect() {
    const select = el('calcFundSelect');
    const prev = select.value;
    select.textContent = '';
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = 'Custom Assumption (Adjust sliders below)';
    select.appendChild(customOpt);

    state.mfList.forEach((f) => {
      const opt = document.createElement('option');
      opt.value = String(f.code);
      const basis = f.defaultRate;
      opt.textContent = `${f.name} (~${basis.toFixed(1)}% base)`;
      select.appendChild(opt);
    });

    if (prev && Array.from(select.options).some((o) => o.value === prev)) {
      select.value = prev;
    } else if (state.mfList[0]) {
      select.value = String(state.mfList[0].code);
      el('calcRateRange').value = String(state.mfList[0].defaultRate);
    }
  }

  function applySelectedFundToCalc() {
    const val = el('calcFundSelect').value;
    const fund = state.mfList.find((f) => String(f.code) === val);
    if (fund) {
      el('calcRateRange').value = String(fund.defaultRate);
      el('calcBeginnerTip').textContent = `Reference: ${fund.name} (${fund.shortCategory}, ${fund.risk} Risk). Suggested horizon: ${fund.horizon}. Adjust the sliders anytime to test different returns.`;
    } else {
      el('calcBeginnerTip').textContent = 'Drag the sliders to explore how monthly SIP or one-time investing compounds over time.';
    }
    updateCalculator();
  }

  function computeFutureValue(mode, amount, years, annualPct) {
    const r = annualPct / 100;
    if (mode === 'lumpsum') {
      const fv = amount * Math.pow(1 + r, years);
      return { invested: amount, fv, gain: fv - amount };
    }
    const monthlyRate = r / 12;
    const months = years * 12;
    const invested = amount * months;
    const fv = monthlyRate > 0
      ? amount * ((Math.pow(1 + monthlyRate, months) - 1) / monthlyRate) * (1 + monthlyRate)
      : invested;
    return { invested, fv, gain: fv - invested };
  }

  function renderGrowthChart(mode, amount, years, rate) {
    const svg = el('calcChartSvg');
    svg.textContent = '';

    const width = 600;
    const height = 220;
    const padL = 56;
    const padR = 16;
    const padT = 18;
    const padB = 30;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;

    const points = [];
    for (let y = 0; y <= years; y += 1) {
      const res = y === 0 ? { invested: mode === 'lumpsum' ? amount : 0, fv: mode === 'lumpsum' ? amount : 0 } : computeFutureValue(mode, amount, y, rate);
      points.push({ y, invested: res.invested, fv: res.fv });
    }

    const maxVal = Math.max(1000, ...points.map((p) => p.fv));
    const xOf = (y) => padL + (years === 0 ? 0 : (y / years) * plotW);
    const yOf = (v) => padT + plotH - (v / maxVal) * plotH;

    const ns = 'http://www.w3.org/2000/svg';
    const addSvg = (tag, attrs, text) => {
      const node = document.createElementNS(ns, tag);
      Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
      if (text != null) node.textContent = text;
      svg.appendChild(node);
      return node;
    };

    // Grid lines (4 horizontal)
    for (let i = 0; i <= 3; i += 1) {
      const v = (maxVal / 3) * i;
      const y = yOf(v);
      addSvg('line', { x1: padL, y1: y, x2: width - padR, y2: y, stroke: '#e5ebe8', 'stroke-width': 1 });
      addSvg('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end', fill: '#6f8079', 'font-size': 10, 'font-family': 'Inter, sans-serif' }, formatInrCompact(v).replace('₹', ''));
    }

    // X-axis labels
    const xTicks = Array.from(new Set([0, Math.round(years / 2), years]));
    xTicks.forEach((yr) => {
      addSvg('text', { x: xOf(yr), y: height - 8, 'text-anchor': 'middle', fill: '#6f8079', 'font-size': 10, 'font-family': 'Inter, sans-serif' }, yr === 0 ? 'Start' : `Yr ${yr}`);
    });

    // Area under projected curve
    const areaD = [
      `M ${xOf(0)} ${yOf(0)}`,
      ...points.map((p) => `L ${xOf(p.y).toFixed(1)} ${yOf(p.fv).toFixed(1)}`),
      `L ${xOf(years)} ${yOf(0)} Z`,
    ].join(' ');
    addSvg('path', { d: areaD, fill: 'rgba(15, 107, 91, 0.12)' });

    // Invested line
    const invD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.y).toFixed(1)} ${yOf(p.invested).toFixed(1)}`).join(' ');
    addSvg('path', { d: invD, fill: 'none', stroke: '#94a8a0', 'stroke-width': 2.2, 'stroke-dasharray': '5 4' });

    // Projected value line
    const projD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xOf(p.y).toFixed(1)} ${yOf(p.fv).toFixed(1)}`).join(' ');
    addSvg('path', { d: projD, fill: 'none', stroke: '#0f6b5b', 'stroke-width': 2.8 });

    // End dot
    const last = points[points.length - 1];
    addSvg('circle', { cx: xOf(last.y), cy: yOf(last.fv), r: 4.5, fill: '#0f6b5b', stroke: '#ffffff', 'stroke-width': 1.5 });
  }

  function updateCalculator() {
    const mode = state.calcMode;
    const rangeEl = el('calcAmountRange');
    const amount = Number(rangeEl.value);
    const years = Number(el('calcYearsRange').value);
    const baseRate = Number(el('calcRateRange').value);
    const lowRate = Math.max(4, baseRate - 3);
    const highRate = Math.min(22, baseRate + 2);

    el('calcAmountLabel').textContent = mode === 'sip' ? 'Monthly SIP Amount' : 'One-Time Lumpsum Amount';
    el('calcAmountValue').textContent = `₹${amount.toLocaleString('en-IN')}`;
    el('calcYearsValue').textContent = `${years} ${years === 1 ? 'Year' : 'Years'}`;
    el('calcRateValue').textContent = `${baseRate.toFixed(1)}%`;

    const low = computeFutureValue(mode, amount, years, lowRate);
    const base = computeFutureValue(mode, amount, years, baseRate);
    const high = computeFutureValue(mode, amount, years, highRate);

    el('scLowLabel').textContent = `Conservative (${lowRate.toFixed(1)}%)`;
    el('scLowValue').textContent = formatInrCompact(low.fv);
    el('scLowSub').textContent = `Est. Gain: ${formatInrCompact(low.gain)}`;

    el('scBaseLabel').textContent = `Expected (${baseRate.toFixed(1)}%)`;
    el('scBaseValue').textContent = formatInrCompact(base.fv);
    el('scBaseSub').textContent = `Est. Gain: ${formatInrCompact(base.gain)}`;

    el('scHighLabel').textContent = `Optimistic (${highRate.toFixed(1)}%)`;
    el('scHighValue').textContent = formatInrCompact(high.fv);
    el('scHighSub').textContent = `Est. Gain: ${formatInrCompact(high.gain)}`;

    const invSum = el('calcInvestedSummary');
    invSum.textContent = 'Total Invested: ';
    const strong = document.createElement('strong');
    strong.textContent = `${formatInrCompact(base.invested)} (₹${Math.round(base.invested).toLocaleString('en-IN')})`;
    invSum.appendChild(strong);

    renderGrowthChart(mode, amount, years, baseRate);
  }

  function parseAmfiDate(str) {
    const parts = String(str || '').split('-');
    if (parts.length !== 3) return null;
    return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
  }

  function computeCagrFromSeries(data, years) {
    if (!Array.isArray(data) || data.length < 2) return null;
    const latestDate = parseAmfiDate(data[0].date);
    const latestNav = parseFloat(data[0].nav);
    if (!latestDate || !Number.isFinite(latestNav)) return null;
    const target = new Date(latestDate.getFullYear() - years, latestDate.getMonth(), Math.min(latestDate.getDate(), 28));
    for (const row of data) {
      const d = parseAmfiDate(row.date);
      if (d && d <= target) {
        const oldNav = parseFloat(row.nav);
        const days = (latestDate - d) / (1000 * 60 * 60 * 24);
        if (oldNav > 0 && days >= years * 350) {
          return Number(((Math.pow(latestNav / oldNav, 365.25 / days) - 1) * 100).toFixed(2));
        }
        return null;
      }
    }
    return null;
  }

  async function refreshLiveMfNavs() {
    const btn = el('refreshMfNavBtn');
    btn.disabled = true;
    btn.textContent = 'Refreshing...';

    let updatedCount = 0;
    let latestDate = '';
    try {
      await Promise.all(
        state.mfList.map(async (fund) => {
          try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 7000);
            const res = await fetch(`https://api.mfapi.in/mf/${fund.code}`, { signal: ctrl.signal });
            clearTimeout(timer);
            if (!res.ok) return;
            const json = await res.json();
            if (json && Array.isArray(json.data) && json.data.length > 0) {
              fund.nav = Number(parseFloat(json.data[0].nav).toFixed(2));
              fund.navDate = json.data[0].date;
              latestDate = json.data[0].date;
              const c1 = computeCagrFromSeries(json.data, 1);
              const c3 = computeCagrFromSeries(json.data, 3);
              const c5 = computeCagrFromSeries(json.data, 5);
              if (c1 != null) fund.cagr1y = c1;
              if (c3 != null) fund.cagr3y = c3;
              if (c5 != null) fund.cagr5y = c5;
              updatedCount += 1;
            }
          } catch {
            // Silently keep verified reference snapshot on CORS/timeout error
          }
        })
      );

      if (updatedCount > 0) {
        state.mfSourceLabel = `Live AMFI NAV (${latestDate || 'today'})`;
        el('mfNavSourceLabel').classList.add('is-live');
        showBanner('portalFeedback', `Updated live NAV and trailing CAGRs for ${updatedCount} mutual funds.`, 'success');
      } else {
        showBanner(
          'portalFeedback',
          'Live AMFI feed was blocked by browser CORS or network. Showing verified reference snapshot instead.',
          'info'
        );
      }
      renderMutualFunds();
      populateCalcFundSelect();
    } finally {
      btn.disabled = false;
      btn.textContent = 'Refresh Live NAV';
    }
  }

  function exportMutualFundsExcel() {
    const rows = state.mfList.map((f) => ({
      'AMFI Code': f.code,
      'Scheme Name': f.name,
      Category: f.shortCategory,
      'Risk Profile': f.risk,
      'Suggested Horizon': f.horizon,
      'Latest NAV (INR)': f.nav,
      'NAV Date': f.navDate,
      '1Y CAGR (%)': f.cagr1y,
      '3Y CAGR (%)': f.cagr3y,
      '5Y CAGR (%)': f.cagr5y,
      'Beginner Note': f.beginnerNote,
    }));

    if (typeof window.XLSX === 'undefined') {
      exportRowsAsCsv(Object.keys(rows[0] || {}), rows, 'mutual_funds.csv');
      showBanner('portalFeedback', 'Downloaded mutual_funds.csv (Excel library unavailable offline).', 'success');
      return;
    }

    const wb = window.XLSX.utils.book_new();
    const ws = window.XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 11 }, { wch: 44 }, { wch: 18 }, { wch: 12 }, { wch: 15 },
      { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 42 },
    ];
    window.XLSX.utils.book_append_sheet(wb, ws, 'MutualFunds');
    window.XLSX.writeFile(wb, 'mutual_funds.xlsx');
    showBanner('portalFeedback', 'Downloaded mutual_funds.xlsx.', 'success');
  }

  // ================= USER DIRECTORY & EXCEL =================
  function buildUserExportRows(users) {
    return users.map((u, index) => ({
      ID: index + 1,
      'Full Name': u.name || '',
      Email: u.email || '',
      Phone: u.phone || '',
      Role: u.role || 'User',
      Status: u.status || 'Active',
      'Created At': u.createdAt || '',
      'Last Login': u.lastLoginAt || '',
      'Login Count': Number(u.loginCount || 0),
      'Password Hash (SHA-256)': u.passwordHash || '',
      'Password Salt': u.salt || '',
    }));
  }

  function exportUsersCsv(silent = false) {
    const rows = buildUserExportRows(getUsers());
    const headers = [
      'ID', 'Full Name', 'Email', 'Phone', 'Role', 'Status',
      'Created At', 'Last Login', 'Login Count', 'Password Hash (SHA-256)', 'Password Salt',
    ];
    exportRowsAsCsv(headers, rows, 'users.csv');
    saveMeta({ lastExportAt: new Date().toISOString() });
    renderUserMetrics();
    if (!silent) showBanner('portalFeedback', 'Exported user details to users.csv.', 'success');
  }

  function exportUsersExcel(silent = false) {
    const users = getUsers();
    const activity = getActivity();

    if (typeof window.XLSX === 'undefined') {
      exportUsersCsv(true);
      if (!silent) showBanner('portalFeedback', 'Downloaded users.csv (Excel library unavailable offline).', 'success');
      return;
    }

    const wb = window.XLSX.utils.book_new();
    const userSheet = window.XLSX.utils.json_to_sheet(buildUserExportRows(users));
    userSheet['!cols'] = [
      { wch: 6 }, { wch: 22 }, { wch: 28 }, { wch: 16 }, { wch: 12 }, { wch: 10 },
      { wch: 24 }, { wch: 24 }, { wch: 12 }, { wch: 30 }, { wch: 22 },
    ];
    window.XLSX.utils.book_append_sheet(wb, userSheet, 'Users');

    const activityRows = activity.map((item) => ({
      Timestamp: item.timestamp || '',
      Event: item.event || '',
      Name: item.name || '',
      Email: item.email || '',
    }));
    const activitySheet = window.XLSX.utils.json_to_sheet(
      activityRows.length > 0 ? activityRows : [{ Timestamp: '', Event: 'No activity recorded yet', Name: '', Email: '' }]
    );
    activitySheet['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 28 }];
    window.XLSX.utils.book_append_sheet(wb, activitySheet, 'LoginActivity');

    window.XLSX.writeFile(wb, 'users.xlsx');
    saveMeta({ lastExportAt: new Date().toISOString() });
    renderUserMetrics();
    if (!silent) showBanner('portalFeedback', 'Downloaded users.xlsx with Users and LoginActivity sheets.', 'success');
  }

  async function importUsersExcel(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      showBanner('portalFeedback', 'Excel import library is unavailable. Please reload and try again.', 'error');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const wb = window.XLSX.read(buffer, { type: 'array' });
      const sheetName = wb.SheetNames.includes('Users') ? 'Users' : wb.SheetNames[0];
      if (!sheetName) {
        showBanner('portalFeedback', 'The selected workbook does not contain any readable sheets.', 'error');
        return;
      }

      const rows = window.XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { defval: '' });
      if (!rows.length) {
        showBanner('portalFeedback', 'No user rows were found in the selected file.', 'error');
        return;
      }

      const byEmail = new Map(getUsers().map((u) => [u.email.toLowerCase(), u]));
      let added = 0;
      let updated = 0;

      for (const row of rows) {
        const email = String(row.Email || row.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) continue;

        const name = String(row['Full Name'] || row.Name || row.name || email.split('@')[0]).trim();
        const phone = String(row.Phone || row.phone || '').trim();
        const role = String(row.Role || row.role || 'User').trim() || 'User';
        const status = String(row.Status || row.status || 'Active').trim() || 'Active';
        const createdAt = String(row['Created At'] || row.createdAt || new Date().toISOString());
        const lastLoginAt = String(row['Last Login'] || row.lastLoginAt || '');
        const loginCount = Number(row['Login Count'] || row.loginCount || 0) || 0;
        const passwordHash = String(row['Password Hash (SHA-256)'] || row.passwordHash || '').trim();
        const salt = String(row['Password Salt'] || row.salt || '').trim();

        if (byEmail.has(email)) {
          const cur = byEmail.get(email);
          byEmail.set(email, {
            ...cur,
            name: name || cur.name,
            phone: phone || cur.phone,
            role: role || cur.role,
            status: status || cur.status,
            passwordHash: passwordHash || cur.passwordHash,
            salt: salt || cur.salt,
            loginCount: Math.max(cur.loginCount || 0, loginCount),
            lastLoginAt: lastLoginAt || cur.lastLoginAt,
          });
          updated += 1;
        } else {
          byEmail.set(email, { name, email, phone, role, status, createdAt, lastLoginAt, loginCount, passwordHash, salt });
          added += 1;
        }
      }

      saveUsers(Array.from(byEmail.values()));
      recordActivity('Excel Import', { name: file.name, email: `${added} added, ${updated} updated` });
      renderUsersTab();
      showBanner('portalFeedback', `Imported "${file.name}": ${added} added, ${updated} updated.`, 'success');
    } catch (err) {
      showBanner('portalFeedback', `Could not read file: ${err.message || 'Invalid workbook.'}`, 'error');
    }
  }

  function renderUserMetrics() {
    const users = getUsers();
    const totalLogins = users.reduce((sum, u) => sum + Number(u.loginCount || 0), 0);
    const meta = getMeta();
    el('metricTotalUsers').textContent = String(users.length);
    el('metricTotalLogins').textContent = String(totalLogins);
    el('metricLastExport').textContent = meta.lastExportAt ? formatDate(meta.lastExportAt) : 'Not yet';
  }

  function renderUsersTab() {
    renderUserMetrics();

    const tbody = el('usersTableBody');
    const query = el('searchUsersInput').value.trim().toLowerCase();
    const session = getSession();
    const users = getUsers().filter((u) => {
      if (!query) return true;
      return [u.name, u.email, u.phone, u.role, u.status].join(' ').toLowerCase().includes(query);
    });

    tbody.textContent = '';
    el('emptyUsersState').classList.toggle('is-hidden', users.length > 0);

    users.forEach((user, idx) => {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(String(idx + 1)));
      tr.appendChild(createCell(user.name || '—', 'cell-strong'));
      tr.appendChild(createCell(user.email || '—'));
      tr.appendChild(createCell(user.phone || '—'));

      const roleTd = document.createElement('td');
      const roleSpan = document.createElement('span');
      roleSpan.className = 'status-tag is-role';
      roleSpan.textContent = user.role || 'User';
      roleTd.appendChild(roleSpan);
      tr.appendChild(roleTd);

      tr.appendChild(createCell(formatDate(user.createdAt)));
      tr.appendChild(createCell(formatDate(user.lastLoginAt)));
      tr.appendChild(createCell(String(user.loginCount || 0)));

      const statusTd = document.createElement('td');
      const statusSpan = document.createElement('span');
      statusSpan.className = 'status-tag';
      statusSpan.textContent = user.status || 'Active';
      statusTd.appendChild(statusSpan);
      tr.appendChild(statusTd);

      const actionTd = document.createElement('td');
      actionTd.className = 'col-actions';
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-danger-link';
      delBtn.textContent = 'Delete';
      if (session && session.email === user.email) {
        delBtn.disabled = true;
        delBtn.title = 'Cannot delete the currently signed-in account';
      } else {
        delBtn.addEventListener('click', () => handleDeleteUser(user.email));
      }
      actionTd.appendChild(delBtn);
      tr.appendChild(actionTd);
      tbody.appendChild(tr);
    });

    const actBody = el('activityTableBody');
    const entries = getActivity().slice(0, 20);
    actBody.textContent = '';
    el('emptyActivityState').classList.toggle('is-hidden', entries.length > 0);
    entries.forEach((entry) => {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(formatDate(entry.timestamp)));
      tr.appendChild(createCell(entry.event || '—', 'cell-strong'));
      tr.appendChild(createCell(entry.name || '—'));
      tr.appendChild(createCell(entry.email || '—'));
      actBody.appendChild(tr);
    });
  }

  function downloadSampleNseCsv() {
    const headers = ['SYMBOL', 'COMPANY NAME', 'SECTOR', 'WEIGHT', 'LTP', '%CHNG', 'INDEX PTS'];
    const rows = state.stocks.map((s) => ({
      SYMBOL: s.symbol,
      'COMPANY NAME': s.name,
      SECTOR: s.sector,
      WEIGHT: s.weight,
      LTP: s.price,
      '%CHNG': s.changePct,
      'INDEX PTS': s.indexPts,
    }));
    exportRowsAsCsv(headers, rows, 'nse_sample_template.csv');
    showBanner('portalFeedback', 'Downloaded nse_sample_template.csv. Edit or replace with NSE CSV data and upload anytime.', 'success');
  }

  function resetStockFilters() {
    el('stockSearchInput').value = '';
    el('stockSectorFilter').value = '';
    el('stockMoveFilter').value = 'all';
    el('stockCapFilter').value = 'all';
    state.stockSort = { field: state.stocksMeta.hasWeight ? 'weight' : 'change', dir: 'desc' };
    const sortKey = `${state.stockSort.field}_${state.stockSort.dir}`;
    if (Array.from(el('stockSortSelect').options).some((o) => o.value === sortKey)) {
      el('stockSortSelect').value = sortKey;
    }
    state.stockPage = 1;
    renderStocksTable();
  }

  function runSafe(label, fn) {
    try {
      fn();
    } catch (err) {
      console.error(`AccessLedger render error (${label}):`, err);
    }
  }

  function renderAll() {
    runSafe('overview', renderOverview);
    runSafe('sectorFilter', populateSectorFilter);
    runSafe('stocksTable', renderStocksTable);
    runSafe('movers', renderMovers);
    runSafe('mutualFunds', renderMutualFunds);
    runSafe('calcSelect', populateCalcFundSelect);
    runSafe('calcApply', applySelectedFundToCalc);
    runSafe('usersTab', renderUsersTab);
  }

  // ================= AUTH HANDLERS =================
  async function handleRegisterSubmit(event) {
    event.preventDefault();
    hideBanner('authFeedback');

    const name = el('regName').value.trim();
    const email = el('regEmail').value.trim().toLowerCase();
    const phone = el('regPhone').value.trim();
    const role = el('regRole').value || 'Investor';
    const password = el('regPassword').value;
    const confirmPassword = el('regConfirmPassword').value;

    if (!name || !email || !email.includes('@')) {
      showBanner('authFeedback', 'Please enter a valid full name and email address.', 'error');
      return;
    }
    if (password.length < 6) {
      showBanner('authFeedback', 'Password must be at least 6 characters long.', 'error');
      return;
    }
    if (password !== confirmPassword) {
      showBanner('authFeedback', 'Passwords do not match. Please try again.', 'error');
      return;
    }

    const users = getUsers();
    if (users.some((u) => u.email === email)) {
      showBanner('authFeedback', 'An account with this email already exists. Please sign in.', 'error');
      return;
    }

    try {
      const salt = generateSalt();
      const passwordHash = await hashPassword(password, salt);
      const now = new Date().toISOString();
      const newUser = { name, email, phone, role, status: 'Active', createdAt: now, lastLoginAt: now, loginCount: 1, salt, passwordHash };
      users.push(newUser);
      saveUsers(users);
      recordActivity('Account Created', newUser);

      const session = { name: newUser.name, email: newUser.email, loggedInAt: now };
      setSession(session, true);
      state.activeTab = 'overview';
      showPortalView(session);
      showBanner('portalFeedback', 'Welcome! Explore NSE gainers, losers, and mutual funds using the tabs above.', 'success');

      if (getMeta().autoDownload) exportUsersExcel(true);
    } catch (err) {
      showBanner('authFeedback', err.message || 'Unable to create account in this browser.', 'error');
    }
  }

  async function handleLoginSubmit(event) {
    event.preventDefault();
    hideBanner('authFeedback');

    const email = el('loginEmail').value.trim().toLowerCase();
    const password = el('loginPassword').value;
    const remember = el('rememberMe').checked;

    if (!email || !password) {
      showBanner('authFeedback', 'Please enter both your email address and password.', 'error');
      return;
    }

    const users = getUsers();
    const userIndex = users.findIndex((u) => u.email === email);
    if (userIndex === -1) {
      showBanner('authFeedback', 'No account found for this email. Use Create Account to register.', 'error');
      return;
    }

    const user = users[userIndex];
    if (!user.passwordHash || !user.salt) {
      showBanner('authFeedback', 'This imported account has no password hash set yet.', 'error');
      return;
    }

    try {
      const candidateHash = await hashPassword(password, user.salt);
      if (candidateHash !== user.passwordHash) {
        showBanner('authFeedback', 'Incorrect password. Please try again.', 'error');
        return;
      }

      const now = new Date().toISOString();
      user.lastLoginAt = now;
      user.loginCount = Number(user.loginCount || 0) + 1;
      users[userIndex] = user;
      saveUsers(users);
      recordActivity('Sign In', user);

      const session = { name: user.name, email: user.email, loggedInAt: now };
      setSession(session, remember);
      state.activeTab = 'overview';
      showPortalView(session);
    } catch (err) {
      showBanner('authFeedback', err.message || 'Unable to verify credentials.', 'error');
    }
  }

  async function handleAddUserSubmit(event) {
    event.preventDefault();
    const name = el('addName').value.trim();
    const email = el('addEmail').value.trim().toLowerCase();
    const phone = el('addPhone').value.trim();
    const role = el('addRole').value || 'Investor';
    const password = el('addPassword').value;

    if (!name || !email || !email.includes('@') || password.length < 6) {
      showBanner('portalFeedback', 'Enter a name, valid email, and password (min 6 characters).', 'error');
      return;
    }

    const users = getUsers();
    if (users.some((u) => u.email === email)) {
      showBanner('portalFeedback', 'A user with that email already exists.', 'error');
      return;
    }

    try {
      const salt = generateSalt();
      const passwordHash = await hashPassword(password, salt);
      const now = new Date().toISOString();
      const user = { name, email, phone, role, status: 'Active', createdAt: now, lastLoginAt: '', loginCount: 0, salt, passwordHash };
      users.push(user);
      saveUsers(users);
      recordActivity('User Added', user);
      el('addUserForm').reset();
      el('addUserForm').classList.add('is-hidden');
      renderUsersTab();
      showBanner('portalFeedback', `Added "${name}" to the user directory.`, 'success');
      if (getMeta().autoDownload) exportUsersExcel(true);
    } catch (err) {
      showBanner('portalFeedback', err.message || 'Unable to save user.', 'error');
    }
  }

  function handleDeleteUser(email) {
    const users = getUsers();
    const target = users.find((u) => u.email === email);
    if (!target) return;
    saveUsers(users.filter((u) => u.email !== email));
    recordActivity('User Deleted', target);
    renderUsersTab();
    showBanner('portalFeedback', `Removed "${target.name}" (${target.email}).`, 'success');
  }

  function handleLogout() {
    const session = getSession();
    if (session) recordActivity('Sign Out', session);
    clearSession();
    showAuthView();
    showBanner('authFeedback', 'You have been signed out.', 'success');
  }

  // ================= EVENT BINDINGS =================
  function bindEvents() {
    // Auth
    el('tabSignIn').addEventListener('click', () => switchAuthTab('signin'));
    el('tabRegister').addEventListener('click', () => switchAuthTab('register'));
    el('switchToRegisterBtn').addEventListener('click', () => switchAuthTab('register'));
    el('switchToSignInBtn').addEventListener('click', () => switchAuthTab('signin'));
    document.querySelectorAll('.toggle-pw').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = el(btn.dataset.target);
        if (!target) return;
        const showing = target.type === 'text';
        target.type = showing ? 'password' : 'text';
        btn.textContent = showing ? 'Show' : 'Hide';
        btn.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
      });
    });
    el('signInForm').addEventListener('submit', handleLoginSubmit);
    el('registerForm').addEventListener('submit', handleRegisterSubmit);
    el('logoutBtn').addEventListener('click', handleLogout);

    // Tabs
    document.querySelectorAll('.portal-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchPortalTab(btn.dataset.tab));
    });
    document.querySelectorAll('.js-goto-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchPortalTab(btn.dataset.tab));
    });

    // NSE import / reset / export
    document.querySelectorAll('.js-trigger-nse-import').forEach((btn) => {
      btn.addEventListener('click', () => el('importNseInput').click());
    });
    el('importNseInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      importNseFile(file);
      e.target.value = '';
    });
    el('resetNseDataBtn').addEventListener('click', resetNseSnapshot);
    document.querySelectorAll('.js-export-stocks').forEach((btn) => {
      btn.addEventListener('click', exportStocksExcel);
    });
    document.querySelectorAll('.js-download-sample-nse').forEach((btn) => {
      btn.addEventListener('click', downloadSampleNseCsv);
    });
    const resetFiltersBtn = el('resetStockFiltersBtn');
    if (resetFiltersBtn) resetFiltersBtn.addEventListener('click', resetStockFilters);

    // Stocks filtering / sorting / paging
    ['stockSearchInput', 'stockSectorFilter', 'stockMoveFilter', 'stockCapFilter'].forEach((id) => {
      el(id).addEventListener(id === 'stockSearchInput' ? 'input' : 'change', () => {
        state.stockPage = 1;
        renderStocksTable();
      });
    });
    el('stockSortSelect').addEventListener('change', (e) => {
      const [field, dir] = e.target.value.split('_');
      state.stockSort = { field, dir };
      state.stockPage = 1;
      renderStocksTable();
    });
    document.querySelectorAll('.data-table th.is-sortable').forEach((th) => {
      th.addEventListener('click', () => {
        const field = th.dataset.sort;
        if (state.stockSort.field === field) {
          state.stockSort.dir = state.stockSort.dir === 'desc' ? 'asc' : 'desc';
        } else {
          state.stockSort = { field, dir: field === 'symbol' ? 'asc' : 'desc' };
        }
        const sortKey = `${state.stockSort.field}_${state.stockSort.dir}`;
        if (Array.from(el('stockSortSelect').options).some((o) => o.value === sortKey)) {
          el('stockSortSelect').value = sortKey;
        }
        renderStocksTable();
      });
    });
    el('stocksPrevBtn').addEventListener('click', () => {
      if (state.stockPage > 1) {
        state.stockPage -= 1;
        renderStocksTable();
      }
    });
    el('stocksNextBtn').addEventListener('click', () => {
      state.stockPage += 1;
      renderStocksTable();
    });

    // Movers ranking mode
    document.querySelectorAll('.js-mover-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.moverMode = btn.dataset.mode;
        document.querySelectorAll('.js-mover-mode').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderMovers();
      });
    });

    // Mutual funds & calculator
    document.querySelectorAll('.js-mf-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.mfRiskFilter = btn.dataset.risk;
        document.querySelectorAll('.js-mf-filter').forEach((b) => b.classList.toggle('is-active', b === btn));
        renderMutualFunds();
      });
    });
    el('refreshMfNavBtn').addEventListener('click', refreshLiveMfNavs);
    el('exportMfBtn').addEventListener('click', exportMutualFundsExcel);

    document.querySelectorAll('.js-calc-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.calcMode = btn.dataset.mode;
        document.querySelectorAll('.js-calc-mode').forEach((b) => b.classList.toggle('is-active', b === btn));
        const rangeEl = el('calcAmountRange');
        if (state.calcMode === 'lumpsum') {
          rangeEl.min = '5000';
          rangeEl.max = '1000000';
          rangeEl.step = '5000';
          rangeEl.value = '100000';
        } else {
          rangeEl.min = '500';
          rangeEl.max = '100000';
          rangeEl.step = '500';
          rangeEl.value = '5000';
        }
        updateCalculator();
      });
    });
    el('calcFundSelect').addEventListener('change', applySelectedFundToCalc);
    ['calcAmountRange', 'calcYearsRange', 'calcRateRange'].forEach((id) => {
      el(id).addEventListener('input', updateCalculator);
    });

    // Users & Excel
    el('exportExcelBtn').addEventListener('click', () => exportUsersExcel(false));
    el('exportCsvBtn').addEventListener('click', () => exportUsersCsv(false));
    el('importExcelBtn').addEventListener('click', () => el('importExcelInput').click());
    el('importExcelInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      importUsersExcel(file);
      e.target.value = '';
    });
    el('searchUsersInput').addEventListener('input', renderUsersTab);
    el('toggleAddUserBtn').addEventListener('click', () => el('addUserForm').classList.toggle('is-hidden'));
    el('cancelAddUserBtn').addEventListener('click', () => {
      el('addUserForm').reset();
      el('addUserForm').classList.add('is-hidden');
    });
    el('addUserForm').addEventListener('submit', handleAddUserSubmit);
    el('autoDownloadToggle').addEventListener('change', (e) => saveMeta({ autoDownload: e.target.checked }));

    window.addEventListener('hashchange', () => {
      if (getSession()) switchPortalTab(getTabFromHash(), false);
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    runSafe('loadCustomNse', loadSavedCustomNse);
    bindEvents();
    const session = getSession();
    if (session && session.email) {
      state.activeTab = getTabFromHash();
      showPortalView(session);
    } else {
      showAuthView();
    }
  });
})();
