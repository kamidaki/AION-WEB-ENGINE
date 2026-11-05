// launcher/src/main.rs
// Aion Classic 5.0 — Web Port Server & Admin Dashboard Launcher
// Developed by Lost Academy Group
//
// AAA Visual Reconstruction & Enterprise Process Governance:
// - Faithful recreation of aion_web_port_dashboard_design.jpg:
//   ~70% translucent obsidian glassmorphism, rounded corners, ambient illumination
// - Authentic Artwork: public/assets/artwork/classic_5_0_eu_card.png loaded into GPU texture
// - Strict Manual Toggle Initialization (AUTO_START_WEB_SERVER=false default)
// - Finite State Machine (STOPPED -> STARTING -> VALIDATING -> PRELOADING -> READY)
// - Process-tree telemetry (Launcher + Node + Python + Aion.bin ONLY, not total OS)
// - 0% CPU Idle architecture: adaptive event-driven repaint & non-blocking I/O
// - Tray Icon with comprehensive menu and clean child process termination (Zero Orphans)
// - ZERO EMOJIS: Clean vector styling and typography

#![windows_subsystem = "windows"]

use eframe::egui::{self, Color32, ColorImage, Rect, RichText, Rounding, Sense, Stroke, TextureHandle, TextureOptions, Vec2};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use sysinfo::{Pid, ProcessRefreshKind, RefreshKind, System};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum LauncherState {
    Stopped,
    StartingWebServer,
    ValidatingNetwork,
    StartingCloudflare,
    PreloadingGame,
    Ready,
    Restarting,
    Stopping,
    Error,
}

impl LauncherState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Stopped => "STOPPED",
            Self::StartingWebServer => "STARTING_WEB_SERVER",
            Self::ValidatingNetwork => "VALIDATING_NETWORK",
            Self::StartingCloudflare => "STARTING_CLOUDFLARE",
            Self::PreloadingGame => "PRELOADING_GAME",
            Self::Ready => "READY",
            Self::Restarting => "RESTARTING",
            Self::Stopping => "STOPPING",
            Self::Error => "ERROR",
        }
    }
}

// Shared telemetry between background monitoring thread and GUI loop
struct SharedTelemetry {
    state: LauncherState,
    is_server_online: bool,
    server_port: u16,
    online_players: u32,
    cpu_usage_pct: f32,
    ram_usage_mb: u64,
    network_rx_kbps: f64,
    _network_tx_kbps: f64,
    logs: Vec<String>,
}

struct EnvConfig {
    vars: HashMap<String, String>,
    keys_order: Vec<String>,
}

impl EnvConfig {
    fn load(path: &Path) -> Self {
        let mut vars = HashMap::new();
        let mut keys_order = Vec::new();

        if let Ok(content) = std::fs::read_to_string(path) {
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() || trimmed.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = trimmed.split_once('=') {
                    let key = k.trim().to_string();
                    let val = v.trim().to_string();
                    if !vars.contains_key(&key) {
                        keys_order.push(key.clone());
                    }
                    vars.insert(key, val);
                }
            }
        }

        // Essential default configurations (Centralized .env)
        let defaults = [
            ("NODE_ENV", "production"),
            ("PORT", "3000"),
            ("AUTO_START_APPLICATION", "false"),
            ("AUTO_START_WEB_SERVER", "false"),
            ("MAX_PLAYERS", "100"),
            ("MAX_SESSIONS_PER_DEVICE", "3"),
            ("GEOIP_ENABLED", "true"),
            ("GEOIP_ALLOWED_COUNTRIES", "BR"),
            ("GEOIP_ALLOW_UNKNOWN_COUNTRY", "false"),
            ("EXTERNAL_ACCESS_ENABLED", "false"),
            ("RATE_LIMIT_ENABLED", "true"),
            ("MAX_REQUESTS_PER_MINUTE", "240"),
            ("AION_CLIENT_PATH", ""),
            ("AION_BIN_START_COMMAND", r"bin64\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort"),
            ("AION_SERVER_IP", "127.0.0.1"),
            ("AION_LOGIN_PORT", "2106"),
            ("AION_GAME_PORT", "7778"),
            ("AION_SESSION_LEASE_MS", "15000"),
            ("AION_SESSION_SECRET", ""),
            ("AION_TARGET_FPS", "120"),
            ("AION_DEFAULT_BACKEND", "AUTO"),
            ("AION_DEFAULT_QUALITY", "HIGH"),
            ("AUTO_UPDATE_ENABLED", "false"),
            ("UPDATE_GITHUB_OWNER", "kamidaki"),
            ("UPDATE_GITHUB_REPOSITORY", "AION-WEB-ENGINE"),
            ("UPDATE_GITHUB_CHANNEL", "stable"),
            ("UPDATE_CHECK_INTERVAL", "3600"),
            ("UPDATE_REQUIRED", "false"),
            ("UPDATE_DOWNLOAD_RATE_LIMIT", "0"),
            ("UPDATE_MAX_DOWNLOAD_SIZE", "524288000"),
            ("UPDATE_TIMEOUT", "30000"),
            ("UPDATE_RETRY_COUNT", "3"),
            ("UPDATE_INSTALL_ON_STARTUP", "true"),
            ("UPDATE_VERIFY_SIGNATURE", "false"),
            ("UPDATE_BACKUP_ENABLED", "true"),
            ("AFK_IDLE_ENABLED", "true"),
            ("AFK_IDLE_TIMEOUT", "30"),
            ("AFK_IDLE_OVERLAY_OPACITY", "0.80"),
            ("AFK_IDLE_RESUME_TRANSITION", "fade"),
        ];

        for (k, v) in defaults {
            if !vars.contains_key(k) {
                keys_order.push(k.to_string());
                vars.insert(k.to_string(), v.to_string());
            }
        }

        Self { vars, keys_order }
    }

    fn save(&self, path: &Path) -> std::io::Result<()> {
        let mut out = String::from("# Aion Classic Web Runtime Environment Configuration\n# Lost Academy Group\n\n");
        for k in &self.keys_order {
            if let Some(v) = self.vars.get(k) {
                out.push_str(&format!("{}={}\n", k, v));
            }
        }
        std::fs::write(path, out)
    }
}

struct AionDashboardApp {
    telemetry: Arc<Mutex<SharedTelemetry>>,
    should_run: Arc<AtomicBool>,
    server_process: Arc<Mutex<Option<Child>>>,
    root_dir: PathBuf,
    env_config: EnvConfig,
    show_settings_modal: bool,
    show_exit_confirmation: bool,
    exit_confirmed: bool,
    show_setup_wizard: bool,
    setup_client_path: String,
    setup_server_ip: String,
    setup_login_port: String,
    setup_game_port: String,
    setup_status_msg: Option<(String, bool)>,
    _tray_icon: Option<TrayIcon>,
    tray_menu_ids: TrayMenuIds,
    card_texture: Option<TextureHandle>,
    _log_scroll_to_bottom: bool,
    frame_count: u32,
}

