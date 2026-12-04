#!/usr/bin/env bash
# Checks and installs Akamai Functions (Spin) prerequisites for one language on macOS or Linux.
# `check` is read-only. `install` runs only the steps the user approved with --steps.
# SC2329: check_*/plan_* are called by constructed names. SC2016: plan commands are literal on purpose.
# shellcheck disable=SC2329,SC2016
set -u
set -f

SPIN_MIN=4.0.0
AKA_MIN=0.7.6
NODE_MIN=22.0.0
GO_MIN=1.25.5
PYTHON_MIN=3.10.0

usage() {
  cat <<'EOF'
Usage:
  prereqs.sh check   <language> [--aka] [--wizer]
  prereqs.sh install <language> --steps <step[,step...]>

Languages: js, ts, rust, go, python
Steps:     spin, aka, node, rust, rust-target, wizer, go, python, templates

check    Reports each prerequisite and prints the install plan with exact commands.
         Changes nothing. --aka also checks the aka plugin (needed for spin aka commands).
         --wizer (rust only) also checks the wizer CLI and the wasm32-wasip1 target, for
         references/patterns/build-time-data.md. Enabled automatically when the project's
         spin.toml or build.sh mentions wizer.
         Exit 0 when nothing is missing, 1 when steps are needed, 2 on usage error.
install  Runs only the listed steps that are still needed, then re-checks them.
         Never uses sudo. Steps the plan marks MANUAL must be run by the user.
         Steps marked SHELL need a PATH command run in the caller's shell.
         Exit 0 when every listed step is satisfied, 1 otherwise.

Windows is not supported; follow references/setup.md manually.
EOF
}

die_usage() {
  printf 'error: %s\n\n' "$1" >&2
  usage >&2
  exit 2
}

have() { command -v "$1" >/dev/null 2>&1; }

# macOS /usr/bin stubs for git and python3 open an install dialog when the Command Line Tools are missing.
usable() {
  have "$1" || return 1
  case "$(command -v "$1")" in
    /usr/bin/git|/usr/bin/python3) [ "$(uname -s)" != Darwin ] || xcode-select -p >/dev/null 2>&1 ;;
  esac
}

macos_stub() { have "$1" && ! usable "$1"; }

# True when version $1 >= version $2 (numeric dot-separated comparison).
version_ge() {
  awk -v a="$1" -v b="$2" 'BEGIN {
    n = split(a, x, "."); m = split(b, y, "."); if (m > n) n = m
    for (i = 1; i <= n; i++) {
      if (x[i] + 0 > y[i] + 0) exit 0
      if (x[i] + 0 < y[i] + 0) exit 1
    }
    exit 0
  }'
}

in_list() {
  case ",$2," in *",$1,"*) return 0 ;; esac
  return 1
}

brew_has() { have brew && brew list --formula "$1" >/dev/null 2>&1; }

