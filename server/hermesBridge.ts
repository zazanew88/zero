import fs from 'fs';
import os from 'os';
import path from 'path';
import { HermesBridgeConfig } from './store';

export interface LocalHermesInspection {
  hermesHomeExists: boolean;
  hermesHomePath: string;
  hasEnvFile: boolean;
  hasConfigYaml: boolean;
  hasWhatsAppSession: boolean;
  envFlags: {
    apiServerEnabled: boolean;
    webhookEnabled: boolean;
    telegramConfigured: boolean;
    whatsappConfigured: boolean;
  };
  hookInstalled: boolean;
  pluginInstalled: boolean;
  watcherState?: {
    active: boolean;
    source?: string;
    updatedAt?: string;
    lastEvent?: string;
    activeLogFile?: string;
    whatsappStatus?: string;
    telegramStatus?: string;
    gatewayStatus?: string;
    lastError?: string;
  };
}

function getHermesPaths() {
  const hermesHome = path.resolve(os.homedir(), '.hermes');
  const hookDir = path.resolve(hermesHome, 'hooks', 'zero-piggyback');
  const pluginDir = path.resolve(hermesHome, 'plugins', 'zero-bridge');

  if (
    !hookDir.startsWith(hermesHome + path.sep) ||
    !pluginDir.startsWith(hermesHome + path.sep)
  ) {
    throw new Error('Invalid Hermes directory boundary.');
  }

  return { hermesHome, hookDir, pluginDir };
}

export function inspectLocalHermesInstall(): LocalHermesInspection {
  const { hermesHome, hookDir, pluginDir } = getHermesPaths();
  const hermesHomeExists = fs.existsSync(hermesHome);
  const envPath = path.join(hermesHome, '.env');
  const configPath = path.join(hermesHome, 'config.yaml');
  const waSessionDir = path.join(hermesHome, 'platforms', 'whatsapp', 'session');
  const waAltDir = path.join(hermesHome, 'platforms', 'whatsapp');

  const hasEnvFile = fs.existsSync(envPath);
  const hasConfigYaml = fs.existsSync(configPath);
  const hasWhatsAppSession = fs.existsSync(waSessionDir) || fs.existsSync(waAltDir);

  const envFlags = {
    apiServerEnabled: false,
    webhookEnabled: false,
    telegramConfigured: false,
    whatsappConfigured: false
  };

  if (hasEnvFile) {
    try {
      const rawEnv = fs.readFileSync(envPath, 'utf8');
      for (const line of rawEnv.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        if (!val) continue;
        if (key === 'API_SERVER_ENABLED' && /^(true|1|yes)$/i.test(val)) envFlags.apiServerEnabled = true;
        if (key === 'WEBHOOK_ENABLED' && /^(true|1|yes)$/i.test(val)) envFlags.webhookEnabled = true;
        if (key === 'TELEGRAM_BOT_TOKEN') envFlags.telegramConfigured = true;
        if (key.startsWith('WHATSAPP_')) envFlags.whatsappConfigured = true;
      }
    } catch {
      // Ignore unreadable ~/.hermes/.env
    }
  }

  let watcherState: LocalHermesInspection['watcherState'] = undefined;
  try {
    const watcherJsonPath = path.resolve(process.cwd(), '.zero_data', 'hermes_watcher.json');
    if (fs.existsSync(watcherJsonPath)) {
      const parsed = JSON.parse(fs.readFileSync(watcherJsonPath, 'utf8'));
      watcherState = {
        active: true,
        source: parsed.source,
        updatedAt: parsed.updated_at,
        lastEvent: parsed.last_event,
        activeLogFile: parsed.active_log_file,
        whatsappStatus: parsed.whatsapp_status,
        telegramStatus: parsed.telegram_status,
        gatewayStatus: parsed.gateway_status,
        lastError: parsed.last_error
      };
    }
  } catch {
    // Ignore unreadable watcher json
  }

  return {
    hermesHomeExists,
    hermesHomePath: hermesHome,
    hasEnvFile,
    hasConfigYaml,
    hasWhatsAppSession,
    envFlags,
    hookInstalled:
      fs.existsSync(path.join(hookDir, 'HOOK.yaml')) &&
      fs.existsSync(path.join(hookDir, 'handler.py')),
    pluginInstalled:
      fs.existsSync(path.join(pluginDir, 'plugin.yaml')) &&
      fs.existsSync(path.join(pluginDir, '__init__.py')),
    watcherState
  };
}

