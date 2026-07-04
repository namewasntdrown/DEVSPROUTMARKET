#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REQUIRED_NODE_VERSION="${REQUIRED_NODE_VERSION:-20.19.0}"

version_is_supported() {
  local raw_version="${1#v}"
  local major minor patch
  IFS=. read -r major minor patch <<< "$raw_version"
  major="${major:-0}"
  minor="${minor:-0}"
  patch="${patch:-0}"

  if (( major >= 23 )); then
    return 0
  fi

  if (( major == 22 )); then
    (( minor > 12 || (minor == 12 && patch >= 0) ))
    return
  fi

  if (( major == 20 )); then
    (( minor > 19 || (minor == 19 && patch >= 0) ))
    return
  fi

  return 1
}

candidate_is_supported() {
  local candidate="$1"

  if [[ ! -x "$candidate" ]]; then
    return 1
  fi

  local version
  version="$("$candidate" -v 2>/dev/null || true)"
  [[ -n "$version" ]] || return 1
  version_is_supported "$version"
}

resolve_supported_node() {
  if [[ -n "${NODE_BIN:-}" ]] && candidate_is_supported "$NODE_BIN"; then
    printf '%s\n' "$NODE_BIN"
    return 0
  fi

  local candidate=""

  if candidate="$(command -v node 2>/dev/null || true)" && [[ -n "$candidate" ]] && candidate_is_supported "$candidate"; then
    printf '%s\n' "$candidate"
    return 0
  fi

  local nvm_dir="${NVM_DIR:-$HOME/.nvm}"
  local nvm_sh="${nvm_dir}/nvm.sh"

  if [[ -s "$nvm_sh" ]]; then
    set +u
    # shellcheck disable=SC1090
    . "$nvm_sh"
    set -u

    if candidate="$(nvm which "$REQUIRED_NODE_VERSION" 2>/dev/null || true)" && [[ -n "$candidate" ]] && candidate_is_supported "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  fi

  local volta_candidate="$HOME/.volta/bin/node"
  if candidate_is_supported "$volta_candidate"; then
    printf '%s\n' "$volta_candidate"
    return 0
  fi

  local fnm_candidate="$HOME/.local/share/fnm/node-versions/v${REQUIRED_NODE_VERSION}/installation/bin/node"
  if candidate_is_supported "$fnm_candidate"; then
    printf '%s\n' "$fnm_candidate"
    return 0
  fi

  for candidate in /usr/local/bin/node /usr/bin/node; do
    if candidate_is_supported "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  return 1
}

print_missing_runtime_error() {
  local current_node="missing"

  if command -v node >/dev/null 2>&1; then
    current_node="$(node -v 2>/dev/null || echo "broken")"
  fi

  cat >&2 <<EOF
No supported Node.js runtime was found.
Required: >=20.19.0 on Node 20, or >=22.12.0 on Node 22+.
Current system node: ${current_node}

Install one of:
  nvm install ${REQUIRED_NODE_VERSION}
  volta install node@${REQUIRED_NODE_VERSION}

You can also export NODE_BIN=/absolute/path/to/node before running this command.
EOF
}

main() {
  if [[ $# -eq 0 ]]; then
    echo "Usage: $0 <node-args...>" >&2
    exit 1
  fi

  local node_bin=""
  if ! node_bin="$(resolve_supported_node)"; then
    print_missing_runtime_error
    exit 1
  fi

  cd "$PROJECT_ROOT"
  exec "$node_bin" "$@"
}

main "$@"