# True when path $1 is empty (nothing shadows Homebrew) or inside the Homebrew prefix.
brew_owns() {
  [ -z "$1" ] && return 0
  case "$1" in "$(brew --prefix)"/*) return 0 ;; esac
  return 1
}

# Prints the Homebrew command for a formula, or a MANUAL line when Homebrew cannot safely fix it.
brew_plan() {
  local formula=$1 cmd=$2 hint=$3 path
  path=$(command -v "$cmd" 2>/dev/null || true)
  if brew_has "$formula" && brew_owns "$path"; then
    echo "brew upgrade $formula"
  elif ! have brew; then
    echo "MANUAL: $hint"
  elif brew_has "$formula"; then
    echo "MANUAL: $cmd at $path comes before Homebrew's $formula on PATH. Put $(brew --prefix)/bin earlier on PATH or remove $path, then rerun check."
  elif [ -z "$path" ] || [ "${path#/usr/bin/}" != "$path" ]; then
    echo "brew install $formula"
  else
    echo "MANUAL: $cmd at $path was not installed by Homebrew; upgrade it with the tool that installed it. $hint"
  fi
}

rust_targets() {
  echo wasm32-wasip2
  # Read from the caller's working directory, which should be the project directory.
  if [ "$WITH_WIZER" = 1 ] || { [ -f spin.toml ] && grep -Eq '^[^#]*wasm32-wasip1' spin.toml; }; then
    echo wasm32-wasip1
  fi
}

# True when the project in the caller's working directory snapshots data with wizer.
project_uses_wizer() {
  grep -Eqs '^[^#]*wizer' spin.toml build.sh
}

# Each check_* sets ST (ok, missing, outdated, not-on-path) and DETAIL.

check_spin() {
  local v
  if ! have spin && [ -x "$HOME/.local/bin/spin" ]; then
    ST=not-on-path; DETAIL="$HOME/.local/bin/spin exists but is not on PATH"; return
  fi
  if ! have spin; then ST=missing; DETAIL="spin not found; need >= $SPIN_MIN"; return; fi
  v=$(spin --version </dev/null 2>/dev/null | awk 'NR == 1 { print $2 }')
  if [ -n "$v" ] && version_ge "$v" "$SPIN_MIN"; then
    ST=ok; DETAIL="spin $v ($(command -v spin))"
  else
    ST=outdated; DETAIL="spin ${v:-unknown} at $(command -v spin); need >= $SPIN_MIN"
  fi
}

check_aka() {
  local v
  if ! have spin; then ST=missing; DETAIL="requires spin"; return; fi
  v=$(spin plugins list --installed </dev/null 2>/dev/null | awk '$1 == "aka" { print $2; exit }')
  if [ -z "$v" ]; then ST=missing; DETAIL="aka plugin not installed"
  elif version_ge "$v" "$AKA_MIN"; then ST=ok; DETAIL="aka plugin $v"
  else ST=outdated; DETAIL="aka plugin $v; need >= $AKA_MIN"; fi
}

check_node() {
  local v
  if ! have node; then ST=missing; DETAIL="node not found; need >= $NODE_MIN with npm"; return; fi
  v=$(node --version 2>/dev/null); v=${v#v}
  if ! version_ge "$v" "$NODE_MIN"; then
    ST=outdated; DETAIL="node $v at $(command -v node); need >= $NODE_MIN"
  elif ! have npm; then
    ST=missing; DETAIL="node $v found but npm is missing"
  else
    ST=ok; DETAIL="node $v, npm $(npm --version 2>/dev/null)"
  fi
}

check_rust() {
  if ! have rustup && [ -x "$HOME/.cargo/bin/rustup" ]; then
    ST=not-on-path; DETAIL="$HOME/.cargo/bin/rustup exists but is not on PATH"
  elif have rustup; then
    if rustup show active-toolchain >/dev/null 2>&1; then
      ST=ok; DETAIL=$(rustc --version 2>/dev/null)
    elif [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; then
      ST=missing; DETAIL="toolchain pinned by this project's rust-toolchain file is not installed"
    else
      ST=missing; DETAIL="rustup installed but no default toolchain"
    fi
  elif have cargo; then
    ST=missing; DETAIL="cargo at $(command -v cargo) but no rustup; rustup is needed to add Wasm targets"
  else
    ST=missing; DETAIL="rustup not found"
  fi
}

check_rust_target() {
  local installed t missing=""
  if ! have rustup; then ST=missing; DETAIL="requires rustup on PATH"; return; fi
  installed=$(rustup target list --installed 2>/dev/null)
  for t in $(rust_targets); do
    printf '%s\n' "$installed" | grep -qx "$t" || missing="$missing $t"
  done
  if [ -z "$missing" ]; then ST=ok; DETAIL="$(rust_targets | tr '\n' ' ')installed"
  else ST=missing; DETAIL="missing target(s):$missing"; fi
}

check_wizer() {
  if ! have wizer && [ -x "$HOME/.cargo/bin/wizer" ]; then
    ST=not-on-path; DETAIL="$HOME/.cargo/bin/wizer exists but is not on PATH"
  elif have wizer; then
    ST=ok; DETAIL="$(wizer --version 2>/dev/null | head -n 1) ($(command -v wizer))"
  else
    ST=missing; DETAIL="wizer not found"
  fi
}

check_go() {
  local v
  if ! have go; then ST=missing; DETAIL="go not found; need >= $GO_MIN"; return; fi
  v=$(go version 2>/dev/null | awk '{ print $3 }'); v=${v#go}
  if version_ge "$v" "$GO_MIN"; then ST=ok; DETAIL="go $v"
  else ST=outdated; DETAIL="go $v at $(command -v go); need >= $GO_MIN"; fi
}

check_python() {
  local v
  if macos_stub python3; then
    ST=missing; DETAIL="/usr/bin/python3 is a stub until the Command Line Tools are installed; need >= $PYTHON_MIN"; return
  fi
  if ! have python3; then ST=missing; DETAIL="python3 not found; need >= $PYTHON_MIN"; return; fi
  v=$(python3 -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])' 2>/dev/null)
  if ! version_ge "$v" "$PYTHON_MIN"; then
    ST=outdated; DETAIL="python3 $v at $(command -v python3); need >= $PYTHON_MIN"
  elif ! python3 -c 'import venv, ensurepip' >/dev/null 2>&1; then
    ST=missing; DETAIL="python3 $v lacks the venv module"
  else
    ST=ok; DETAIL="python3 $v"
  fi
}

check_templates() {
  if ! have spin; then ST=missing; DETAIL="requires spin"; return; fi
  if spin templates list </dev/null 2>/dev/null | grep -Eq "(^|[^[:alnum:]-])$TEMPLATE([^[:alnum:]-]|$)"; then
    ST=ok; DETAIL="$TEMPLATE installed"
  else
    ST=missing; DETAIL="$TEMPLATE template not installed"
  fi
}

# Each plan_* prints one command per line, or MANUAL/SHELL lines the script cannot run itself.

plan_spin() {
  local path os arch
  path=$(command -v spin 2>/dev/null || true)
  if [ -z "$path" ] && [ -x "$HOME/.local/bin/spin" ]; then
    echo 'SHELL: export PATH="$HOME/.local/bin:$PATH"'
  elif brew_has spinframework/tap/spin && brew_owns "$path"; then
    echo "brew upgrade spinframework/tap/spin"
  elif [ -n "$path" ]; then
    echo "MANUAL: spin at $path is older than $SPIN_MIN and is not Homebrew's. Remove or replace it (see references/setup.md Troubleshooting), then rerun check."
  elif have brew; then
    echo "brew tap spinframework/tap"
    echo "brew install spinframework/tap/spin"
  elif ! have curl || ! have tar; then
    echo "MANUAL: curl and tar are required to download Spin. Install them, then rerun check."
  else
    case "$(uname -s)" in Darwin) os=macos ;; *) os=linux ;; esac
    case "$(uname -m)" in
      x86_64) arch=amd64 ;;
      arm64|aarch64) arch=aarch64 ;;
      *) echo "MANUAL: no Spin release for $(uname -m). See https://spinframework.dev/v4/install"; return ;;
    esac
    if [ "$os" = linux ] && ldd /bin/ls 2>/dev/null | grep -q musl; then os=static-linux; fi
    # Downloads the release binary directly; the upstream install.sh also installs templates and the cloud plugin.
    echo '(d=$(mktemp -d) && cd "$d" && v=$(curl -fsSLI -o /dev/null -w "%{url_effective}" https://github.com/spinframework/spin/releases/latest) && v=${v##*/} && curl -fsSLo spin.tar.gz "https://github.com/spinframework/spin/releases/download/$v/spin-$v-'"$os-$arch"'.tar.gz" && tar xzf spin.tar.gz spin && mkdir -p "$HOME/.local/bin" && mv spin "$HOME/.local/bin/spin"; rc=$?; rm -rf "$d"; exit $rc)'
    echo 'export PATH="$HOME/.local/bin:$PATH"'
  fi
}

