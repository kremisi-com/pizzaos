#!/usr/bin/env bash
set -euo pipefail
python3 -m venv "$RUNNER_TEMP/venv"
"$RUNNER_TEMP/venv/bin/python" -m pip install --only-binary=:all: -r scripts/pilot-backup/requirements.txt
echo "$RUNNER_TEMP/venv/bin" >> "$GITHUB_PATH"
cd "$RUNNER_TEMP"
curl -fsSL --retry 3 https://github.com/FiloSottile/age/releases/download/v1.4.0/age-v1.4.0-linux-amd64.tar.gz -o age.tar.gz
echo '63d2f666efd5456eff86c956449ecb322f2b6eb6c5a5af4714ebb318650867cd  age.tar.gz' | sha256sum --check
tar -xzf age.tar.gz age/age age/age-keygen
echo "$RUNNER_TEMP/age" >> "$GITHUB_PATH"
docker pull postgres:18@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