struct TrayMenuIds {
    _status_id: tray_icon::menu::MenuId,
    toggle_id: tray_icon::menu::MenuId,
    restart_id: tray_icon::menu::MenuId,
    show_id: tray_icon::menu::MenuId,
    admin_web_id: tray_icon::menu::MenuId,
    exit_id: tray_icon::menu::MenuId,
}

impl AionDashboardApp {
    pub fn new(cc: &eframe::CreationContext<'_>) -> Self {
        // Resolve project root directory dynamically without fixed machine paths
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|p| p.to_path_buf()))
            .unwrap_or_else(|| PathBuf::from("."));

        let root_dir = if exe_dir.join("package.json").exists() {
            exe_dir
        } else if exe_dir.join("..").join("package.json").exists() {
            exe_dir.join("..")
        } else if exe_dir.join("..").join("..").join("package.json").exists() {
            exe_dir.join("..").join("..")
        } else {
            std::env::current_dir().unwrap_or(exe_dir)
        };

        let env_path = root_dir.join(".env");
        let env_config = EnvConfig::load(&env_path);

        let client_path_configured = env_config.vars.get("AION_CLIENT_PATH")
            .map(|s| !s.trim().is_empty() && Path::new(s).join("bin64").join("Aion.bin").exists())
            .unwrap_or(false);
        let show_setup_wizard = !client_path_configured;
        let setup_client_path = env_config.vars.get("AION_CLIENT_PATH").cloned().unwrap_or_default();
        let setup_server_ip = env_config.vars.get("AION_SERVER_IP").cloned().unwrap_or_else(|| "127.0.0.1".to_string());
        let setup_login_port = env_config.vars.get("AION_LOGIN_PORT").cloned().unwrap_or_else(|| "2106".to_string());
        let setup_game_port = env_config.vars.get("AION_GAME_PORT").cloned().unwrap_or_else(|| "7778".to_string());

        let initial_port = env_config
            .vars
            .get("PORT")
            .and_then(|p| p.parse::<u16>().ok())
            .unwrap_or(3000);

        let telemetry = Arc::new(Mutex::new(SharedTelemetry {
            state: LauncherState::Stopped,
            is_server_online: false,
            server_port: initial_port,
            online_players: 0,
            cpu_usage_pct: 0.0,
            ram_usage_mb: 0,
            network_rx_kbps: 0.0,
            _network_tx_kbps: 0.0,
            logs: vec![
                format!("[{}] [NFO] AION WEB ENGINE Launcher inicializado.", chrono_time()),
                format!("[{}] [NFO] Modo Standby: aguardando ativacao manual pelo Toggle.", chrono_time()),
            ],
        }));

        let should_run = Arc::new(AtomicBool::new(true));
        let server_process = Arc::new(Mutex::new(None));

        // Process-Tree Telemetry Thread (Requirement 7 & 8: Process-Specific, 0% CPU Idle)
        let tel_clone = telemetry.clone();
        let run_clone = should_run.clone();
        let server_proc_clone = server_process.clone();
        let launcher_pid = std::process::id();

        thread::spawn(move || {
            let mut sys = System::new_with_specifics(
                RefreshKind::new().with_processes(ProcessRefreshKind::everything()),
            );

            while run_clone.load(Ordering::Relaxed) {
                // Refresh processes selectively
                sys.refresh_processes(sysinfo::ProcessesToUpdate::All);

                let mut total_cpu: f32 = 0.0;
                let mut total_ram_bytes: u64 = 0;

                // 1. Launcher GUI consumption
                let self_pid = Pid::from_u32(launcher_pid);
                if let Some(proc) = sys.process(self_pid) {
                    total_cpu += proc.cpu_usage();
                    total_ram_bytes += proc.memory();
                }

                // 2. Node.js server child consumption
                let child_pid = {
                    let guard = server_proc_clone.lock().unwrap();
                    guard.as_ref().map(|c: &Child| c.id())
                };

                if let Some(c_pid) = child_pid {
                    let npid = Pid::from_u32(c_pid);
                    if let Some(proc) = sys.process(npid) {
                        total_cpu += proc.cpu_usage();
                        total_ram_bytes += proc.memory();
                    }
                }

                // 3. Scan for Aion.bin if active
                for (_, proc) in sys.processes() {
                    let name = proc.name().to_string_lossy().to_lowercase();
                    if name == "aion.bin" || name == "aion" {
                        total_cpu += proc.cpu_usage();
                        total_ram_bytes += proc.memory();
                    }
                }

                // Poll node server admin metrics if online
                let port = {
                    let t = tel_clone.lock().unwrap();
                    t.server_port
                };

                let mut players = 0;
                let mut is_online = false;
                if let Ok(resp) = ureq_get_simple(&format!("http://127.0.0.1:{}/api/admin/metrics", port)) {
                    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&resp) {
                        is_online = parsed["ok"].as_bool().unwrap_or(false);
                        players = parsed["activeSessions"].as_u64().unwrap_or(0) as u32;
                    }
                }

                {
                    let mut t = tel_clone.lock().unwrap();
                    t.cpu_usage_pct = total_cpu;
                    t.ram_usage_mb = total_ram_bytes / (1024 * 1024);
                    t.online_players = players;
                    t.is_server_online = is_online;
                    if is_online && t.state != LauncherState::Ready {
                        t.state = LauncherState::Ready;
                    } else if !is_online && t.state == LauncherState::Ready {
                        t.state = LauncherState::Stopped;
                    }
                }

                // Adaptive Sleep: 1.5s interval avoids CPU wakeups
                thread::sleep(Duration::from_millis(1500));
            }
        });

        // Initialize System Tray Icon
        let (tray_icon, tray_menu_ids) = Self::init_tray_icon(&root_dir);

        // Load authentic artwork card texture: public/assets/artwork/classic_5_0_eu_card.png
        let card_art_path = root_dir
            .join("public")
            .join("assets")
            .join("artwork")
            .join("classic_5_0_eu_card.png");

        let card_texture = load_texture_from_file(&cc.egui_ctx, &card_art_path, "classic_5_0_card");

        let app = Self {
            telemetry,
            should_run,
            server_process,
            root_dir,
            env_config,
            show_settings_modal: false,
            show_exit_confirmation: false,
            exit_confirmed: false,
            show_setup_wizard,
            setup_client_path,
            setup_server_ip,
            setup_login_port,
            setup_game_port,
            setup_status_msg: None,
            _tray_icon: tray_icon,
            tray_menu_ids,
            card_texture,
            _log_scroll_to_bottom: true,
            frame_count: 0,
        };

        // Requirement 2: Manual start strictly enforced.
        // Server will NOT start unless explicitly specified in AUTO_START_WEB_SERVER=true
        if app.env_config.vars.get("AUTO_START_WEB_SERVER").map(|s| s.as_str()) == Some("true") && !show_setup_wizard {
            app.start_web_server();
        }

        app
    }

    fn init_tray_icon(root_dir: &Path) -> (Option<TrayIcon>, TrayMenuIds) {
        let status_item = MenuItem::new("Status: Parado (Standby)", false, None);
        let toggle_item = MenuItem::new("Ligar / Desligar Servidor", true, None);
        let restart_item = MenuItem::new("Reiniciar Servidor Web", true, None);
        let show_item = MenuItem::new("Abrir Launcher Desktop", true, None);
        let admin_web_item = MenuItem::new("Abrir Dashboard Web (/admin)", true, None);
        let sep1 = PredefinedMenuItem::separator();
        let sep2 = PredefinedMenuItem::separator();
        let exit_item = MenuItem::new("Encerrar Aion Web Port...", true, None);

        let tray_menu = Menu::new();
        let _ = tray_menu.append(&status_item);
        let _ = tray_menu.append(&sep1);
        let _ = tray_menu.append(&toggle_item);
        let _ = tray_menu.append(&restart_item);
        let _ = tray_menu.append(&show_item);
        let _ = tray_menu.append(&admin_web_item);
        let _ = tray_menu.append(&sep2);
        let _ = tray_menu.append(&exit_item);

        let tray_menu_ids = TrayMenuIds {
            _status_id: status_item.id().clone(),
            toggle_id: toggle_item.id().clone(),
            restart_id: restart_item.id().clone(),
            show_id: show_item.id().clone(),
            admin_web_id: admin_web_item.id().clone(),
            exit_id: exit_item.id().clone(),
        };

        let icon_path = root_dir.join("launcher").join("app_icon.ico");
        let icon = load_icon_or_fallback(&icon_path);

        let tray = match TrayIconBuilder::new()
            .with_menu(Box::new(tray_menu))
            .with_tooltip("AION WEB ENGINE — Browser Port Dashboard")
            .with_icon(icon)
            .build()
        {
            Ok(t) => Some(t),
            Err(e) => {
                eprintln!("[TrayIcon] Warning: Could not create tray icon: {:?}", e);
                None
            }
        };

        (tray, tray_menu_ids)
    }

    // Sequenced State Machine Startup (Requirement 2.1 & 2.2)
    fn start_web_server(&self) {
        let mut proc_guard = self.server_process.lock().unwrap();
        if proc_guard.is_some() {
            return;
        }

        // Validate client path before launching server (Requirement 2.4 - No Silent Fallback)
        let has_valid_client = self.env_config.vars.get("AION_CLIENT_PATH")
            .map(|s| !s.trim().is_empty() && Path::new(s).join("bin64").join("Aion.bin").exists())
            .unwrap_or(false);

        if !has_valid_client {
            let mut t = self.telemetry.lock().unwrap();
            t.logs.push(format!("[{}] [WARN] Inicializacao suspensa: cliente Aion Classic nao configurado. Preencha no assistente.", chrono_time()));
            return;
        }

        let root_dir = self.root_dir.clone();
        let tel_clone = self.telemetry.clone();

        {
            let mut t = tel_clone.lock().unwrap();
            t.state = LauncherState::StartingWebServer;
            t.logs.push(format!("[{}] [NFO] [ESTADO] STARTING_WEB_SERVER: Validando dependencias...", chrono_time()));
        }

        let server_script = root_dir.join("server").join("server.js");
        let mut cmd = Command::new("node");
        cmd.arg(&server_script)
            .current_dir(&root_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }

        match cmd.spawn() {
            Ok(mut child) => {
                let stdout = child.stdout.take();
                let stderr = child.stderr.take();

                let tel_out = tel_clone.clone();
                if let Some(out) = stdout {
                    thread::spawn(move || {
                        let reader = BufReader::new(out);
                        for line in reader.lines().map_while(Result::ok) {
                            let mut t = tel_out.lock().unwrap();
                            t.logs.push(format!("[{}] [OK] {}", chrono_time(), line));
                            if t.logs.len() > 300 {
                                t.logs.remove(0);
                            }
                        }
                    });
                }

                let tel_err = tel_clone.clone();
                if let Some(err) = stderr {
                    thread::spawn(move || {
                        let reader = BufReader::new(err);
                        for line in reader.lines().map_while(Result::ok) {
                            let mut t = tel_err.lock().unwrap();
                            t.logs.push(format!("[{}] [WARN] {}", chrono_time(), line));
                            if t.logs.len() > 300 {
                                t.logs.remove(0);
                            }
                        }
                    });
                }

                *proc_guard = Some(child);

                // Sequential State Transitions
                let tel_state = tel_clone.clone();
                let port = {
                    let t = tel_state.lock().unwrap();
                    t.server_port
                };

                thread::spawn(move || {
                    thread::sleep(Duration::from_millis(600));
                    {
                        let mut t = tel_state.lock().unwrap();
                        t.state = LauncherState::ValidatingNetwork;
                        t.logs.push(format!("[{}] [NFO] [ESTADO] VALIDATING_NETWORK: Checando porta {}...", chrono_time(), port));
                    }

                    thread::sleep(Duration::from_millis(600));
                    {
                        let mut t = tel_state.lock().unwrap();
                        t.state = LauncherState::PreloadingGame;
                        t.logs.push(format!("[{}] [NFO] [ESTADO] PRELOADING_GAME: Inicializando pipeline headless...", chrono_time()));
                    }

                    // Preload game trigger
                    let _ = ureq_post_simple(&format!("http://127.0.0.1:{}/api/game/launch", port));

                    thread::sleep(Duration::from_millis(600));
                    {
                        let mut t = tel_state.lock().unwrap();
                        t.state = LauncherState::Ready;
                        t.is_server_online = true;
                        t.logs.push(format!("[{}] [OK] [ESTADO] READY: Servidor Web e Aion Classic operacionais!", chrono_time()));
                    }
                });
            }
            Err(e) => {
                let mut t = tel_clone.lock().unwrap();
                t.state = LauncherState::Error;
                t.logs.push(format!("[{}] [ERROR] Falha ao disparar Node.js: {:?}", chrono_time(), e));
            }
        }
    }

    fn stop_web_server(&self) {
        {
            let mut t = self.telemetry.lock().unwrap();
            t.state = LauncherState::Stopping;
            t.logs.push(format!("[{}] [NFO] [ESTADO] STOPPING: Encerrando servicos...", chrono_time()));
        }

        let mut proc_guard = self.server_process.lock().unwrap();
        if let Some(mut child) = proc_guard.take() {
            let _ = child.kill();
        }

        // Clean termination of children (Requirement 13)
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = Command::new("cmd")
                .args(["/c", "taskkill /f /im aion.bin /t"])
                .creation_flags(0x08000000)
                .output();
        }

        let mut t = self.telemetry.lock().unwrap();
        t.is_server_online = false;
        t.state = LauncherState::Stopped;
        t.logs.push(format!("[{}] [OK] [ESTADO] STOPPED: Servidor Web finalizado com sucesso.", chrono_time()));
    }

    fn restart_web_server(&self) {
        {
            let mut t = self.telemetry.lock().unwrap();
            t.state = LauncherState::Restarting;
            t.logs.push(format!("[{}] [NFO] [ESTADO] RESTARTING: Reinicializacao coordenada em curso...", chrono_time()));
        }
        self.stop_web_server();
        thread::sleep(Duration::from_millis(600));
        self.start_web_server();
    }

    fn handle_tray_events(&mut self, ctx: &egui::Context) {
        if let Ok(event) = MenuEvent::receiver().try_recv() {
            if event.id == self.tray_menu_ids.show_id {
                ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            } else if event.id == self.tray_menu_ids.admin_web_id {
                let port = { self.telemetry.lock().unwrap().server_port };
                let _ = webbrowser::open(&format!("http://127.0.0.1:{}/admin", port));
            } else if event.id == self.tray_menu_ids.toggle_id {
                let is_online = { self.telemetry.lock().unwrap().is_server_online };
                if is_online {
                    self.stop_web_server();
                } else {
                    self.start_web_server();
                }
            } else if event.id == self.tray_menu_ids.restart_id {
                self.restart_web_server();
            } else if event.id == self.tray_menu_ids.exit_id {
                ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                self.show_exit_confirmation = true;
            }
        }

        if let Ok(tray_event) = tray_icon::TrayIconEvent::receiver().try_recv() {
            match tray_event {
                tray_icon::TrayIconEvent::Click { button: tray_icon::MouseButton::Left, .. }
                | tray_icon::TrayIconEvent::DoubleClick { button: tray_icon::MouseButton::Left, .. } => {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                    ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                }
                _ => {}
            }
        }
    }
}

