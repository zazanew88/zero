// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::{self, File};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
#[cfg(not(debug_assertions))]
use std::io::Read;
use std::net::TcpStream;
use std::path::{Path, PathBuf};
#[cfg(not(debug_assertions))]
use std::process::{Command, Stdio};
#[cfg(target_os = "windows")]
use std::process::Command as SystemCommand;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::Emitter;
use tauri::Manager;

#[derive(Serialize, Deserialize, Debug, Clone, Default)]
struct HermesWatcherState {
    updated_at: String,
    source: String,
    active_log_file: Option<String>,
    last_event: String,
    whatsapp_status: Option<String>,
    telegram_status: Option<String>,
    gateway_status: Option<String>,
    handover_detected: bool,
    last_error: Option<String>,
}

#[cfg(not(debug_assertions))]
fn copy_runtime_item(source: &Path, destination: &Path) -> Result<(), String> {
    if source.is_dir() {
        fs::create_dir_all(destination).map_err(|err| err.to_string())?;
        for entry in fs::read_dir(source).map_err(|err| err.to_string())? {
            let entry = entry.map_err(|err| err.to_string())?;
            copy_runtime_item(&entry.path(), &destination.join(entry.file_name()))?;
        }
    } else {
        if let Some(parent) = destination.parent() {
            fs::create_dir_all(parent).map_err(|err| err.to_string())?;
        }
        fs::copy(source, destination).map_err(|err| err.to_string())?;
    }
    Ok(())
}

#[cfg(not(debug_assertions))]
fn backend_health_check(address: &str) -> bool {
    let Ok(socket_address) = address.parse() else {
        return false;
    };
    let Ok(mut stream) = TcpStream::connect_timeout(&socket_address, Duration::from_millis(300)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
    if stream
        .write_all(b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
        .is_err()
    {
        return false;
    }
    let mut response = String::new();
    stream.read_to_string(&mut response).is_ok()
        && response.starts_with("HTTP/1.1 200")
        && response.contains("\"service\":\"ZERO OS\"")
}

#[cfg(not(debug_assertions))]
fn start_desktop_backend(app: &tauri::App) -> Result<(), String> {
    let resource_dir = app.path().resource_dir().map_err(|err| err.to_string())?;
    let source_dir = resource_dir.join("desktop-runtime");
    let app_data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
    let runtime_dir = app_data_dir.join("desktop-runtime");

    let source_version = source_dir.join("runtime.version");
    let runtime_version = runtime_dir.join("runtime.version");
    let needs_update = fs::read_to_string(&source_version).map_err(|err| err.to_string())?
        != fs::read_to_string(&runtime_version).unwrap_or_default();
    if needs_update {
        fs::create_dir_all(&runtime_dir).map_err(|err| err.to_string())?;
        for item in ["server.cjs", "package.json", "dist", "public", "scripts", "voice"] {
            copy_runtime_item(&source_dir.join(item), &runtime_dir.join(item))?;
        }
        fs::copy(source_version, runtime_version).map_err(|err| err.to_string())?;
    }

    let node_name = if cfg!(windows) { "node.exe" } else { "node" };
    let source_node = source_dir.join(node_name);
    let node_binary = runtime_dir.join(node_name);
    if !source_node.is_file() {
        return Err(format!("Bundled Node.js runtime was not found: {}", source_node.display()));
    }
    if needs_update || !node_binary.is_file() {
        fs::copy(&source_node, &node_binary).map_err(|err| err.to_string())?;
    }
    let server_entry = runtime_dir.join("server.cjs");
    if !server_entry.is_file() {
        return Err(format!("Bundled ZERO backend was not found: {}", server_entry.display()));
    }

    let address = "127.0.0.1:3000";
    if backend_health_check(address) {
        return Ok(());
    }
    if TcpStream::connect_timeout(
        &address.parse().map_err(|err: std::net::AddrParseError| err.to_string())?,
        Duration::from_millis(150),
    )
    .is_ok() {
        return Err("ZERO backend could not start because 127.0.0.1:3000 is already in use.".into());
    }

    let log_file = fs::File::create(runtime_dir.join("backend.log")).map_err(|err| err.to_string())?;
    let error_log = log_file.try_clone().map_err(|err| err.to_string())?;
    let mut command = Command::new(node_binary);
    command
        .arg(server_entry)
        .current_dir(&runtime_dir)
        .env("NODE_ENV", "production")
        .env("ZERO_DESKTOP", "1")
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(error_log));
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x00000008);
    }
    let _child = command
        .spawn()
        .map_err(|err| format!("Failed to launch ZERO backend: {err}"))?;

    for _ in 0..100 {
        if backend_health_check(address) { return Ok(()); }
        thread::sleep(Duration::from_millis(100));
    }
    Err(format!(
        "ZERO backend did not become ready within 10 seconds; see {}",
        runtime_dir.join("backend.log").display()
    ))
}

