#!/bin/bash
# xcodegen.sh <folder>: creates the Xcode project from its project.yml.
# Takes the finished program from the release page: Homebrew has none for the Intel Mac and compiles it for nine minutes.
set -euo pipefail
VERSION=2.49.1
SUM=85a9fc411a8d0c1679093b9cd56f6cc4d6b360758eb8a0819cc730e10730f63b
TOOL="$RUNNER_TEMP/xcodegen"
curl -sSfL --retry 3 --max-time 120 -o "$TOOL.zip" "https://github.com/yonaskolb/XcodeGen/releases/download/$VERSION/xcodegen.zip"
echo "$SUM  $TOOL.zip" | shasum -a 256 -c -
unzip -qo "$TOOL.zip" -d "$RUNNER_TEMP"
cd "$1"
"$TOOL/bin/xcodegen" generate