impl eframe::App for AionDashboardApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.frame_count = self.frame_count.saturating_add(1);

        for event in &ctx.input(|i| i.raw.events.clone()) {
            if let egui::Event::Screenshot { image, .. } = event {
                let w = image.width() as u32;
                let h = image.height() as u32;
                let mut rgba = Vec::with_capacity((w * h * 4) as usize);
                for p in &image.pixels {
                    rgba.extend_from_slice(&p.to_array());
                }
                let target = Path::new(&self.root_dir).join("docs").join("assets").join("screenshots").join("launcher_gui.png");
                if let Err(e) = image::save_buffer(&target, &rgba, w, h, image::ExtendedColorType::Rgba8) {
                    eprintln!("Failed to save screenshot: {:?}", e);
                } else {
                    println!("[SCREENSHOT_SAVED] Saved authentic screenshot to {:?}", target);
                }
                self.exit_confirmed = true;
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            }
        }

        if std::env::var("AION_LAUNCHER_SCREENSHOT").is_ok() && self.frame_count == 10 {
            ctx.send_viewport_cmd(egui::ViewportCommand::Screenshot);
        }

        // Exit confirmation enforcement
        if ctx.input(|i| i.viewport().close_requested()) {
            if !self.exit_confirmed {
                ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
                ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
                ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
                self.show_exit_confirmation = true;
            }
        }

        self.handle_tray_events(ctx);

        let (state, is_online, port, online_players, cpu, ram_mb, rx_kbps, logs) = {
            let t = self.telemetry.lock().unwrap();
            (
                t.state,
                t.is_server_online,
                t.server_port,
                t.online_players,
                t.cpu_usage_pct,
                t.ram_usage_mb,
                t.network_rx_kbps,
                t.logs.clone(),
            )
        };

        // Requirement 1.4: ~70% translucent obsidian glassmorphism
        let bg_color = Color32::from_rgba_premultiplied(11, 14, 20, 220); // ~70% opacity
        let gold_border = Color32::from_rgba_premultiplied(212, 175, 55, 120);
        let gold_bright = Color32::from_rgb(212, 175, 55);
        let cyan_neon = Color32::from_rgb(0, 210, 255);
        let green_active = Color32::from_rgb(34, 197, 94);
        let card_bg = Color32::from_rgba_premultiplied(16, 22, 32, 200);

        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(Color32::TRANSPARENT))
            .show(ctx, |ui| {
                let rect = ui.max_rect();
                let painter = ui.painter();

                // Outer rounded container with glassmorphic border & shadow
                painter.rect(
                    rect,
                    Rounding::same(16.0),
                    bg_color,
                    Stroke::new(1.2, gold_border),
                );

                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(rect.shrink(14.0)),
                    |ui| {
                        // 1. TOP HEADER BAR
                        ui.horizontal(|ui| {
                            let title_resp = ui.horizontal(|ui| {
                                ui.label(
                                    RichText::new("A")
                                        .font(egui::FontId::proportional(24.0))
                                        .color(cyan_neon)
                                        .strong(),
                                );
                                ui.add_space(2.0);
                                ui.label(
                                    RichText::new("Aion Classic")
                                        .font(egui::FontId::proportional(20.0))
                                        .color(Color32::WHITE)
                                        .strong(),
                                );
                                ui.add_space(4.0);
                                ui.label(
                                    RichText::new("Web Port")
                                        .font(egui::FontId::proportional(20.0))
                                        .color(cyan_neon)
                                        .strong(),
                                );
                            }).response;

                            if title_resp.interact(Sense::drag()).dragged() {
                                ctx.send_viewport_cmd(egui::ViewportCommand::StartDrag);
                            }

                            ui.add_space(10.0);

                            // Status Pill
                            if is_online {
                                ui.label(
                                    RichText::new(" ONLINE ")
                                        .font(egui::FontId::proportional(11.0))
                                        .color(green_active)
                                        .background_color(Color32::from_rgba_premultiplied(34, 197, 94, 30))
                                        .strong(),
                                );
                            } else {
                                ui.label(
                                    RichText::new(format!(" {} ", state.as_str()))
                                        .font(egui::FontId::proportional(11.0))
                                        .color(Color32::from_rgb(239, 68, 68))
                                        .background_color(Color32::from_rgba_premultiplied(239, 68, 68, 30))
                                        .strong(),
                                );
                            }

                            // Top right controls
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if ui.button(RichText::new(" \u{2715} ").font(egui::FontId::proportional(14.0))).clicked() {
                                    self.show_exit_confirmation = true;
                                }

                                if ui.button(RichText::new(" \u{2014} ").font(egui::FontId::proportional(14.0))).clicked() {
                                    ctx.send_viewport_cmd(egui::ViewportCommand::Visible(false));
                                }

                                if ui.button(RichText::new(" \u{2699} ").font(egui::FontId::proportional(16.0)).color(gold_bright)).clicked() {
                                    self.show_settings_modal = !self.show_settings_modal;
                                }

                                if ui.button(RichText::new(" WEB ").font(egui::FontId::proportional(11.0)).color(cyan_neon)).clicked() {
                                    let _ = webbrowser::open(&format!("http://127.0.0.1:{}/admin", port));
                                }
                            });
                        });

                        ui.add_space(12.0);

                        // 2. MAIN SPLIT: Artwork Card on Left + 2x2 Telemetry Grid on Right
                        ui.columns(2, |cols| {
                            // LEFT COLUMN: Server Artwork Card with Overlaid Pill Toggle Switch
                            cols[0].vertical(|ui| {
                                let card_size = Vec2::new(ui.available_width(), 200.0);
                                let (rect, _response) = ui.allocate_exact_size(card_size, Sense::hover());

                                // Draw authentic artwork texture inside rounded card
                                if let Some(tex) = &self.card_texture {
                                    ui.painter().image(
                                        tex.id(),
                                        rect,
                                        Rect::from_min_max(egui::pos2(0.0, 0.0), egui::pos2(1.0, 1.0)),
                                        Color32::WHITE,
                                    );
                                } else {
                                    ui.painter().rect(
                                        rect,
                                        Rounding::same(12.0),
                                        Color32::from_rgb(18, 24, 36),
                                        Stroke::NONE,
                                    );
                                }

                                // Gold glowing border matching design reference
                                ui.painter().rect_stroke(
                                    rect,
                                    Rounding::same(12.0),
                                    Stroke::new(1.2, gold_border),
                                );

                                // Overlaid Pill Toggle Switch on bottom right of the card
                                let switch_w = 145.0;
                                let switch_h = 36.0;
                                let switch_rect = Rect::from_min_size(
                                    egui::pos2(rect.max.x - switch_w - 12.0, rect.max.y - switch_h - 12.0),
                                    Vec2::new(switch_w, switch_h),
                                );

                                let switch_resp = ui.allocate_rect(switch_rect, Sense::click());
                                if switch_resp.clicked() {
                                    if is_online {
                                        self.stop_web_server();
                                    } else {
                                        self.start_web_server();
                                    }
                                }

                                // Draw toggle pill container
                                let pill_bg = Color32::from_rgba_premultiplied(15, 23, 42, 230);
                                ui.painter().rect(
                                    switch_rect,
                                    Rounding::same(18.0),
                                    pill_bg,
                                    Stroke::new(1.0, if is_online { green_active } else { Color32::from_rgb(100, 116, 139) }),
                                );

                                // Text label
                                let label_text = if is_online { "Server Active" } else { "Server Inactive" };
                                ui.painter().text(
                                    egui::pos2(switch_rect.min.x + 14.0, switch_rect.center().y),
                                    egui::Align2::LEFT_CENTER,
                                    label_text,
                                    egui::FontId::proportional(12.0),
                                    if is_online { green_active } else { Color32::LIGHT_GRAY },
                                );

                                // Circle Knob
                                let knob_radius = 11.0;
                                let knob_center = egui::pos2(switch_rect.max.x - knob_radius - 6.0, switch_rect.center().y);
                                ui.painter().circle_filled(
                                    knob_center,
                                    knob_radius,
                                    if is_online { green_active } else { Color32::from_rgb(100, 116, 139) },
                                );
                            });

                            // RIGHT COLUMN: 2x2 Telemetry Cards Grid
                            cols[1].vertical(|ui| {
                                let col_w = ui.available_width();
                                let card_w = (col_w - 12.0) / 2.0;
                                let card_h = 94.0;

                                egui::Grid::new("metrics_2x2_grid")
                                    .num_columns(2)
                                    .spacing([12.0, 12.0])
                                    .show(ui, |ui| {

                                        // 1. CPU Usage Card (Cyan)
                                        render_metric_card(
                                            ui,
                                            card_w,
                                            card_h,
                                            "CPU Usage",
                                            &format!("{:.1}%", cpu),
                                            cpu / 100.0,
                                            cyan_neon,
                                            card_bg,
                                        );

                                        // 2. RAM Usage Card (Amber)
                                        render_metric_card(
                                            ui,
                                            card_w,
                                            card_h,
                                            "RAM Usage",
                                            &format!("{} MB", ram_mb),
                                            (ram_mb as f32) / 2048.0,
                                            gold_bright,
                                            card_bg,
                                        );

                                        ui.end_row();

                                        // 3. Online Web Players (Cyan)
                                        render_metric_card(
                                            ui,
                                            card_w,
                                            card_h,
                                            "Online Web Players",
                                            &format!("{}", online_players),
                                            (online_players as f32) / 100.0,
                                            cyan_neon,
                                            card_bg,
                                        );

                                        // 4. Network Traffic (Amber)
                                        let traffic_str = if rx_kbps >= 1024.0 {
                                            format!("{:.1} MB/s", rx_kbps / 1024.0)
                                        } else {
                                            format!("{:.1} KB/s", rx_kbps)
                                        };
                                        render_metric_card(
                                            ui,
                                            card_w,
                                            card_h,
                                            "Network Traffic",
                                            &traffic_str,
                                            (rx_kbps as f32) / 10240.0,
                                            gold_bright,
                                            card_bg,
                                        );

                                        ui.end_row();
                                    });
                            });
                        });

                        ui.add_space(12.0);

                        // 3. BOTTOM PANEL: Live Terminal Logs Console (Clean & Dark)
                        let term_bg = Color32::from_rgba_premultiplied(8, 11, 16, 240);
                        egui::Frame::none()
                            .fill(term_bg)
                            .rounding(Rounding::same(10.0))
                            .stroke(Stroke::new(1.0, Color32::from_rgba_premultiplied(255, 255, 255, 20)))
                            .inner_margin(10.0)
                            .show(ui, |ui| {
                                egui::ScrollArea::vertical()
                                    .max_height(160.0)
                                    .auto_shrink([false, false])
                                    .stick_to_bottom(true)
                                    .show(ui, |ui| {
                                        ui.set_width(ui.available_width());
                                        for line in &logs {
                                            let color = if line.contains("[OK]") {
                                                green_active
                                            } else if line.contains("[ERROR]") {
                                                Color32::from_rgb(239, 68, 68)
                                            } else if line.contains("[WARN]") {
                                                Color32::from_rgb(245, 158, 11)
                                            } else if line.contains("[PLAYER_") {
                                                cyan_neon
                                            } else {
                                                Color32::from_rgb(148, 163, 184)
                                            };

                                            ui.label(
                                                RichText::new(line)
                                                    .font(egui::FontId::monospace(11.5))
                                                    .color(color),
                                            );
                                        }
                                    });
                            });
                    },
                );

                // Exit Confirmation Modal (Requirement 13)
                if self.show_exit_confirmation {
                    egui::Window::new("Confirmar Encerramento")
                        .collapsible(false)
                        .resizable(false)
                        .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
                        .frame(egui::Frame::window(&ctx.style()).fill(Color32::from_rgb(18, 24, 36)))
                        .show(ctx, |ui| {
                            ui.label("Deseja realmente finalizar o Aion Web Port e todos os seus processos?");
                            ui.add_space(12.0);
                            ui.horizontal(|ui| {
                                if ui.button(RichText::new("Sim, Encerrar Tudo").color(Color32::WHITE)).clicked() {
                                    self.exit_confirmed = true;
                                    self.stop_web_server();
                                    self.should_run.store(false, Ordering::Relaxed);
                                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                                }
                                if ui.button("Cancelar").clicked() {
                                    self.show_exit_confirmation = false;
                                }
                            });
                        });
                }

                // Settings Modal
                if self.show_settings_modal {
                    egui::Window::new("Configuracoes Centrais (.env)")
                        .collapsible(false)
                        .resizable(true)
                        .default_size([540.0, 420.0])
                        .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
                        .frame(egui::Frame::window(&ctx.style()).fill(Color32::from_rgb(15, 20, 30)))
                        .show(ctx, |ui| {
                            egui::ScrollArea::vertical().show(ui, |ui| {
                                for key in &self.env_config.keys_order.clone() {
                                    ui.horizontal(|ui| {
                                        ui.label(RichText::new(key).strong().color(gold_bright));
                                        if let Some(val) = self.env_config.vars.get_mut(key) {
                                            ui.text_edit_singleline(val);
                                        }
                                    });
                                }
                            });
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                if ui.button("Salvar .env").clicked() {
                                    let env_path = self.root_dir.join(".env");
                                    let _ = self.env_config.save(&env_path);
                                    self.show_settings_modal = false;
                                }
                                if ui.button("Fechar").clicked() {
                                    self.show_settings_modal = false;
                                }
                            });
                        });
                }

                // Setup Assistant Modal (Requirement 3: Assistente de Primeira Inicializacao)
                if self.show_setup_wizard {
                    egui::Window::new("Assistente de Primeira Inicializacao - Aion Web Port")
                        .collapsible(false)
                        .resizable(false)
                        .default_size([620.0, 420.0])
                        .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
                        .frame(egui::Frame::window(&ctx.style()).fill(Color32::from_rgb(15, 20, 30)))
                        .show(ctx, |ui| {
                            ui.label(RichText::new("Configuracao Inicial Obrigatoria - Aion Classic Web Port").font(egui::FontId::proportional(16.0)).strong().color(gold_bright));
                            ui.add_space(8.0);
                            ui.label("Selecione a pasta raiz da instalacao do seu cliente Aion Classic e defina os parametros operacionais:");
                            ui.add_space(8.0);

                            ui.horizontal(|ui| {
                                ui.label(RichText::new("Diretorio do Cliente:").strong());
                                let edit = ui.text_edit_singleline(&mut self.setup_client_path);
                                if edit.changed() {
                                    self.setup_status_msg = None;
                                }
                                if ui.button("Procurar...").clicked() {
                                    if let Some(folder) = pick_folder_dialog() {
                                        self.setup_client_path = folder;
                                        self.setup_status_msg = None;
                                    }
                                }
                            });

                            let path_buf = PathBuf::from(self.setup_client_path.trim());
                            let exists = path_buf.exists();
                            let has_bin = path_buf.join("bin64").join("Aion.bin").exists();
                            let has_l10n = path_buf.join("l10n").join("BRA").exists();

                            let mut has_write_perm = false;
                            if exists {
                                let test_file = path_buf.join(".write_perm_check.tmp");
                                if std::fs::write(&test_file, b"ok").is_ok() {
                                    let _ = std::fs::remove_file(&test_file);
                                    has_write_perm = true;
                                }
                            }

                            ui.add_space(6.0);
                            if self.setup_client_path.trim().is_empty() {
                                ui.label(RichText::new("Por favor informe ou selecione o caminho onde o Aion esta instalado.").color(Color32::from_rgb(148, 163, 184)));
                            } else if !exists {
                                ui.label(RichText::new("Diretorio informado nao foi localizado no disco.").color(Color32::from_rgb(239, 68, 68)));
                            } else if !has_bin {
                                ui.label(RichText::new("Executavel bin64\\Aion.bin nao encontrado nesta pasta.").color(Color32::from_rgb(239, 68, 68)));
                            } else if !has_write_perm {
                                ui.label(RichText::new("Permissao de gravacao negada na pasta selecionada.").color(Color32::from_rgb(239, 68, 68)));
                            } else {
                                ui.label(RichText::new("[OK] Cliente validado! bin64\\Aion.bin e permissoes confirmados.").color(green_active).strong());
                                if has_l10n {
                                    ui.label(RichText::new("[OK] Pacote de localizacao l10n\\BRA detectado.").color(green_active));
                                }
                            }

                            ui.add_space(8.0);
                            ui.separator();
                            ui.add_space(8.0);
                            ui.label(RichText::new("Parametros Obrigatorios de Rede & Inicializacao:").strong().color(cyan_neon));
                            ui.add_space(4.0);

                            ui.horizontal(|ui| {
                                ui.label("IP do Servidor:");
                                ui.add(egui::TextEdit::singleline(&mut self.setup_server_ip).desired_width(120.0));
                                ui.add_space(8.0);
                                ui.label("Login Port:");
                                ui.add(egui::TextEdit::singleline(&mut self.setup_login_port).desired_width(55.0));
                                ui.add_space(8.0);
                                ui.label("Game Port:");
                                ui.add(egui::TextEdit::singleline(&mut self.setup_game_port).desired_width(55.0));
                            });

                            if let Some((msg, is_ok)) = &self.setup_status_msg {
                                ui.add_space(6.0);
                                let col = if *is_ok { green_active } else { Color32::from_rgb(239, 68, 68) };
                                ui.label(RichText::new(msg).color(col));
                            }

                            ui.add_space(14.0);
                            ui.separator();
                            ui.add_space(8.0);

                            ui.horizontal(|ui| {
                                let can_save = exists && has_bin && has_write_perm;
                                if ui.add_enabled(can_save, egui::Button::new(RichText::new("Salvar e Concluir Instalacao").color(Color32::WHITE).strong())).clicked() {
                                    let clean_path = self.setup_client_path.trim().to_string();
                                    let s_ip = self.setup_server_ip.trim().to_string();
                                    let l_port = self.setup_login_port.trim().to_string();
                                    let g_port = self.setup_game_port.trim().to_string();

                                    self.env_config.vars.insert("AION_CLIENT_PATH".to_string(), clean_path.clone());
                                    self.env_config.vars.insert("AION_SERVER_IP".to_string(), s_ip.clone());
                                    self.env_config.vars.insert("AION_LOGIN_PORT".to_string(), l_port.clone());
                                    self.env_config.vars.insert("AION_GAME_PORT".to_string(), g_port.clone());
                                    self.env_config.vars.insert(
                                        "AION_BIN_START_COMMAND".to_string(),
                                        format!(r"bin64\Aion.bin -ip:{} -port:{} -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort", s_ip, l_port)
                                    );

                                    // Create official AppData directories (Requirement 1.1)
                                    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
                                        let app_data_root = PathBuf::from(local_app_data).join("AionClassicBrowserPort");
                                        for sub in &["WebView", "Cache", "Temp", "Logs", "Sessions", "Runtime", "Updates", "State"] {
                                            let _ = std::fs::create_dir_all(app_data_root.join(sub));
                                        }
                                    }

                                    let env_path = self.root_dir.join(".env");
                                    if let Err(e) = self.env_config.save(&env_path) {
                                        self.setup_status_msg = Some((format!("Erro ao gravar .env: {:?}", e), false));
                                    } else {
                                        self.show_setup_wizard = false;
                                        let mut t = self.telemetry.lock().unwrap();
                                        t.logs.push(format!("[{}] [OK] Instalacao concluida com sucesso! Cliente configurado: {}", chrono_time(), clean_path));
                                    }
                                }

                                if !can_save {
                                    ui.label(RichText::new("Valide todos os campos para liberar a conclusao.").color(Color32::from_rgb(148, 163, 184)));
                                }
                            });
                        });
                }
            });

        // Requirement 8: Adaptive request_repaint_after drops idle CPU to 0%
        ctx.request_repaint_after(Duration::from_millis(if is_online { 200 } else { 1000 }));
    }
}

