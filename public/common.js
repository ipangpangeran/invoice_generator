// Shared helpers: API, nav, toast, change-password dialog
async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  if (res.status === 401) { location.href = '/login.html'; throw new Error('Unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function toast(msg, isError = false) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.toggle('error', isError); t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2500);
}

const rupiah = (n, cur = 'Rp') => (cur ? cur + ' ' : '') +
  Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtDate = (d) => { if (!d) return '-'; const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function renderNav(active) {
  const el = document.getElementById('topnav');
  el.className = 'topnav';
  el.innerHTML = `
    <a class="brand" href="/"><img src="/logo.png" alt="SumoPod"><span>Invoice</span></a>
    <nav>
      <a href="/" class="${active === 'history' ? 'active' : ''}">Riwayat</a>
      <a href="/editor.html" class="${active === 'editor' ? 'active' : ''}">+ Buat Invoice</a>
      <button id="navPass" type="button">Ganti Password</button>
      <button id="navLogout" type="button">Logout</button>
      <span class="user" id="navUser"></span>
    </nav>
    <dialog id="passDlg">
      <form id="passForm">
        <h3>Ganti Password</h3>
        <label>Password lama</label><input type="password" id="pwCur" required autocomplete="current-password">
        <label>Password baru (min. 8 karakter)</label><input type="password" id="pwNew" required minlength="8" autocomplete="new-password">
        <div class="act">
          <button type="button" class="btn btn-light" id="pwCancel">Batal</button>
          <button class="btn btn-primary">Simpan</button>
        </div>
      </form>
    </dialog>`;
  api('/api/me').then((u) => (document.getElementById('navUser').textContent = '👤 ' + u.username)).catch(() => {});
  document.getElementById('navLogout').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.href = '/login.html'; };
  const dlg = document.getElementById('passDlg');
  document.getElementById('navPass').onclick = () => dlg.showModal();
  document.getElementById('pwCancel').onclick = () => dlg.close();
  document.getElementById('passForm').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/password', { method: 'POST', body: { current: pwCur.value, next: pwNew.value } });
      dlg.close(); e.target.reset(); toast('Password berhasil diganti');
    } catch (ex) { toast(ex.message, true); }
  };
}
