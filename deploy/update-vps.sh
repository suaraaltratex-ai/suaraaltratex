#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$APP_DIR"

mkdir -p data/backups
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"

if [ -f "data/altratex_voice.db" ]; then
  echo "1/4 Membuat backup SQLite ke data/backups/altratex_voice-${TIMESTAMP}.db ..."
  cp "data/altratex_voice.db" "data/backups/altratex_voice-${TIMESTAMP}.db"
  if [ -f "data/altratex_voice.db-wal" ]; then
    cp "data/altratex_voice.db-wal" "data/backups/altratex_voice-${TIMESTAMP}.db-wal"
  fi
fi

echo "2/4 Mengambil update terbaru dari GitHub..."
git pull --ff-only

echo "3/4 Memeriksa dependensi & membangun frontend produksi..."
npm install
npm run build

echo "4/4 Merestart server PM2..."
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save

echo "Selesai! Cek status dengan: pm2 logs altratex-voice --lines 30"