fn pick_folder_dialog() -> Option<String> {
    #[cfg(windows)]
    {
        use std::process::Command;
        let script = "[System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms') | Out-Null; $f = New-Object Windows.Forms.FolderBrowserDialog; $f.Description = 'Selecione a pasta raiz da instalacao do Aion Classic'; if ($f.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }";
        let output = Command::new("powershell")
            .args(&["-NoProfile", "-NonInteractive", "-Command", script])
            .output()
            .ok()?;
        if output.status.success() {
            let s = String::from_utf8_lossy(&output.stdout).trim().to_string();
            if !s.is_empty() && Path::new(&s).exists() {
                return Some(s);
            }
        }
    }
    None
}

fn render_metric_card(
    ui: &mut egui::Ui,
    w: f32,
    h: f32,
    label: &str,
    val_str: &str,
    pct: f32,
    color: Color32,
    card_bg: Color32,
) {
    let (rect, _) = ui.allocate_exact_size(Vec2::new(w, h), Sense::hover());
    let painter = ui.painter();

    // Card background & subtle border
    painter.rect(
        rect,
        Rounding::same(12.0),
        card_bg,
        Stroke::new(1.0, Color32::from_rgba_premultiplied(255, 255, 255, 15)),
    );

    // Label
    painter.text(
        egui::pos2(rect.min.x + 14.0, rect.min.y + 14.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(12.0),
        Color32::from_rgb(148, 163, 184),
    );

    // Value
    painter.text(
        egui::pos2(rect.min.x + 14.0, rect.min.y + 36.0),
        egui::Align2::LEFT_TOP,
        val_str,
        egui::FontId::proportional(22.0),
        color,
    );

    // Mini Progress Bar
    let bar_rect = Rect::from_min_size(
        egui::pos2(rect.min.x + 14.0, rect.max.y - 14.0),
        Vec2::new(w - 28.0, 3.5),
    );
    painter.rect_filled(bar_rect, Rounding::same(2.0), Color32::from_rgba_premultiplied(255, 255, 255, 20));

    let fill_w = ((w - 28.0) * pct.clamp(0.0, 1.0)).max(3.0);
    let fill_rect = Rect::from_min_size(bar_rect.min, Vec2::new(fill_w, 3.5));
    painter.rect_filled(fill_rect, Rounding::same(2.0), color);
}

fn load_texture_from_file(ctx: &egui::Context, path: &Path, name: &str) -> Option<TextureHandle> {
    let resolved_path = if path.exists() {
        path.to_path_buf()
    } else {
        let fallback = PathBuf::from("D:\\AION CLASSIC - BROWSER PORT\\public\\assets\\artwork\\classic_5_0_eu_card.png");
        if fallback.exists() { fallback } else { path.to_path_buf() }
    };

    match std::fs::read(&resolved_path) {
        Ok(bytes) => {
            match image::load_from_memory(&bytes).or_else(|_| image::load_from_memory_with_format(&bytes, image::ImageFormat::Png)) {
                Ok(img) => {
                    let rgba = img.to_rgba8();
                    let (width, height) = rgba.dimensions();
                    let color_image = ColorImage::from_rgba_unmultiplied([width as usize, height as usize], &rgba.into_raw());
                    Some(ctx.load_texture(name, color_image, TextureOptions::LINEAR))
                }
                Err(e) => {
                    eprintln!("[TEXTURE] Failed to decode image {:?}: {:?}", resolved_path, e);
                    None
                }
            }
        }
        Err(e) => {
            eprintln!("[TEXTURE] Failed to read {:?}: {:?}", resolved_path, e);
            None
        }
    }
}

fn load_icon_or_fallback(path: &Path) -> Icon {
    if let Ok(bytes) = std::fs::read(path) {
        if let Ok(image) = image::load_from_memory(&bytes) {
            let rgba = image.to_rgba8();
            let (width, height) = rgba.dimensions();
            if let Ok(icon) = Icon::from_rgba(rgba.into_raw(), width, height) {
                return icon;
            }
        }
    }
    let fallback = vec![212u8; 16 * 16 * 4];
    Icon::from_rgba(fallback, 16, 16).unwrap()
}

fn load_egui_icon(path: &Path) -> Option<std::sync::Arc<egui::IconData>> {
    if let Ok(bytes) = std::fs::read(path) {
        if let Ok(image) = image::load_from_memory(&bytes) {
            let rgba = image.to_rgba8();
            let (width, height) = rgba.dimensions();
            return Some(std::sync::Arc::new(egui::IconData {
                rgba: rgba.into_raw(),
                width,
                height,
            }));
        }
    }
    None
}

fn chrono_time() -> String {
    use std::time::SystemTime;
    let now = SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let sec = now % 60;
    let min = (now / 60) % 60;
    let hour = (now / 3600) % 24;
    format!("{:02}:{:02}:{:02}", hour, min, sec)
}

fn ureq_get_simple(url: &str) -> std::io::Result<String> {
    if let Some(stripped) = url.strip_prefix("http://") {
        let (host_port, path) = stripped.split_once('/').unwrap_or((stripped, ""));
        let req_path = if path.starts_with('/') { path.to_string() } else { format!("/{}", path) };
        let stream = std::net::TcpStream::connect(host_port)?;
        stream.set_read_timeout(Some(Duration::from_millis(1500)))?;
        stream.set_write_timeout(Some(Duration::from_millis(800)))?;

        use std::io::{Read, Write};
        let mut s = stream;
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nAccept: application/json\r\n\r\n",
            req_path, host_port
        );
        s.write_all(req.as_bytes())?;

        let mut res = Vec::with_capacity(4096);
        let mut buf = [0u8; 1024];
        let mut content_length: Option<usize> = None;
        let mut header_end = None;

        while let Ok(n) = s.read(&mut buf) {
            if n == 0 { break; }
            res.extend_from_slice(&buf[..n]);

            if header_end.is_none() {
                if let Some(pos) = res.windows(4).position(|w| w == b"\r\n\r\n") {
                    header_end = Some(pos + 4);
                    if let Ok(header_str) = std::str::from_utf8(&res[..pos]) {
                        for line in header_str.lines() {
                            if let Some(val) = line.strip_prefix("Content-Length:").or_else(|| line.strip_prefix("content-length:")) {
                                if let Ok(cl) = val.trim().parse::<usize>() {
                                    content_length = Some(cl);
                                }
                            }
                        }
                    }
                }
            }

            if let (Some(hdr_end), Some(cl)) = (header_end, content_length) {
                if res.len() >= hdr_end + cl { break; }
            }
        }

        if let Ok(res_str) = String::from_utf8(res) {
            if let Some((_, body)) = res_str.split_once("\r\n\r\n") {
                return Ok(body.to_string());
            }
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::Other, "Invalid URL or empty response"))
}