plan_aka() {
  echo "spin plugins update"
  check_aka
  if [ "$ST" = outdated ]; then echo "spin plugins upgrade aka --yes"; else echo "spin plugins install aka --yes"; fi
}

plan_node() {
  brew_plan node node "Install Node.js $NODE_MIN or newer with npm from https://nodejs.org/ or your Node version manager."
}

plan_rust() {
  if ! have rustup && [ -x "$HOME/.cargo/bin/rustup" ]; then
    echo 'SHELL: . "$HOME/.cargo/env"'
  elif have rustup && { [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; }; then
    echo "rustup toolchain install"
  elif have rustup; then
    echo "rustup default stable"
  elif have cargo; then
    echo "MANUAL: Rust at $(command -v cargo) was installed without rustup. Install rustup from https://rustup.rs and remove the other Rust install."
  elif ! have curl; then
    echo "MANUAL: curl is required to install rustup. Install curl, then rerun check."
  else
    echo "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y"
    echo '. "$HOME/.cargo/env"'
  fi
}

plan_rust_target() {
  echo "rustup target add $(rust_targets | paste -sd ' ' -)"
}

plan_wizer() {
  if ! have wizer && [ -x "$HOME/.cargo/bin/wizer" ]; then
    echo 'SHELL: . "$HOME/.cargo/env"'
  else
    echo "cargo install wizer --all-features"
  fi
}

plan_go() {
  brew_plan go go "Install Go $GO_MIN or newer from https://go.dev/dl/."
}

plan_python() {
  local v
  if usable python3; then
    v=$(python3 -c 'import sys; print("%d.%d.%d" % sys.version_info[:3])' 2>/dev/null)
    if version_ge "$v" "$PYTHON_MIN"; then
      echo "MANUAL: python3 $v lacks the venv module. Install your distribution's venv package (for example python3-venv)."
      return
    fi
  fi
  brew_plan python python3 "Install Python $PYTHON_MIN or newer from https://www.python.org/downloads/."
}

plan_templates() {
  if macos_stub git; then
    echo "MANUAL: git is required to install templates. Run xcode-select --install, then rerun check."
  elif ! have git; then
    echo "MANUAL: git is required to install templates. Install git, then rerun check."
  else
    echo "spin templates install --git $TEMPLATES_REPO --upgrade"
  fi
}

run_check() {
  local step needed="" auto="" blocked="" dep plan shell=0
  printf 'Akamai Functions prerequisites for %s\n\n' "$APP_LANG"
  for step in $STEPS; do
    "check_${step//-/_}"
    printf '  %-14s %-12s %s\n' "[$ST]" "$step" "$DETAIL"
    [ "$ST" = ok ] || needed="$needed $step"
  done

  if [ -z "$needed" ]; then
    printf '\nAll prerequisites are installed.\n'
    exit 0
  fi

  printf '\nInstall plan (each step needs user approval):\n'
  for step in $needed; do
    case "$step" in
      aka|templates) dep=spin ;;
      rust-target|wizer) dep=rust ;;
      *) dep="" ;;
    esac
    printf '  %s:\n' "$step"
    if [ -n "$dep" ] && in_list "$dep" "$blocked"; then
      printf '    (after %s; rerun check once %s is fixed)\n' "$dep" "$dep"
      blocked="$blocked,$step"
      continue
    fi
    plan=$("plan_${step//-/_}")
    printf '%s\n' "$plan" | sed 's/^/    /'
    case "$plan" in
      *SHELL:*) shell=1; blocked="$blocked,$step" ;;
      *MANUAL:*) blocked="$blocked,$step" ;;
      *) auto="$auto,$step" ;;
    esac
  done
  if [ "$shell" = 1 ]; then
    printf '\nSHELL steps only update PATH: run them in your own shell, then rerun check.\n'
  fi
  if [ -n "$auto" ]; then
    printf '\nTo run approved steps: bash %s install %s --steps %s\n' "$0" "$APP_LANG" "${auto#,}"
  fi
  exit 1
}

