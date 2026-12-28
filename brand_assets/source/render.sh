#!/bin/bash
# Usage: ./render.sh all final   (or e.g. mascot-happy; leave out "final" for a quick draft)
# Renders land in this folder. Uses Blender 5.3 on Windows, called from WSL.
BLENDER="${BLENDER:-/mnt/c/Program Files/Blender Foundation/Blender 5.3/blender.exe}"
cd "$(dirname "$0")" && "$BLENDER" -b --factory-startup --python-exit-code 1 -P "$(wslpath -w "$PWD/make.py")" -- "$@"