export function findActiveHermesLogPath(): string | null {
  const home = os.homedir();
  const hermesDir = path.join(home, '.hermes');
  const candidates = [
    path.join(hermesDir, 'logs', 'gateway.log'),
    path.join(hermesDir, 'logs', 'hermes.log'),
    path.join(hermesDir, 'hermes.log'),
    path.join(hermesDir, 'gateway.log'),
    path.join(process.cwd(), '.zero_data', 'hermes_piggyback.log')
  ];

  for (const c of candidates) {
    if (fs.existsSync(c)) {
      try {
        if (fs.statSync(c).isFile()) return c;
      } catch {}
    }
  }
  return null;
}

export function startHermesLogWatcherNode(params: {
  onSync: (status: {
    source: string;
    activeLogFile?: string;
    lastEvent: string;
    whatsappStatus?: string;
    telegramStatus?: string;
    gatewayStatus?: string;
    lastError?: string;
  }) => void;
  intervalMs?: number;
}) {
  let currentFile: string | null = null;
  let offset = 0;
  let lastSync = 0;
  const interval = params.intervalMs || 3000;

  const timer = setInterval(() => {
    try {
      const activeLog = findActiveHermesLogPath();
      const now = Date.now();
      if (!activeLog) {
        if (now - lastSync >= 20000) {
          params.onSync({
            source: 'node_companion_watcher',
            lastEvent: 'Menunggu log daemon Hermes (~/.hermes/logs)'
          });
          lastSync = now;
        }
        return;
      }

      if (currentFile !== activeLog) {
        currentFile = activeLog;
        offset = 0;
      }

      const stat = fs.statSync(activeLog);
      if (stat.size < offset) {
        offset = 0;
      }

      if (stat.size > offset) {
        const stream = fs.createReadStream(activeLog, {
          start: offset,
          end: stat.size,
          encoding: 'utf8'
        });

        let chunk = '';
        stream.on('data', (d) => { chunk += d; });
        stream.on('end', () => {
          offset = stat.size;
          const lines = chunk.split(/\r?\n/).filter(Boolean);
          if (lines.length > 0) {
            let lastEvent = '';
            let whatsappStatus: string | undefined;
            let telegramStatus: string | undefined;
            let gatewayStatus: string | undefined;
            let lastError: string | undefined;

            for (const line of lines) {
              const lower = line.toLowerCase();
              if (lower.includes('whatsapp')) {
                if (lower.includes('connected') || lower.includes('active') || lower.includes('logged in')) {
                  whatsappStatus = 'Online (Baileys Handover Siap)';
                } else if (lower.includes('qr')) {
                  whatsappStatus = 'Menunggu scan QR';
                }
              }
              if (lower.includes('telegram')) {
                if (lower.includes('polling') || lower.includes('started') || lower.includes('connected')) {
                  telegramStatus = 'Polling Aktif';
                }
              }
              if (lower.includes('gateway')) {
                if (lower.includes('startup') || lower.includes('listening') || lower.includes('started')) {
                  gatewayStatus = 'Gateway Aktif 24/7';
                }
              }
              if (lower.includes('error') || lower.includes('exception')) {
                lastError = line.slice(0, 120);
              }
              lastEvent = line.slice(0, 120);
            }

            params.onSync({
              source: 'node_companion_watcher',
              activeLogFile: activeLog,
              lastEvent: `Hermes Log [${lines.length} baris]: ${lastEvent}`,
              whatsappStatus,
              telegramStatus,
              gatewayStatus,
              lastError
            });
            lastSync = now;
          }
        });
      } else if (now - lastSync >= 20000) {
        params.onSync({
          source: 'node_companion_watcher',
          activeLogFile: activeLog,
          lastEvent: 'Hermes log watcher siaga (tidak ada baris baru)'
        });
        lastSync = now;
      }
    } catch {
      // Graceful ignore
    }
  }, interval);

  return () => clearInterval(timer);
}