fn iso_8601_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let mut days = (secs / 86400) as i64;
    let rem_secs = (secs % 86400) as u32;
    let hours = rem_secs / 3600;
    let minutes = (rem_secs % 3600) / 60;
    let seconds = rem_secs % 60;

    let mut year = 1970i64;
    loop {
        let leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
        let days_in_year = if leap { 366 } else { 365 };
        if days >= days_in_year {
            days -= days_in_year;
            year += 1;
        } else {
            break;
        }
    }
    let leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let month_days = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    let mut month = 1;
    for &md in &month_days {
        if days >= md as i64 {
            days -= md as i64;
            month += 1;
        } else {
            break;
        }
    }
    let day = days + 1;
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
        year, month, day, hours, minutes, seconds
    )
}

fn get_user_home() -> Option<PathBuf> {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        if !profile.trim().is_empty() {
            return Some(PathBuf::from(profile));
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return Some(PathBuf::from(home));
        }
    }
    None
}

fn find_active_hermes_log() -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Some(home) = get_user_home() {
        let hermes_dir = home.join(".hermes");
        candidates.push(hermes_dir.join("logs").join("gateway.log"));
        candidates.push(hermes_dir.join("logs").join("hermes.log"));
        candidates.push(hermes_dir.join("hermes.log"));
        candidates.push(hermes_dir.join("gateway.log"));
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join(".zero_data").join("hermes_piggyback.log"));
    }

    for path in candidates {
        if path.is_file() {
            return Some(path);
        }
    }
    None
}

fn post_local_sync(status: &HermesWatcherState) -> bool {
    let body = match serde_json::to_string(status) {
        Ok(b) => b,
        Err(_) => return false,
    };

    let mut stream = match TcpStream::connect("127.0.0.1:3000") {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));
    let _ = stream.set_read_timeout(Some(Duration::from_millis(800)));

    let req = format!(
        "POST /api/hermes/watcher/sync HTTP/1.1\r\n\
         Host: 127.0.0.1:3000\r\n\
         Content-Type: application/json\r\n\
         Content-Length: {}\r\n\
         User-Agent: ZERO-Tauri-Watcher/1.0\r\n\
         Connection: close\r\n\
         \r\n\
         {}",
        body.len(),
        body
    );

    if stream.write_all(req.as_bytes()).is_err() {
        return false;
    }

    let mut reader = BufReader::new(stream);
    let mut status_line = String::new();
    if reader.read_line(&mut status_line).is_ok() && status_line.contains(" 200 ") {
        return true;
    }
    false
}

fn sync_to_disk_atomic(status: &HermesWatcherState) {
    let zero_data_dir = Path::new(".zero_data");
    if fs::create_dir_all(zero_data_dir).is_err() {
        return;
    }

    // 1. Atomic write to .zero_data/hermes_watcher.json
    let watcher_file = zero_data_dir.join("hermes_watcher.json");
    let watcher_tmp = zero_data_dir.join("hermes_watcher.json.tmp");
    if let Ok(json_str) = serde_json::to_string_pretty(status) {
        if let Ok(mut f) = File::create(&watcher_tmp) {
            if f.write_all(json_str.as_bytes()).is_ok() {
                let _ = fs::rename(&watcher_tmp, &watcher_file);
            }
        }
    }

    // 2. Safe atomic update to .zero_data/zero_store.json
    let store_file = zero_data_dir.join("zero_store.json");
    let store_tmp = zero_data_dir.join("zero_store.json.tmp_watcher");
    if store_file.is_file() {
        if let Ok(store_content) = fs::read_to_string(&store_file) {
            if let Ok(mut store_val) = serde_json::from_str::<Value>(&store_content) {
                if let Some(obj) = store_val.as_object_mut() {
                    if let Some(bridge) = obj.get_mut("hermesBridge").and_then(|v| v.as_object_mut()) {
                        bridge.insert("lastHeartbeatAt".to_string(), json!(status.updated_at));
                        bridge.insert("lastEventSummary".to_string(), json!(status.last_event));
                        if let Some(ref err) = status.last_error {
                            bridge.insert("lastError".to_string(), json!(err));
                        }
                    }
                }
                if let Ok(updated_str) = serde_json::to_string_pretty(&store_val) {
                    if let Ok(mut f) = File::create(&store_tmp) {
                        if f.write_all(updated_str.as_bytes()).is_ok() {
                            let _ = fs::rename(&store_tmp, &store_file);
                        }
                    }
                }
            }
        }
    }
}

