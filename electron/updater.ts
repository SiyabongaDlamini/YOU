import type { UpdateCheckResult } from '../shared/types';

const GITHUB_OWNER = 'SiyabongaDlamini';
const GITHUB_REPO = 'YOU';
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

interface GitHubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GitHubReleasePayload {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubReleaseAsset[];
}

export function normalizeSemver(version: string): [number, number, number] {
  const cleaned = version.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

export function compareSemver(a: string, b: string): number {
  const va = normalizeSemver(a);
  const vb = normalizeSemver(b);
  for (let i = 0; i < 3; i++) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

export function selectPlatformAsset(
  assets: GitHubReleaseAsset[],
  platform: NodeJS.Platform,
  arch: string
): { downloadUrl: string; fileName: string } | null {
  const valid = assets.filter(
    (a): a is { name: string; browser_download_url: string } =>
      typeof a.name === 'string' &&
      typeof a.browser_download_url === 'string' &&
      !a.name.endsWith('.blockmap') &&
      !a.name.endsWith('.yml')
  );

  const pick = (pred: (name: string) => boolean) => {
    const found = valid.find((a) => pred(a.name.toLowerCase()));
    return found ? { downloadUrl: found.browser_download_url, fileName: found.name } : null;
  };

  if (platform === 'darwin') {
    if (arch === 'arm64') {
      return (
        pick((n) => n.endsWith('.dmg') && n.includes('arm64')) ??
        pick((n) => n.endsWith('.dmg'))
      );
    }
    return (
      pick((n) => n.endsWith('.dmg') && !n.includes('arm64')) ??
      pick((n) => n.endsWith('.dmg'))
    );
  }

  if (platform === 'win32') {
    return pick((n) => n.endsWith('.exe')) ?? pick((n) => n.endsWith('.msi'));
  }

  if (platform === 'linux') {
    return (
      pick((n) => n.endsWith('.appimage')) ??
      pick((n) => n.endsWith('.deb'))
    );
  }

  return null;
}

export async function checkForAppUpdates(
  currentVersion: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch
): Promise<UpdateCheckResult> {
  const checkedAt = new Date().toISOString();
  const cleanCurrent = currentVersion.trim().replace(/^v/i, '') || '0.0.0';

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const resp = await fetch(RELEASES_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `YOU-Desktop/${cleanCurrent}`,
      },
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (!resp.ok) {
      if (resp.status === 403 || resp.status === 429) {
        return {
          status: 'error',
          currentVersion: cleanCurrent,
          latestVersion: cleanCurrent,
          releaseName: '',
          releaseNotes: '',
          releaseUrl: RELEASES_PAGE_URL,
          downloadUrl: RELEASES_PAGE_URL,
          downloadFileName: '',
          publishedAt: '',
          checkedAt,
          error: 'GitHub rate limit reached. Open Releases to check manually.',
        };
      }
      throw new Error(`GitHub returned HTTP ${resp.status}`);
    }

    const data = (await resp.json()) as GitHubReleasePayload;
    const latestTag = (data.tag_name || '').trim();
    const latestVersion = latestTag.replace(/^v/i, '') || cleanCurrent;
    const releaseUrl = data.html_url || RELEASES_PAGE_URL;
    const asset = selectPlatformAsset(Array.isArray(data.assets) ? data.assets : [], platform, arch);
    const isNewer = compareSemver(latestVersion, cleanCurrent) > 0;

    return {
      status: isNewer ? 'update-available' : 'up-to-date',
      currentVersion: cleanCurrent,
      latestVersion,
      releaseName: data.name || `YOU v${latestVersion}`,
      releaseNotes: (data.body || '').trim(),
      releaseUrl,
      downloadUrl: asset?.downloadUrl || releaseUrl,
      downloadFileName: asset?.fileName || '',
      publishedAt: data.published_at || '',
      checkedAt,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Update check timed out (check your internet connection).'
        : err instanceof Error
        ? err.message
        : 'Could not reach GitHub Releases.';
    return {
      status: 'error',
      currentVersion: cleanCurrent,
      latestVersion: cleanCurrent,
      releaseName: '',
      releaseNotes: '',
      releaseUrl: RELEASES_PAGE_URL,
      downloadUrl: RELEASES_PAGE_URL,
      downloadFileName: '',
      publishedAt: '',
      checkedAt,
      error: message,
    };
  }
}
