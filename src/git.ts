import { statSync } from 'node:fs';

const trustedGitPaths: Partial<Record<NodeJS.Platform, readonly string[]>> = {
  win32: [
    String.raw`C:\Program Files\Git\cmd\git.exe`,
    String.raw`C:\Program Files\Git\bin\git.exe`,
    String.raw`C:\Program Files (x86)\Git\cmd\git.exe`,
    String.raw`C:\Program Files (x86)\Git\bin\git.exe`,
  ],
  linux: ['/usr/bin/git', '/bin/git'],
  darwin: ['/usr/bin/git'],
};

export function resolveGitExecutable(platform: NodeJS.Platform = process.platform): string | undefined {
  for (const path of trustedGitPaths[platform] ?? []) {
    try {
      if (statSync(path).isFile()) return path;
    } catch {}
  }
  return undefined;
}