fn start_hermes_log_watcher() {
    thread::spawn(move || {
        let mut current_file: Option<PathBuf> = None;
        let mut offset: u64 = 0;
        let mut last_sync_time = SystemTime::now();

        let mut watcher_state = HermesWatcherState {
            updated_at: iso_8601_now(),
            source: "tauri_rust_watcher".to_string(),
            active_log_file: None,
            last_event: "Watcher aktif menunggu log Hermes".to_string(),
            whatsapp_status: None,
            telegram_status: None,
            gateway_status: None,
            handover_detected: false,
            last_error: None,
        };

        loop {
            thread::sleep(Duration::from_millis(1500));

            let log_path = match find_active_hermes_log() {
                Some(p) => p,
                None => {
                    if let Ok(elapsed) = last_sync_time.elapsed() {
                        if elapsed >= Duration::from_secs(20) {
                            watcher_state.updated_at = iso_8601_now();
                            watcher_state.active_log_file = None;
                            watcher_state.last_event = "Menunggu log daemon Hermes (~/.hermes/logs)".to_string();
                            if !post_local_sync(&watcher_state) {
                                sync_to_disk_atomic(&watcher_state);
                            }
                            last_sync_time = SystemTime::now();
                        }
                    }
                    continue;
                }
            };

            let file_changed = match &current_file {
                Some(prev) => prev != &log_path,
                None => true,
            };

            if file_changed {
                current_file = Some(log_path.clone());
                offset = 0;
            }

            let meta = match fs::metadata(&log_path) {
                Ok(m) => m,
                Err(_) => continue,
            };

            let file_len = meta.len();
            if file_len < offset {
                offset = 0;
            }

            if file_len > offset {
                let mut file = match File::open(&log_path) {
                    Ok(f) => f,
                    Err(_) => continue,
                };

                if file.seek(SeekFrom::Start(offset)).is_ok() {
                    let reader = BufReader::new(file);
                    let mut lines_processed = 0;
                    let mut last_line_summary = String::new();

                    for line_result in reader.lines() {
                        let line = match line_result {
                            Ok(l) => l,
                            Err(_) => break,
                        };
                        offset += (line.len() + 1) as u64;
                        lines_processed += 1;

                        let lower = line.to_lowercase();
                        if lower.contains("whatsapp") {
                            if lower.contains("connected") || lower.contains("active") || lower.contains("logged in") {
                                watcher_state.whatsapp_status = Some("Online (Baileys Handover Siap)".to_string());
                                watcher_state.handover_detected = true;
                            } else if lower.contains("qr") {
                                watcher_state.whatsapp_status = Some("Menunggu scan QR".to_string());
                            } else if lower.contains("disconnected") || lower.contains("logout") {
                                watcher_state.whatsapp_status = Some("Terputus".to_string());
                            }
                        }

                        if lower.contains("telegram") {
                            if lower.contains("polling") || lower.contains("started") || lower.contains("connected") {
                                watcher_state.telegram_status = Some("Polling Aktif".to_string());
                            } else if lower.contains("error") {
                                watcher_state.telegram_status = Some("Error Polling".to_string());
                            }
                        }

                        if lower.contains("gateway") {
                            if lower.contains("startup") || lower.contains("listening") || lower.contains("started") {
                                watcher_state.gateway_status = Some("Gateway Aktif 24/7".to_string());
                            }
                        }

                        if lower.contains("delegate_to_zero") || lower.contains("zero_channel_send") {
                            watcher_state.handover_detected = true;
                            watcher_state.last_event = "Handover tugas Hermes -> ZERO OS berhasil".to_string();
                        }

                        if lower.contains("error") || lower.contains("exception") {
                            watcher_state.last_error = Some(line.chars().take(120).collect());
                        }

                        last_line_summary = line.chars().take(120).collect();
                    }

                    if lines_processed > 0 {
                        watcher_state.updated_at = iso_8601_now();
                        watcher_state.active_log_file = Some(log_path.to_string_lossy().to_string());
                        if !last_line_summary.is_empty() {
                            watcher_state.last_event = format!(
                                "Hermes Log [{} baris baru]: {}",
                                lines_processed, last_line_summary
                            );
                        }
                        if !post_local_sync(&watcher_state) {
                            sync_to_disk_atomic(&watcher_state);
                        }
                        last_sync_time = SystemTime::now();
                    }
                }
            } else {
                if let Ok(elapsed) = last_sync_time.elapsed() {
                    if elapsed >= Duration::from_secs(20) {
                        watcher_state.updated_at = iso_8601_now();
                        watcher_state.active_log_file = Some(log_path.to_string_lossy().to_string());
                        if !post_local_sync(&watcher_state) {
                            sync_to_disk_atomic(&watcher_state);
                        }
                        last_sync_time = SystemTime::now();
                    }
                }
            }
        }
    });
}