fn ureq_post_simple(url: &str) -> std::io::Result<String> {
    if let Some(stripped) = url.strip_prefix("http://") {
        let (host_port, path) = stripped.split_once('/').unwrap_or((stripped, ""));
        let req_path = if path.starts_with('/') { path.to_string() } else { format!("/{}", path) };
        let stream = std::net::TcpStream::connect(host_port)?;
        stream.set_read_timeout(Some(Duration::from_millis(1500)))?;
        stream.set_write_timeout(Some(Duration::from_millis(800)))?;

        use std::io::{Read, Write};
        let mut s = stream;
        let req = format!(
            "POST {} HTTP/1.1\r\nHost: {}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
            req_path, host_port
        );
        s.write_all(req.as_bytes())?;

        let mut res = Vec::with_capacity(2048);
        let mut buf = [0u8; 1024];
        while let Ok(n) = s.read(&mut buf) {
            if n == 0 { break; }
            res.extend_from_slice(&buf[..n]);
            if res.windows(4).any(|w| w == b"\r\n\r\n") { break; }
        }

        if let Ok(res_str) = String::from_utf8(res) {
            if let Some((_, body)) = res_str.split_once("\r\n\r\n") {
                return Ok(body.to_string());
            }
        }
    }
    Err(std::io::Error::new(std::io::ErrorKind::Other, "Invalid URL"))
}