run_install() {
  local step plan cmd failed=0 path_cmds=""
  [ -n "${REQ_STEPS//,/}" ] || die_usage "install requires --steps"
  for step in $(printf '%s' "$REQ_STEPS" | tr ',' ' '); do
    in_list "$step" "$ALLOWED_STEPS" || die_usage "step '$step' does not apply to $APP_LANG"
  done

  for step in $(printf '%s' "$ALLOWED_STEPS" | tr ',' ' '); do
    in_list "$step" "$REQ_STEPS" || continue

    case "$step" in
      aka|templates)
        check_spin
        [ "$ST" = ok ] || { echo "[blocked]  $step: requires spin >= $SPIN_MIN ($DETAIL)"; failed=1; continue; } ;;
      rust-target|wizer)
        check_rust
        [ "$ST" = ok ] || { echo "[blocked]  $step: requires rustup with a default toolchain ($DETAIL)"; failed=1; continue; } ;;
    esac

    "check_${step//-/_}"
    if [ "$ST" = ok ]; then echo "[ok]       $step: already satisfied ($DETAIL)"; continue; fi

    plan=$("plan_${step//-/_}")
    case "$plan" in
      *MANUAL:*) echo "[manual]   $step: ${plan#MANUAL: }"; failed=1; continue ;;
      *SHELL:*) echo "[shell]    $step: run in your shell, then rerun check: ${plan#SHELL: }"; failed=1; continue ;;
    esac

    echo "==> $step"
    while IFS= read -r cmd <&3; do
      echo "+ $cmd"
      if ! eval "$cmd" </dev/null; then
        echo "[failed]   $step: command failed: $cmd"
        failed=1
        continue 2
      fi
      case "$cmd" in 'export PATH='*|'. "$HOME/.cargo/env"') path_cmds="$path_cmds  $cmd
