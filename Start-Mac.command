#!/bin/sh
# Double-click in Finder to start the Zibo Copilot on a Mac.
# The first time macOS may refuse to open it: right-click (or Control-click) this file, Open, then Open again.
exec sh "$(dirname "$0")/scripts/unix/start.sh"