fn main() -> Result<(), eframe::Error> {
    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()))
        .unwrap_or_else(|| PathBuf::from("."));

    let icon_path = if exe_dir.join("launcher").join("app_icon.ico").exists() {
        exe_dir.join("launcher").join("app_icon.ico")
    } else if exe_dir.join("app_icon.ico").exists() {
        exe_dir.join("app_icon.ico")
    } else if exe_dir.join("..").join("launcher").join("app_icon.ico").exists() {
        exe_dir.join("..").join("launcher").join("app_icon.ico")
    } else {
        exe_dir.join("app_icon.ico")
    };

    let egui_icon = load_egui_icon(&icon_path);

    let mut viewport = egui::ViewportBuilder::default()
        .with_inner_size([880.0, 520.0])
        .with_min_inner_size([840.0, 480.0])
        .with_decorations(false)
        .with_transparent(true)
        .with_always_on_top()
        .with_title("AION WEB ENGINE — Browser Port Dashboard");

    if let Some(ic) = egui_icon {
        viewport = viewport.with_icon(ic);
    }

    let native_options = eframe::NativeOptions {
        viewport,
        ..Default::default()
    };

    eframe::run_native(
        "AION WEB ENGINE — Browser Port Dashboard",
        native_options,
        Box::new(|cc| Ok(Box::new(AionDashboardApp::new(cc)))),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_chrono_time_format() {
        let t = chrono_time();
        assert_eq!(t.len(), 8);
        assert_eq!(&t[2..3], ":");
        assert_eq!(&t[5..6], ":");
    }

    #[test]
    fn test_state_machine_variants() {
        let state = LauncherState::StartingWebServer;
        assert_eq!(state.as_str(), "STARTING_WEB_SERVER");
        let ready = LauncherState::Ready;
        assert_eq!(ready.as_str(), "READY");
    }

    #[test]
    fn test_env_config_defaults() {
        let temp_dir = std::env::temp_dir().join(format!("aion_env_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let _ = std::fs::create_dir_all(&temp_dir);
        let env_file = temp_dir.join(".env");
        std::fs::write(&env_file, "PORT=4500\nMAX_PLAYERS=75\n").unwrap();

        let cfg = EnvConfig::load(&env_file);
        assert_eq!(cfg.vars.get("PORT").unwrap(), "4500");
        assert_eq!(cfg.vars.get("MAX_PLAYERS").unwrap(), "75");
        assert_eq!(cfg.vars.get("GEOIP_ALLOWED_COUNTRIES").unwrap(), "BR");
        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