export function buildHermesPiggybackFiles(params: {
  zeroUrl: string;
  zeroDir: string;
  config: HermesBridgeConfig;
  includeActualSecret: boolean;
}) {
  const { zeroUrl, zeroDir, config, includeActualSecret } = params;
  const secretValue = includeActualSecret ? config.bridgeSecret : '<ISI_DARI_TOMBOL_ROTATE_SECRET>';

  const hookYaml = `name: "zero-piggyback"
description: "Auto-start ZERO OS alongside Hermes Gateway (24/7 lifecycle piggyback) and relay gateway activity"
events:
  - "gateway:startup"
  - "agent:end"
`;

  const handlerPy = `"""ZERO OS Piggyback Hook for NousResearch Hermes Gateway.
Automatically keeps ZERO OS running alongside hermes gateway and mirrors gateway events.
"""

import json
import logging
import os
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request

logger = logging.getLogger("hermes.hooks.zero_piggyback")

CONFIG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bridge_config.json")
_BOOT_LOCK = threading.Lock()


def _load_cfg():
    try:
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception as exc:
        logger.warning("ZERO bridge_config.json unreadable: %s", exc)
        return {}


def _http_json(url, method="GET", payload=None, secret="", timeout=3.0):
    headers = {"User-Agent": "Hermes-ZERO-Piggyback/1.0"}
    data = None
    if secret:
        headers["X-Zero-Bridge-Secret"] = secret
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="ignore")
        return resp.status, json.loads(raw) if raw else {}


def _is_zero_alive(zero_url):
    try:
        status, data = _http_json(f"{zero_url.rstrip('/')}/api/health", timeout=2.0)
        return status == 200 and data.get("status") == "ok"
    except Exception:
        return False


def _ensure_zero_running(cfg):
    zero_url = cfg.get("zeroUrl", "http://127.0.0.1:3000").rstrip("/")
    zero_dir = cfg.get("zeroDir", "")
    secret = cfg.get("bridgeSecret", "")

    if _is_zero_alive(zero_url):
        try:
            _http_json(
                f"{zero_url}/api/hermes/bridge/heartbeat",
                method="POST",
                payload={"event": "gateway:startup", "detail": "ZERO OS already active"},
                secret=secret,
                timeout=3.0,
            )
        except Exception:
            pass
        return

    if not cfg.get("autoStartZeroOnGatewayBoot", True):
        return

    if not zero_dir or not os.path.isdir(zero_dir):
        logger.warning("ZERO project folder not found (%s); skipping auto-start.", zero_dir)
        return

    with _BOOT_LOCK:
        if _is_zero_alive(zero_url):
            return

        dist_index = os.path.join(zero_dir, "dist", "index.html")
        npm_bin = shutil.which("npm.cmd") if os.name == "nt" else shutil.which("npm")
        npx_bin = shutil.which("npx.cmd") if os.name == "nt" else shutil.which("npx")

        if os.path.isfile(dist_index) and npm_bin:
            cmd = [npm_bin, "start"]
        elif npx_bin:
            cmd = [npx_bin, "tsx", "server.ts"]
        elif npm_bin:
            cmd = [npm_bin, "run", "dev"]
        else:
            logger.error("Neither npm nor npx found in PATH to boot ZERO OS.")
            return

        log_dir = os.path.join(zero_dir, ".zero_data")
        os.makedirs(log_dir, exist_ok=True)
        log_file = open(os.path.join(log_dir, "hermes_piggyback.log"), "a", encoding="utf-8")

        popen_kwargs = {
            "cwd": zero_dir,
            "stdout": log_file,
            "stderr": log_file,
            "stdin": subprocess.DEVNULL,
        }
        if os.name == "nt":
            creation_flags = getattr(subprocess, "DETACHED_PROCESS", 0x00000008) | getattr(
                subprocess, "CREATE_NO_WINDOW", 0x08000000
            )
            popen_kwargs["creationflags"] = creation_flags
        else:
            popen_kwargs["start_new_session"] = True

        try:
            subprocess.Popen(cmd, **popen_kwargs)
            logger.info("Started ZERO OS piggyback process from %s", zero_dir)
        except Exception as exc:
            logger.error("Failed to launch ZERO OS: %s", exc)
            return

        for _ in range(16):
            time.sleep(0.5)
            if _is_zero_alive(zero_url):
                try:
                    _http_json(
                        f"{zero_url}/api/hermes/bridge/heartbeat",
                        method="POST",
                        payload={"event": "gateway:startup", "detail": "ZERO OS booted by Hermes Hook"},
                        secret=secret,
                        timeout=3.0,
                    )
                except Exception:
                    pass
                break


def handle(event_type: str, context: dict):
    cfg = _load_cfg()
    if not cfg:
        return

    zero_url = cfg.get("zeroUrl", "http://127.0.0.1:3000").rstrip("/")
    secret = cfg.get("bridgeSecret", "")

    if event_type == "gateway:startup":
        threading.Thread(target=_ensure_zero_running, args=(cfg,), daemon=True).start()
        return

    if event_type == "agent:end" and cfg.get("mirrorGatewayTurns", True):
        platform = str((context or {}).get("platform", "hermes"))
        peer_id = str((context or {}).get("chat_id") or (context or {}).get("user_id") or "hermes-user")
        response_text = str((context or {}).get("response", ""))[:1200]
        model = str((context or {}).get("model", "hermes"))

        def _send_telemetry():
            try:
                _http_json(
                    f"{zero_url}/api/hermes/bridge/telemetry",
                    method="POST",
                    payload={
                        "platform": platform,
                        "peerId": peer_id,
                        "response": response_text,
                        "model": model,
                    },
                    secret=secret,
                    timeout=3.0,
                )
            except Exception:
                pass

        threading.Thread(target=_send_telemetry, daemon=True).start()
`;

  const bridgeConfigJson = JSON.stringify(
    {
      zeroUrl,
      zeroDir,
      bridgeSecret: secretValue,
      autoStartZeroOnGatewayBoot: config.autoStartZeroOnGatewayBoot,
      mirrorGatewayTurns: config.mirrorGatewayTurns,
      commandPrefix: config.commandPrefix
    },
    null,
    2
  );

  const pluginYaml = `name: zero-bridge
version: "1.0"
description: Delegate tasks and multi-session Telegram/WhatsApp dispatches from Hermes Agent to ZERO OS.
provides_tools:
  - delegate_to_zero
  - zero_channel_send
provides_hooks:
  - post_tool_call
`;

  const pluginInitPy = `"""ZERO OS Bridge Plugin for NousResearch Hermes Agent."""

import json
import os
import urllib.error
import urllib.request

HOOK_CFG_PATH = os.path.expanduser("~/.hermes/hooks/zero-piggyback/bridge_config.json")


def _load_bridge_cfg():
    cfg = {
        "zeroUrl": os.environ.get("ZERO_BRIDGE_URL", "http://127.0.0.1:3000"),
        "bridgeSecret": os.environ.get("ZERO_BRIDGE_SECRET", ""),
    }
    try:
        if os.path.isfile(HOOK_CFG_PATH):
            with open(HOOK_CFG_PATH, "r", encoding="utf-8") as f:
                disk_cfg = json.load(f)
                if disk_cfg.get("zeroUrl"):
                    cfg["zeroUrl"] = disk_cfg["zeroUrl"]
                if disk_cfg.get("bridgeSecret"):
                    cfg["bridgeSecret"] = disk_cfg["bridgeSecret"]
    except Exception:
        pass
    return cfg


def _post_zero(path, payload):
    cfg = _load_bridge_cfg()
    url = f"{cfg['zeroUrl'].rstrip('/')}{path}"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-Zero-Bridge-Secret": cfg.get("bridgeSecret", ""),
            "User-Agent": "Hermes-ZERO-Plugin/1.0",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def register(ctx):
    delegate_schema = {
        "name": "delegate_to_zero",
        "description": (
            "Send a prompt or task from Hermes (WhatsApp/Telegram/Discord/CLI) to ZERO OS "
            "for multi-agent orchestration, local workspace execution, or multi-session handling."
        ),
        "parameters": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string", "description": "Task or message to execute in ZERO OS"},
                "platform": {"type": "string", "description": "Origin platform (whatsapp, telegram, discord, cli)"},
                "peerId": {"type": "string", "description": "Sender ID or phone number"},
                "peerName": {"type": "string", "description": "Sender display name"},
            },
            "required": ["prompt"],
        },
    }

    def handle_delegate(args, context=None):
        try:
            res = _post_zero(
                "/api/hermes/bridge/inbound",
                {
                    "prompt": args.get("prompt", ""),
                    "platform": args.get("platform", "hermes"),
                    "peerId": args.get("peerId", "hermes-peer"),
                    "peerName": args.get("peerName", "Hermes Relay"),
                },
            )
            return json.dumps(res, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"handled": False, "error": str(exc)})

    dispatch_schema = {
        "name": "zero_channel_send",
        "description": "Dispatch a message through any configured ZERO OS Multi-Session Telegram or WhatsApp bot.",
        "parameters": {
            "type": "object",
            "properties": {
                "channel": {"type": "string", "enum": ["telegram", "whatsapp"]},
                "targetId": {"type": "string", "description": "Telegram Chat ID or WhatsApp E.164 phone number"},
                "message": {"type": "string", "description": "Message body"},
                "sessionId": {"type": "string", "description": "Optional ZERO session ID"},
            },
            "required": ["channel", "targetId", "message"],
        },
    }

    def handle_dispatch(args, context=None):
        try:
            res = _post_zero("/api/hermes/bridge/dispatch", args)
            return json.dumps(res, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"success": False, "error": str(exc)})

    ctx.register_tool(
        name="delegate_to_zero",
        toolset="zero_bridge_toolset",
        schema=delegate_schema,
        handler=handle_delegate,
    )
    ctx.register_tool(
        name="zero_channel_send",
        toolset="zero_bridge_toolset",
        schema=dispatch_schema,
        handler=handle_dispatch,
    )
`;

  return {
    hookYaml,
    handlerPy,
    bridgeConfigJson,
    pluginYaml,
    pluginInitPy
  };
}

