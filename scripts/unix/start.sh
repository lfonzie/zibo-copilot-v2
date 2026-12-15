#!/bin/sh
# Starts the Zibo Copilot on macOS or Linux (Start-Mac.command runs this):
# makes sure Node.js 18 or newer is there (else downloads the current Node.js LTS from nodejs.org into runtime/node,
# checked against the official SHA-256 list), runs the server (started again if it stops) and opens the app.
# Nothing is installed in the system: deleting the copilot folder removes everything. Stop it with Ctrl+C or by
# closing this window.
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd) || exit 1
cd "$ROOT" || exit 1

major() { "$1" --version 2>/dev/null | sed -n 's/^v\([0-9][0-9]*\)\..*/\1/p'; }
recent() { m=$(major "$1"); [ -n "$m" ] && [ "$m" -ge 18 ]; }
fail() { echo; echo "Could not start the copilot: $1"; echo "Install Node.js LTS from https://nodejs.org and start the copilot again."; exit 1; }

download_node() {
  case "$(uname -s)" in Darwin) os=darwin; key=osx;; Linux) os=linux; key=linux;; *) fail "unknown system $(uname -s)";; esac
  case "$(uname -m)" in arm64|aarch64) arch=arm64;; x86_64|amd64) arch=x64;; *) fail "unknown processor $(uname -m)";; esac
  [ "$os" = darwin ] && file="$key-$arch-tar" || file="$key-$arch"
  echo "Node.js 18 or newer not found: downloading the current Node.js LTS into the copilot folder (about 50 MB)..."
  # index.tab columns: version, date, files, ..., lts (10th, "-" when not LTS); newest first
  ver=$(curl -fsSL https://nodejs.org/dist/index.tab | awk -F'\t' -v f="$file" 'NR > 1 && $10 != "-" && index("," $3 ",", "," f ",") { print $1; exit }')
  [ -n "$ver" ] || fail "no Node.js LTS found on nodejs.org (check the internet connection)"
  name="node-$ver-$os-$arch"
  tmp=$(mktemp -d) || fail "no temporary folder"
  curl -fSL --progress-bar -o "$tmp/$name.tar.gz" "https://nodejs.org/dist/$ver/$name.tar.gz" || fail "download failed"
  curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/$ver/SHASUMS256.txt" || fail "download failed"
  expected=$(awk -v n="$name.tar.gz" '$2 == n { print $1 }' "$tmp/SHASUMS256.txt")
  if command -v sha256sum >/dev/null 2>&1; then actual=$(sha256sum "$tmp/$name.tar.gz" | awk '{ print $1 }')
  else actual=$(shasum -a 256 "$tmp/$name.tar.gz" | awk '{ print $1 }'); fi
  [ -n "$expected" ] && [ "$expected" = "$actual" ] || fail "the download is damaged (checksum does not match): try again"
  tar -xzf "$tmp/$name.tar.gz" -C "$tmp" || fail "could not unpack Node.js"
  mkdir -p runtime && rm -rf runtime/node && mv "$tmp/$name" runtime/node || fail "could not move Node.js into runtime/node"
  rm -rf "$tmp"
  echo "Node.js $ver ready."
}

if [ -x runtime/node/bin/node ] && recent runtime/node/bin/node; then NODE="$ROOT/runtime/node/bin/node"
elif command -v node >/dev/null 2>&1 && recent "$(command -v node)"; then NODE=$(command -v node)
else download_node; NODE="$ROOT/runtime/node/bin/node"; fi

# the server knows it is started again when it exits, so the app's Settings can apply a change by restarting
ZC_SUPERVISED=1; export ZC_SUPERVISED
PORT=$("$NODE" -e 'try { process.stdout.write(String(require("./src/config.cjs").loadConfig().httpPort)) } catch { process.stdout.write("8790") }' 2>/dev/null)
URL="http://localhost:${PORT:-8790}/"
# already running (started twice)? then only open the app
if curl -fs -m 2 "${URL}api/health" >/dev/null 2>&1; then
  if [ "$(uname -s)" = Darwin ]; then open "$URL"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1; fi
  echo "The copilot is already running: app opened ($URL)."; exit 0
fi
( sleep 3; if [ "$(uname -s)" = Darwin ]; then open "$URL"; elif command -v xdg-open >/dev/null 2>&1; then xdg-open "$URL" >/dev/null 2>&1; fi ) &
echo "Zibo Copilot: the app opens in the browser ($URL). Start X-Plane yourself. Ctrl+C or close this window to stop."
trap 'echo; echo "Copilot stopped."; exit 0' INT TERM
while true; do
  "$NODE" src/server.cjs
  echo "Server stopped (code $?): starting again in 3 s (Ctrl+C to quit)."
  sleep 3
done
