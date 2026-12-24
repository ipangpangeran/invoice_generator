// Shared helpers: API, nav, toast, change-password dialog
async function api(url, opts = {}) {
  const res = await fetch(url, {
    cache: 'no-store',
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
  });
  if (res.status === 401) { location.href = '/login.html'; throw new Error('Unauthorized'); }
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json().catch(() => null) : null;
  if (!res.ok) {
    const err = new Error((data && data.error) || `Error ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  if (data === null) throw new Error(`Respon server tidak valid (HTTP ${res.status})`);
  return data;
}

function toast(msg, isError = false) {
  let t = document.querySelector('.toast');
  if (!t) { t = document.createElement('div'); t.className = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.toggle('error', isError); t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), isError ? 5000 : 2500);
}

const rupiah = (n, cur = 'Rp') => (cur ? cur + ' ' : '') +
  Number(n || 0).toLocaleString('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const fmtDate = (d) => { if (!d) return '-'; const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Penerbit invoice (issuer profiles) ----------
const ISSUERS = {
  sumopod: {
    label: 'SumoPod',
    logoHtml: `<img src="/logo-sumopod.png" alt="SumoPod" style="height:40px">`,
    accent: '#2563eb',
    defaults: {
      fromName: 'SumoPod',
      fromInfo: 'Cloud Infrastructure Platform\nsupport@sumopod.com',
      toName: 'ipangpangeran',
      toInfo: 'Ilman Pangeran\nilman.pangeran26@gmail.com\nPermata Bogor Residence, Cilebut\nKabupaten Bogor, Jawa Barat 16710\nIndonesia',
      items: [{ desc: 'Cloud Server VPS - 2 vCPU / 4 GB RAM / 80 GB SSD', sub: 'Periode: 1 bulan · Region: Jakarta', qty: 1, price: 125000 }],
      taxLabel: 'PPN', taxRate: 0, payRef: 'N/A', notes: '',
      footer: 'Thank you for using SumoPod!',
    },
  },
  ipang: {
    label: 'ipangpangeran.com',
    logoHtml: `<div style="display:flex;align-items:center;gap:10px"><img src="/logo-ip.png" alt="ipangpangeran" style="height:52px">
      <div style="line-height:1.15"><div style="font-size:20px;font-weight:800;color:#0f172a">ipang<span style="color:#0ea5c6">pangeran</span></div>
      <div style="font-size:11px;color:#6b7280;letter-spacing:.5px">ipangpangeran.com</div></div></div>`,
    accent: '#0ea5c6',
    defaults: {
      fromName: 'ipangpangeran.com',
      fromInfo: 'Ilman Pangeran\nmail@ipangpangeran.com\nPermata Bogor Residence, Cilebut\nKabupaten Bogor, Jawa Barat 16710\nIndonesia',
      toName: '',
      toInfo: '',
      items: [{ desc: '', sub: '', qty: 1, price: 0 }],
      taxLabel: 'PPN', taxRate: 0, payRef: 'N/A', status: 'UNPAID',
      notes: 'Pembayaran via transfer bank:\nBank: -\nNo. Rekening: -\nAtas Nama: Ilman Pangeran',
      footer: 'Terima kasih atas kepercayaan Anda! — ipangpangeran.com',
    },
  },
};

function renderNav(active) {
  const el = document.getElementById('topnav');
  el.className = 'topnav';
  el.innerHTML = `
    <a class="brand" href="/"><img src="/logo-ip.png" alt="ipangpangeran"><span class="app-name">Ipang <b>Invoice</b> Generator</span></a>
    <nav>
      <a href="/" class="${active === 'history' ? 'active' : ''}">Riwayat</a>
      <a href="/editor.html?issuer=sumopod" class="${active === 'editor:sumopod' ? 'active' : ''}">+ SumoPod</a>
      <a href="/editor.html?issuer=ipang" class="${active === 'editor:ipang' ? 'active' : ''}">+ ipangpangeran</a>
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
  if (!document.querySelector('.app-footer')) {
    const f = document.createElement('footer');
    f.className = 'app-footer';
    f.innerHTML = `© ${new Date().getFullYear()} Ipang Invoice Generator · <a href="https://ipangpangeran.com" target="_blank" rel="noopener">ipangpangeran.com</a>`;
    document.body.appendChild(f);
  }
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
