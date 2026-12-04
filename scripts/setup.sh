#!/usr/bin/env bash
# One-time setup: dependencies + whisper model. Safe to re-run.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf '\033[1m%s\033[0m\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"

say "1/4 System tools"
if have brew; then
  for p in bun tmux ffmpeg graphviz whisper-cpp; do
    brew list --formula "$p" >/dev/null 2>&1 || brew install "$p"
  done
elif have apt-get; then
  $SUDO apt-get update -y
  $SUDO apt-get install -y tmux ffmpeg graphviz git cmake build-essential curl unzip
  have bun || { curl -fsSL https://bun.sh/install | bash; export PATH="$HOME/.bun/bin:$PATH"; }
  if ! have whisper-cli; then
    say "   building whisper.cpp (needed for voice messages)…"
    tmp="$(mktemp -d)"; git clone --depth 1 https://github.com/ggml-org/whisper.cpp "$tmp/w"
    (cd "$tmp/w" && cmake -B build && cmake --build build -j --config Release)
    $SUDO install -m 0755 "$tmp/w/build/bin/whisper-cli" /usr/local/bin/whisper-cli
  fi
else
  echo "Unsupported package manager: install bun, tmux, ffmpeg, graphviz and whisper.cpp (whisper-cli) manually."
fi

say "2/4 JS dependencies"
bun install

say "3/4 Whisper model (~180 MB, multilingual)"
mkdir -p state/models
model=state/models/ggml-small-q5_1.bin
[ -s "$model" ] || curl -L --fail -o "$model" https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin

say "4/4 Config"
[ -f .env ] || { cp .env.example .env; chmod 600 .env; echo "Created .env — put your TELEGRAM_BOT_TOKEN in it."; }

echo
./bin/cctg doctor || true
