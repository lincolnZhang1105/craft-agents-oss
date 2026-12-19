import { statSync } from 'node:fs';
import { win32 } from 'node:path';
import { createBashToolDefinition } from '@earendil-works/pi-coding-agent';

// Pi ignores CLAUDE_CODE_GIT_BASH_PATH. Only forward an existing absolute
// bash.exe so an invalid setting cannot resolve relative to a chat's cwd.
export function selectedBashPath(platform: NodeJS.Platform, value: string | undefined) {
  const path = value?.trim();
  if (platform !== 'win32' || !path || !win32.isAbsolute(path) ||
      win32.basename(path).toLowerCase() !== 'bash.exe') return undefined;
  try {
    return statSync(path).isFile() ? path : undefined;
  } catch {
    return undefined;
  }
}

export function createWorkbenchBashTool(cwd: string) {
  const shellPath = selectedBashPath(process.platform, process.env.CLAUDE_CODE_GIT_BASH_PATH);
  return createBashToolDefinition(cwd, { shellPath });
}
