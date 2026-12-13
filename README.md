# Ipang Invoice Generator

Aplikasi web ringan untuk membuat invoice (penerbit: **SumoPod** & **ipangpangeran.com**), export ke PDF, dengan login & riwayat invoice. © [ipangpangeran.com](https://ipangpangeran.com)

**Stack:** Node.js (≥ 22.13) + Express + SQLite bawaan Node (`node:sqlite`). Satu-satunya dependency adalah `express` — tanpa build step & tanpa native module.

## Quick start

| Environment | Perintah | URL |
|---|---|---|
| Dev (lokal) | `npm install` → `cp .env.example .env` → `npm run dev` | http://localhost:4444 |
| Prod (Docker) | `cp .env.example .env` → `docker compose --profile https up -d --build` | https://DOMAIN-kamu |

📖 **Panduan lengkap step-by-step: [DEPLOY.md](DEPLOY.md)**

## Fitur
- Login (session cookie HttpOnly, password di-hash scrypt, rate limit login).
- Buat / edit / duplikat / hapus invoice, semua tersimpan di SQLite (`data/invoice.db`).
- Riwayat: pencarian, filter status & tanggal, ringkasan jumlah dan total nilai.
- Export PDF lewat dialog print browser → **Save as PDF** (nama file otomatis = nomor invoice).
- Nomor invoice otomatis per penerbit: SumoPod `INV-YYYYMM-0001`, ipangpangeran `IPG-YYYYMM-0001`.

## Struktur
```
server.js            # Express server + API + auth
db.js                # SQLite schema & password hashing
scripts/user.js      # CLI buat user / reset password
public/              # Frontend (login, riwayat, editor)
Dockerfile           # Image production
docker-compose.yml   # App + Caddy (HTTPS otomatis, profile "https")
Caddyfile            # Konfigurasi reverse proxy
```

## Kelola user
```bash
npm run user -- <username> <password>                           # lokal
docker compose exec invoice npm run user -- <username> <password>  # docker
```