export function installHermesPiggybackLocally(params: {
  zeroUrl: string;
  zeroDir: string;
  config: HermesBridgeConfig;
}): LocalHermesInspection {
  const { hookDir, pluginDir } = getHermesPaths();
  const files = buildHermesPiggybackFiles({
    zeroUrl: params.zeroUrl,
    zeroDir: params.zeroDir,
    config: params.config,
    includeActualSecret: true
  });

  fs.mkdirSync(hookDir, { recursive: true, mode: 0o700 });
  fs.mkdirSync(pluginDir, { recursive: true, mode: 0o700 });

  fs.writeFileSync(path.join(hookDir, 'HOOK.yaml'), files.hookYaml, 'utf8');
  fs.writeFileSync(path.join(hookDir, 'handler.py'), files.handlerPy, 'utf8');
  fs.writeFileSync(path.join(hookDir, 'bridge_config.json'), files.bridgeConfigJson, {
    encoding: 'utf8',
    mode: 0o600
  });

  fs.writeFileSync(path.join(pluginDir, 'plugin.yaml'), files.pluginYaml, 'utf8');
  fs.writeFileSync(path.join(pluginDir, '__init__.py'), files.pluginInitPy, 'utf8');

  return inspectLocalHermesInstall();
}

export function uninstallHermesPiggybackLocally(): LocalHermesInspection {
  const { hookDir, pluginDir } = getHermesPaths();
  if (fs.existsSync(hookDir)) {
    fs.rmSync(hookDir, { recursive: true, force: true });
  }
  if (fs.existsSync(pluginDir)) {
    fs.rmSync(pluginDir, { recursive: true, force: true });
  }
  return inspectLocalHermesInstall();
}
