export function getPlatform(): string {
  if (typeof window !== 'undefined' && window.you?.platform) {
    return window.you.platform;
  }
  if (typeof navigator !== 'undefined') {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes('mac')) return 'darwin';
    if (ua.includes('win')) return 'win32';
    return 'linux';
  }
  return 'darwin';
}

export const PLATFORM = getPlatform();
export const IS_MAC = PLATFORM === 'darwin';
export const IS_WIN = PLATFORM === 'win32';
export const IS_LINUX = !IS_MAC && !IS_WIN;

export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl+';
export const FILE_MANAGER_NAME = IS_MAC ? 'Finder' : IS_WIN ? 'Explorer' : 'File Manager';
export const TRAY_NAME = IS_MAC ? 'macOS menu bar' : IS_WIN ? 'Windows system tray' : 'system tray';
export const NOTIFICATION_CENTER_NAME = IS_MAC
  ? 'macOS Notification Center'
  : IS_WIN
  ? 'Windows Action Center'
  : 'desktop notifications';
export const OS_FRIENDLY_NAME = IS_MAC ? 'macOS' : IS_WIN ? 'Windows' : 'Linux';
