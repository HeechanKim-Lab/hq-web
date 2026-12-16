#!/bin/bash
# Stops the HQ background app and removes it from login items.
LABEL="com.github.hq-web"
launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo "HQ app stopped and removed from login. (Remove the Dock icon by dragging it out.)"
