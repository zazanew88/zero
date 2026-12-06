import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

function runPowerShell(script: string, input: string): string {
  const result = spawnSync(
    process.env.SystemRoot
      ? path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'powershell.exe',
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
    {
      input,
      encoding: 'utf8',
      timeout: 10_000,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Windows DPAPI operation failed: ${(result.stderr || '').trim() || `exit ${result.status}`}`);
  }
  return result.stdout.trim();
}

export function protectSecret(plaintext: string): string {
  const input = Buffer.from(plaintext, 'utf8').toString('base64');
  if (process.platform !== 'win32') {
    return `plain-v1:${input}`;
  }
  const output = runPowerShell(
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $p=[Security.Cryptography.ProtectedData]::Protect($b,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine); [Console]::Out.Write([Convert]::ToBase64String($p))",
    input
  );
  if (!output) throw new Error('Windows DPAPI returned an empty protected value.');
  return `dpapi-machine-v1:${output}`;
}

export function unprotectSecret(protectedValue: string): string {
  const separator = protectedValue.indexOf(':');
  if (separator < 0) throw new Error('Protected secret format is invalid.');
  const format = protectedValue.slice(0, separator);
  const payload = protectedValue.slice(separator + 1);
  if (format === 'plain-v1') return Buffer.from(payload, 'base64').toString('utf8');
  if (format !== 'dpapi-machine-v1' || process.platform !== 'win32') {
    throw new Error(`Protected secret format "${format}" cannot be opened on this platform.`);
  }

  const output = runPowerShell(
    "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $p=[Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::LocalMachine); [Console]::Out.Write([Convert]::ToBase64String($p))",
    payload
  );
  return Buffer.from(output, 'base64').toString('utf8');
}

export function readProtectedFile(filePath: string): string | null {
  if (!fs.existsSync(filePath)) return null;
  const contents = fs.readFileSync(filePath, 'utf8').trim();
  return contents ? unprotectSecret(contents) : null;
}

export function writeProtectedFile(filePath: string, plaintext: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp.${process.pid}.${crypto.randomBytes(6).toString('hex')}`;
  try {
    fs.writeFileSync(tempPath, protectSecret(plaintext), { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    try {
      fs.renameSync(tempPath, filePath);
    } catch (error) {
      if (!fs.existsSync(filePath)) throw error;
      const backupPath = `${filePath}.bak.${process.pid}`;
      fs.renameSync(filePath, backupPath);
      try {
        fs.renameSync(tempPath, filePath);
        fs.unlinkSync(backupPath);
      } catch (replaceError) {
        if (!fs.existsSync(filePath) && fs.existsSync(backupPath)) fs.renameSync(backupPath, filePath);
        throw replaceError;
      }
    }
  } finally {
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
  }
}
