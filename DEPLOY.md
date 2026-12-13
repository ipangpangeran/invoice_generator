# Panduan Step-by-Step

Repo: https://github.com/ipangpangeran/invoice_generator

---

## A. Development (lokal, port 4444)

### 1. Prasyarat
- Node.js **≥ 22.13** (cek: `node -v`)
- Git

### 2. Clone & install
```bash
git clone https://github.com/ipangpangeran/invoice_generator.git
cd invoice_generator
npm install
```

### 3. Buat file `.env`
```bash
cp .env.example .env        # Windows PowerShell: Copy-Item .env.example .env
```
Edit `.env`, pastikan:
```
PORT=4444
ADMIN_USERNAME=admin
ADMIN_PASSWORD=password-dev-kamu
```

### 4. Jalankan
```bash
npm run dev     # auto-restart saat file server berubah
# atau
npm start
```
Buka **http://localhost:4444** → login dengan `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

> Database dev tersimpan di `data/invoice.db` (tidak ikut ke Git).
> Akun admin hanya dibuat **sekali** saat database masih kosong. Untuk reset password:
> `npm run user -- admin passwordBaru123`

### 5. Simpan perubahan ke Git
```bash
git add .
git commit -m "pesan perubahan"
git push
```

---

## B. Production (Docker)

### Cara cepat (1 perintah di Ubuntu)
Script [deploy.sh](deploy.sh) otomatis install Docker (jika belum ada), clone repo ke `/opt/invoice-generator`, membuat `.env`, membuka port 80/443 (jika UFW aktif), dan menjalankan container:
```bash
curl -fsSL https://raw.githubusercontent.com/ipangpangeran/invoice_generator/main/deploy.sh | bash
```
Untuk update ke versi terbaru nanti, cukup jalankan perintah yang sama lagi (atau `cd /opt/invoice-generator && bash deploy.sh`).

---

### Cara manual

### 1. Siapkan server
- VPS Linux (Ubuntu/Debian), minimal 512 MB RAM sudah cukup.
- (Untuk HTTPS) Domain/subdomain, misal `invoice.domainmu.com`, dengan **A record** mengarah ke IP server.
- Buka port **80** dan **443** di firewall.

### 2. Install Docker
```bash
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker $USER   # lalu logout & login lagi
docker compose version          # pastikan compose tersedia
```

### 3. Clone project
```bash
git clone https://github.com/ipangpangeran/invoice_generator.git
cd invoice_generator
```

### 4. Buat `.env` production
```bash
cp .env.example .env
nano .env
```
Isi:
```
ADMIN_USERNAME=admin
ADMIN_PASSWORD=password-yang-sangat-kuat
DOMAIN=invoice.domainmu.com
```
(`PORT` & `DB_PATH` diabaikan di Docker.)

### 5. Jalankan
**Opsi 1 – dengan HTTPS otomatis (disarankan):**
```bash
docker compose --profile https up -d --build
```
Buka **https://invoice.domainmu.com**. Sertifikat SSL dibuat otomatis oleh Caddy (tunggu ±1 menit pertama kali).

**Opsi 2 – sudah punya Nginx/reverse proxy sendiri:**
```bash
docker compose up -d --build
```
App jalan di `127.0.0.1:3000`, arahkan reverse proxy kamu ke sana.

**Opsi 3 – tes cepat tanpa domain (tidak aman untuk jangka panjang):**
ubah di `docker-compose.yml` bagian ports menjadi `"3000:3000"`, lalu `docker compose up -d --build` dan buka `http://IP-SERVER:3000`.

### 6. Cek status & log
```bash
docker compose ps
docker compose logs -f invoice
```

### 7. Update ke versi terbaru
```bash
cd invoice_generator
git pull
docker compose --profile https up -d --build   # atau tanpa --profile https (Opsi 2)
```
Data tetap aman karena database ada di folder `./data` di server (volume).

### 8. Reset password / tambah user
```bash
docker compose exec invoice npm run user -- admin passwordBaru123
```

### 9. Backup database
```bash
# backup
docker compose stop invoice
cp data/invoice.db ~/backup-invoice-$(date +%F).db
docker compose start invoice
```
Restore: stop container, timpa `data/invoice.db` dengan file backup, start lagi.

Backup otomatis harian (crontab -e):
```
0 2 * * * cd /home/USER/invoice_generator && sqlite3 data/invoice.db ".backup '/home/USER/backup/invoice-$(date +\%F).db'"
```
(perlu `sudo apt install sqlite3`)

---

## Troubleshooting
| Masalah | Solusi |
|---|---|
| Lupa password admin | `docker compose exec invoice npm run user -- admin passwordBaru` |
| HTTPS gagal | Pastikan DNS domain sudah mengarah ke IP server & port 80/443 terbuka. Cek `docker compose logs caddy` |
| Port 80/443 sudah dipakai | Pakai Opsi 2 (reverse proxy yang sudah ada) |
| `node:sqlite` error saat dev | Upgrade Node.js ke versi ≥ 22.13 |