#[tauri::command]
fn toggle_overlay_mode(window: tauri::WebviewWindow, overlay_only: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(overlay_only)
        .map_err(|err| err.to_string())?;
    window
        .set_always_on_top(overlay_only)
        .map_err(|err| err.to_string())?;
    window
        .emit("zero://toggle-overlay", json!({ "overlay_only": overlay_only }))
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
fn summon_zero_avatar(window: tauri::WebviewWindow) -> Result<(), String> {
    let _ = window.set_focus();
    let _ = window.emit("zero://summon-avatar", json!({ "timestamp": iso_8601_now() }));
    Ok(())
}

#[tauri::command]
fn get_core_api_token(app: tauri::AppHandle) -> Result<String, String> {
    let token_path = app
        .path()
        .app_data_dir()
        .map_err(|err| err.to_string())?
        .join("desktop-runtime")
        .join(".zero_data")
        .join("core_api_token");
    if !token_path.is_file() {
        return Ok(String::new());
    }
    fs::read_to_string(token_path)
        .map(|token| token.trim().to_string())
        .map_err(|err| format!("Failed to read ZERO Core API token: {err}"))
}

#[tauri::command]
fn manage_zero_core_startup(app: tauri::AppHandle, action: String) -> Result<String, String> {
    if !matches!(
        action.as_str(),
        "Install" | "Uninstall" | "InstallVoiceWake" | "UninstallVoiceWake"
    ) {
        return Err("Unsupported ZERO startup task action.".into());
    }

    #[cfg(target_os = "windows")]
    {
        let app_data_dir = app.path().app_data_dir().map_err(|err| err.to_string())?;
        let runtime_dir = app_data_dir.join("desktop-runtime");
        let data_dir = runtime_dir.join(".zero_data");
        let script_path = runtime_dir.join("scripts").join("manage_zero_core_task.ps1");
        let desktop_executable = std::env::current_exe().map_err(|err| err.to_string())?;
        if !script_path.is_file() {
            return Err(format!("ZERO Core task manager script is missing: {}", script_path.display()));
        }

        fn quote_ps(value: &str) -> String {
            value.replace('\'', "''")
        }
        let elevated_script = format!(
            "$argsLine = '-NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File \"{}\" -Action {} -RuntimeDir \"{}\" -DataDir \"{}\" -DesktopExecutable \"{}\"'; $p = Start-Process -FilePath '{}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' -ArgumentList $argsLine -Verb RunAs -Wait -PassThru; exit $p.ExitCode",
            quote_ps(&script_path.to_string_lossy()),
            action,
            quote_ps(&runtime_dir.to_string_lossy()),
            quote_ps(&data_dir.to_string_lossy()),
            quote_ps(&desktop_executable.to_string_lossy()),
            quote_ps(&std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()))
        );
        let powershell_path = Path::new(&std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into()))
            .join("System32")
            .join("WindowsPowerShell")
            .join("v1.0")
            .join("powershell.exe");
        let status = SystemCommand::new(powershell_path)
            .args(["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", &elevated_script])
            .status()
            .map_err(|err| format!("Could not launch elevated Task Scheduler setup: {err}"))?;
        if !status.success() {
            return Err(format!("ZERO Core startup task operation failed with status {status}."));
        }
        return Ok(match action.as_str() {
            "Install" => "ZERO Core task installed for SYSTEM at Windows boot.".into(),
            "Uninstall" => "ZERO Core boot task removed.".into(),
            "InstallVoiceWake" => "ZERO hidden logon startup and local voice wake listener enabled.".into(),
            _ => "ZERO voice wake listener disabled and its logon task removed.".into(),
        });
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        Err("ZERO Core startup task management is supported on Windows only.".into())
    }
}

#[tauri::command]
fn show_zero_window(app: tauri::AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "ZERO main window is unavailable.".to_string())?;
    window.show().map_err(|err| err.to_string())?;
    window.unminimize().map_err(|err| err.to_string())?;
    window.set_focus().map_err(|err| err.to_string())
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            toggle_overlay_mode,
            summon_zero_avatar,
            get_core_api_token,
            manage_zero_core_startup,
            show_zero_window
        ])
        .setup(|_app| {
            #[cfg(not(debug_assertions))]
            {
                start_desktop_backend(_app)?;
            }

            // Start non-blocking 24/7 background log watcher thread
            start_hermes_log_watcher();

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while running ZERO tauri application");
    app.run(|_handle, _event| {});
}
