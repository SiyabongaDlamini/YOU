#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SDK_PATH="$(xcrun --show-sdk-path)"
MODE="${1:-host}"

APPEX_DIR="$ROOT_DIR/build/YOUWidgets.appex"
rm -rf "$APPEX_DIR"
mkdir -p "$APPEX_DIR/Contents/MacOS" "$APPEX_DIR/Contents/Resources"

cp "$ROOT_DIR/native/YOUWidgets/Info.plist" "$APPEX_DIR/Contents/Info.plist"
printf "XPC!????" > "$APPEX_DIR/Contents/PkgInfo"

COMMON_FLAGS=(
  -O
  -parse-as-library
  -application-extension
  -sdk "$SDK_PATH"
  -framework WidgetKit
  -framework SwiftUI
  -framework Foundation
  -framework AppKit
  -Xlinker -e -Xlinker _NSExtensionMain
  -module-cache-path /tmp/you-swift-cache
)

if [ "$MODE" = "universal" ]; then
  echo "Compiling universal (arm64 + x86_64) YOUWidgets.appex..."
  swiftc "${COMMON_FLAGS[@]}" -target arm64-apple-macosx14.0 "$ROOT_DIR/native/YOUWidgets/YOUWidgets.swift" -o "$APPEX_DIR/Contents/MacOS/YOUWidgets-arm64"
  swiftc "${COMMON_FLAGS[@]}" -target x86_64-apple-macosx14.0 "$ROOT_DIR/native/YOUWidgets/YOUWidgets.swift" -o "$APPEX_DIR/Contents/MacOS/YOUWidgets-x64"
  lipo -create "$APPEX_DIR/Contents/MacOS/YOUWidgets-arm64" "$APPEX_DIR/Contents/MacOS/YOUWidgets-x64" -output "$APPEX_DIR/Contents/MacOS/YOUWidgets"
  rm -f "$APPEX_DIR/Contents/MacOS/YOUWidgets-arm64" "$APPEX_DIR/Contents/MacOS/YOUWidgets-x64"

  echo "Compiling universal you-widget-reload..."
  swiftc -O -target arm64-apple-macosx14.0 -sdk "$SDK_PATH" -framework WidgetKit -framework Foundation -module-cache-path /tmp/you-swift-cache "$ROOT_DIR/native/you-widget-reload.swift" -o "$ROOT_DIR/build/you-widget-reload-arm64"
  swiftc -O -target x86_64-apple-macosx14.0 -sdk "$SDK_PATH" -framework WidgetKit -framework Foundation -module-cache-path /tmp/you-swift-cache "$ROOT_DIR/native/you-widget-reload.swift" -o "$ROOT_DIR/build/you-widget-reload-x64"
  lipo -create "$ROOT_DIR/build/you-widget-reload-arm64" "$ROOT_DIR/build/you-widget-reload-x64" -output "$ROOT_DIR/build/you-widget-reload"
  rm -f "$ROOT_DIR/build/you-widget-reload-arm64" "$ROOT_DIR/build/you-widget-reload-x64"
else
  ARCH="$(uname -m)"
  echo "Compiling $ARCH YOUWidgets.appex..."
  swiftc "${COMMON_FLAGS[@]}" -target "${ARCH}-apple-macosx14.0" "$ROOT_DIR/native/YOUWidgets/YOUWidgets.swift" -o "$APPEX_DIR/Contents/MacOS/YOUWidgets"
  echo "Compiling $ARCH you-widget-reload..."
  swiftc -O -target "${ARCH}-apple-macosx14.0" -sdk "$SDK_PATH" -framework WidgetKit -framework Foundation -module-cache-path /tmp/you-swift-cache "$ROOT_DIR/native/you-widget-reload.swift" -o "$ROOT_DIR/build/you-widget-reload"
fi

chmod +x "$APPEX_DIR/Contents/MacOS/YOUWidgets" "$ROOT_DIR/build/you-widget-reload"

echo "Signing YOUWidgets.appex (ad-hoc with sandbox entitlement)..."
codesign --force --sign - --entitlements "$ROOT_DIR/native/YOUWidgets/YOUWidgets.entitlements" "$APPEX_DIR"

echo "Done! Built $APPEX_DIR"