" ;; esac
    done 3<<EOF
$plan
EOF
    hash -r

    "check_${step//-/_}"
    if [ "$ST" = ok ]; then
      echo "[ok]       $step: $DETAIL"
    else
      echo "[failed]   $step: still $ST after install ($DETAIL)"
      failed=1
    fi
  done
  if [ -n "$path_cmds" ]; then
    printf '\nPATH changed only inside this script. Run in your shell before rerunning check:\n%s' "$path_cmds"
  fi
  exit "$failed"
}

case "${1:-}" in -h|--help) usage; exit 0 ;; esac
[ $# -ge 2 ] || die_usage "missing arguments"
MODE=$1
APP_LANG=$2
shift 2

WITH_AKA=0
WIZER_FLAG=0
REQ_STEPS=""
STEPS_GIVEN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --aka) WITH_AKA=1 ;;
    --wizer) WIZER_FLAG=1 ;;
    --steps) [ $# -ge 2 ] || die_usage "--steps needs a value"; REQ_STEPS=$(printf '%s' "$2" | tr -d '[:space:]'); STEPS_GIVEN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die_usage "unknown option '$1'" ;;
  esac
  shift
done

case "$APP_LANG" in
  js|javascript) APP_LANG=js; TEMPLATE=http-js; TOOLCHAIN=node; TEMPLATES_REPO=https://github.com/spinframework/spin-js-sdk ;;
  ts|typescript) APP_LANG=ts; TEMPLATE=http-ts; TOOLCHAIN=node; TEMPLATES_REPO=https://github.com/spinframework/spin-js-sdk ;;
  rust|rs) APP_LANG=rust; TEMPLATE=http-rust; TOOLCHAIN="rust rust-target"; TEMPLATES_REPO=https://github.com/spinframework/spin ;;
  go|golang) APP_LANG=go; TEMPLATE=http-go; TOOLCHAIN=go; TEMPLATES_REPO=https://github.com/spinframework/spin ;;
  python|py) APP_LANG=python; TEMPLATE=http-py; TOOLCHAIN=python; TEMPLATES_REPO=https://github.com/spinframework/spin-python-sdk ;;
  *) die_usage "unknown language '$APP_LANG'" ;;
esac

[ "$WIZER_FLAG" = 0 ] || [ "$APP_LANG" = rust ] || die_usage "--wizer applies only to rust; JavaScript and TypeScript builds bundle wizer"
WITH_WIZER=0
if [ "$APP_LANG" = rust ] && { [ "$WIZER_FLAG" = 1 ] || { [ "$MODE" = install ] && in_list wizer "$REQ_STEPS"; } || project_uses_wizer; }; then WITH_WIZER=1; fi

ALLOWED_STEPS=$(printf '%s' "spin aka $TOOLCHAIN" | tr ' ' ',')
if [ "$APP_LANG" = rust ]; then ALLOWED_STEPS="$ALLOWED_STEPS,wizer"; fi
ALLOWED_STEPS="$ALLOWED_STEPS,templates"
if [ "$WITH_WIZER" = 1 ]; then TOOLCHAIN="$TOOLCHAIN wizer"; fi
# Keeps rustup from installing a project-pinned toolchain unless the rust step is approved.
export RUSTUP_AUTO_INSTALL=0

case "$MODE" in
  check)
    [ "$STEPS_GIVEN" = 0 ] || die_usage "--steps applies only to install"
    if [ "$WITH_AKA" = 1 ]; then STEPS="spin aka $TOOLCHAIN templates"; else STEPS="spin $TOOLCHAIN templates"; fi
    run_check
    ;;
  install)
    [ "$WITH_AKA" = 0 ] || die_usage "--aka applies only to check; list aka in --steps instead"
    [ "$WIZER_FLAG" = 0 ] || die_usage "--wizer applies only to check; list wizer in --steps instead"
    run_install
    ;;
  *) die_usage "unknown mode '$MODE'" ;;
esac
