(() => {
  'use strict';

  const STORAGE_KEYS = {
    users: 'accessledger_users_v1',
    activity: 'accessledger_activity_v1',
    session: 'accessledger_session_v1',
    meta: 'accessledger_meta_v1',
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
    storage.setItem(key, JSON.stringify(value));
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
    // Keep the most recent 250 entries to avoid unbounded localStorage growth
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

  // ================= UI HELPERS =================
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

  function getInitials(name, email) {
    const source = (name || email || 'U').trim();
    const parts = source.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  }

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
    renderPortal();
  }

  // ================= EXCEL / CSV EXPORT & IMPORT =================
  function buildUserExportRows(users) {
    return users.map((u, index) => ({
      'ID': index + 1,
      'Full Name': u.name || '',
      'Email': u.email || '',
      'Phone': u.phone || '',
      'Role': u.role || 'User',
      'Status': u.status || 'Active',
      'Created At': u.createdAt || '',
      'Last Login': u.lastLoginAt || '',
      'Login Count': Number(u.loginCount || 0),
      'Password Hash (SHA-256)': u.passwordHash || '',
      'Password Salt': u.salt || '',
    }));
  }

  function buildActivityExportRows(entries) {
    return entries.map((item) => ({
      'Timestamp': item.timestamp || '',
      'Event': item.event || '',
      'Name': item.name || '',
      'Email': item.email || '',
    }));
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
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  }

  function exportCsv(silent = false) {
    const rows = buildUserExportRows(getUsers());
    const headers = [
      'ID',
      'Full Name',
      'Email',
      'Phone',
      'Role',
      'Status',
      'Created At',
      'Last Login',
      'Login Count',
      'Password Hash (SHA-256)',
      'Password Salt',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...rows.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
    ];
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    triggerDownload(blob, 'users.csv');
    saveMeta({ lastExportAt: new Date().toISOString() });
    renderMetrics();
    if (!silent) {
      showBanner('portalFeedback', 'Exported user details to users.csv.', 'success');
    }
  }

  function exportExcel(silent = false) {
    const users = getUsers();
    const activity = getActivity();

    if (typeof window.XLSX === 'undefined') {
      exportCsv(true);
      if (!silent) {
        showBanner(
          'portalFeedback',
          'Excel library was unavailable offline, so user details were downloaded as users.csv instead.',
          'success'
        );
      }
      return;
    }

    const wb = window.XLSX.utils.book_new();
    const userSheet = window.XLSX.utils.json_to_sheet(buildUserExportRows(users));
    userSheet['!cols'] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 28 },
      { wch: 16 },
      { wch: 12 },
      { wch: 10 },
      { wch: 24 },
      { wch: 24 },
      { wch: 12 },
      { wch: 30 },
      { wch: 22 },
    ];
    window.XLSX.utils.book_append_sheet(wb, userSheet, 'Users');

    const activityRows = buildActivityExportRows(activity);
    const activitySheet = window.XLSX.utils.json_to_sheet(
      activityRows.length > 0
        ? activityRows
        : [{ Timestamp: '', Event: 'No activity recorded yet', Name: '', Email: '' }]
    );
    activitySheet['!cols'] = [{ wch: 24 }, { wch: 18 }, { wch: 22 }, { wch: 28 }];
    window.XLSX.utils.book_append_sheet(wb, activitySheet, 'LoginActivity');

    window.XLSX.writeFile(wb, 'users.xlsx');
    saveMeta({ lastExportAt: new Date().toISOString() });
    renderMetrics();
    if (!silent) {
      showBanner('portalFeedback', 'Downloaded users.xlsx with Users and LoginActivity sheets.', 'success');
    }
  }

  async function importExcelFile(file) {
    if (!file) return;
    if (typeof window.XLSX === 'undefined') {
      showBanner('portalFeedback', 'Excel import library is unavailable. Please reconnect and reload.', 'error');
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

      const existing = getUsers();
      const byEmail = new Map(existing.map((u) => [u.email.toLowerCase(), u]));
      let added = 0;
      let updated = 0;

      for (const row of rows) {
        const email = String(row['Email'] || row.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) continue;

        const name = String(row['Full Name'] || row['Name'] || row.name || email.split('@')[0]).trim();
        const phone = String(row['Phone'] || row.phone || '').trim();
        const role = String(row['Role'] || row.role || 'User').trim() || 'User';
        const status = String(row['Status'] || row.status || 'Active').trim() || 'Active';
        const createdAt = String(row['Created At'] || row.createdAt || new Date().toISOString());
        const lastLoginAt = String(row['Last Login'] || row.lastLoginAt || '');
        const loginCount = Number(row['Login Count'] || row.loginCount || 0) || 0;
        const passwordHash = String(row['Password Hash (SHA-256)'] || row.passwordHash || '').trim();
        const salt = String(row['Password Salt'] || row.salt || '').trim();

        if (byEmail.has(email)) {
          const current = byEmail.get(email);
          byEmail.set(email, {
            ...current,
            name: name || current.name,
            phone: phone || current.phone,
            role: role || current.role,
            status: status || current.status,
            passwordHash: passwordHash || current.passwordHash,
            salt: salt || current.salt,
            loginCount: Math.max(current.loginCount || 0, loginCount),
            lastLoginAt: lastLoginAt || current.lastLoginAt,
          });
          updated += 1;
        } else {
          byEmail.set(email, {
            name,
            email,
            phone,
            role,
            status,
            createdAt,
            lastLoginAt,
            loginCount,
            passwordHash,
            salt,
          });
          added += 1;
        }
      }

      saveUsers(Array.from(byEmail.values()));
      recordActivity('Excel Import', {
        name: file.name,
        email: `${added} added, ${updated} updated`,
      });
      renderPortal();
      showBanner(
        'portalFeedback',
        `Imported "${file.name}": ${added} new user(s) added, ${updated} updated.`,
        'success'
      );
    } catch (err) {
      showBanner('portalFeedback', `Could not read file: ${err.message || 'Invalid workbook.'}`, 'error');
    }
  }

  // ================= RENDERING =================
  function renderMetrics() {
    const users = getUsers();
    const totalLogins = users.reduce((sum, u) => sum + Number(u.loginCount || 0), 0);
    const meta = getMeta();

    el('metricTotalUsers').textContent = String(users.length);
    el('metricTotalLogins').textContent = String(totalLogins);
    el('metricLastExport').textContent = meta.lastExportAt ? formatDate(meta.lastExportAt) : 'Not yet';
  }

  function createCell(text, className) {
    const td = document.createElement('td');
    td.textContent = text;
    if (className) td.className = className;
    return td;
  }

  function renderUsersTable() {
    const tbody = el('usersTableBody');
    const emptyState = el('emptyUsersState');
    const query = el('searchUsersInput').value.trim().toLowerCase();
    const session = getSession();
    const users = getUsers().filter((u) => {
      if (!query) return true;
      return [u.name, u.email, u.phone, u.role, u.status]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });

    tbody.textContent = '';

    if (users.length === 0) {
      emptyState.classList.remove('is-hidden');
      return;
    }

    emptyState.classList.add('is-hidden');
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
      const isCurrentUser = session && session.email === user.email;
      if (isCurrentUser) {
        delBtn.disabled = true;
        delBtn.title = 'Cannot delete the currently signed-in account';
      } else {
        delBtn.addEventListener('click', () => handleDeleteUser(user.email));
      }
      actionTd.appendChild(delBtn);
      tr.appendChild(actionTd);

      tbody.appendChild(tr);
    });
  }

  function renderActivityTable() {
    const tbody = el('activityTableBody');
    const emptyState = el('emptyActivityState');
    const entries = getActivity().slice(0, 20);

    tbody.textContent = '';

    if (entries.length === 0) {
      emptyState.classList.remove('is-hidden');
      return;
    }

    emptyState.classList.add('is-hidden');
    entries.forEach((entry) => {
      const tr = document.createElement('tr');
      tr.appendChild(createCell(formatDate(entry.timestamp)));
      tr.appendChild(createCell(entry.event || '—', 'cell-strong'));
      tr.appendChild(createCell(entry.name || '—'));
      tr.appendChild(createCell(entry.email || '—'));
      tbody.appendChild(tr);
    });
  }

  function renderPortal() {
    renderMetrics();
    renderUsersTable();
    renderActivityTable();
  }

  // ================= EVENT HANDLERS =================
  async function handleRegisterSubmit(event) {
    event.preventDefault();
    hideBanner('authFeedback');

    const name = el('regName').value.trim();
    const email = el('regEmail').value.trim().toLowerCase();
    const phone = el('regPhone').value.trim();
    const role = el('regRole').value || 'User';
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

      const newUser = {
        name,
        email,
        phone,
        role,
        status: 'Active',
        createdAt: now,
        lastLoginAt: now,
        loginCount: 1,
        salt,
        passwordHash,
      };
      users.push(newUser);
      saveUsers(users);
      recordActivity('Account Created', newUser);

      const session = { name: newUser.name, email: newUser.email, loggedInAt: now };
      setSession(session, true);
      showPortalView(session);
      showBanner('portalFeedback', 'Account created and saved. Click "Export Excel (.xlsx)" to download users.xlsx.', 'success');

      if (getMeta().autoDownload) {
        exportExcel(true);
      }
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
    const role = el('addRole').value || 'User';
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
      const user = {
        name,
        email,
        phone,
        role,
        status: 'Active',
        createdAt: now,
        lastLoginAt: '',
        loginCount: 0,
        salt,
        passwordHash,
      };
      users.push(user);
      saveUsers(users);
      recordActivity('User Added', user);

      el('addUserForm').reset();
      el('addUserForm').classList.add('is-hidden');
      renderPortal();
      showBanner('portalFeedback', `Added "${name}" to the user directory.`, 'success');

      if (getMeta().autoDownload) {
        exportExcel(true);
      }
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
    renderPortal();
    showBanner('portalFeedback', `Removed "${target.name}" (${target.email}).`, 'success');
  }

  function handleLogout() {
    const session = getSession();
    if (session) {
      recordActivity('Sign Out', session);
    }
    clearSession();
    showAuthView();
    showBanner('authFeedback', 'You have been signed out.', 'success');
  }

  // ================= INIT =================
  function bindEvents() {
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

    el('headerExportBtn').addEventListener('click', () => exportExcel(false));
    el('exportExcelBtn').addEventListener('click', () => exportExcel(false));
    el('exportCsvBtn').addEventListener('click', () => exportCsv(false));

    el('importExcelBtn').addEventListener('click', () => el('importExcelInput').click());
    el('importExcelInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      importExcelFile(file);
      e.target.value = '';
    });

    el('searchUsersInput').addEventListener('input', renderUsersTable);

    el('toggleAddUserBtn').addEventListener('click', () => {
      el('addUserForm').classList.toggle('is-hidden');
    });
    el('cancelAddUserBtn').addEventListener('click', () => {
      el('addUserForm').reset();
      el('addUserForm').classList.add('is-hidden');
    });
    el('addUserForm').addEventListener('submit', handleAddUserSubmit);

    el('autoDownloadToggle').addEventListener('change', (e) => {
      saveMeta({ autoDownload: e.target.checked });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    const session = getSession();
    if (session && session.email) {
      showPortalView(session);
    } else {
      showAuthView();
    }
  });
})();
