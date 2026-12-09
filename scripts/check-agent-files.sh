#!/usr/bin/env bash
# Fail when a vendor-specific agent file or folder is tracked. The repo stays agent agnostic:
# AGENTS.md for instructions, .agents/ for skills and prompts.
set -euo pipefail

pattern='(^|/)(CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules|\.clinerules|\.github/copilot-instructions\.md)$|(^|/)\.(claude|cursor|codex|windsurf|gemini|aider|continue|roo|cline)(/|$)'

found=$(git ls-files | grep -E "$pattern" || true)
if [ -n "$found" ]; then
  echo "Vendor-specific agent files are tracked. Use AGENTS.md and .agents/ instead:" >&2
  echo "$found" >&2
  exit 1
fi
[ -f AGENTS.md ] || { echo "AGENTS.md is missing" >&2; exit 1; }
echo "agent files ok"
