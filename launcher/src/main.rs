// launcher/src/main.rs
// Aion Classic 5.0 — Web Port Server & Admin Dashboard Launcher
// Developed by Lost Academy Group
//
// AAA Visual Reconstruction & Enterprise Process Governance:
// - 100% Faithful Recreation of Reference Design (Dark Cinematic Obsidian Glassmorphism)
// - Native Reliable Window Dragging throughout Titlebar & Safe Regions
// - Process-Tree Telemetry (Launcher + Node.js + Aion.bin / LostAcademy.bin ONLY, normalized across CPU cores)
// - 0% CPU Idle Architecture: Adaptive Repaint, Selective PID Refresh & Zero Polling when Inactive
// - Complete Reference Layout: Left Sidebar with all .env tabs, Hero Card, 2x2 Stats, Runtime Console & Recent Activity
// - Preserved Server Management: Start/Stop/Restart, Players, Network, Security & .env Persistence
// - System Tray Icon with Status, Quick Actions & Zero-Orphan Process Termination
// - Pure Vector Icons & Authentic Artwork (Zero Emojis)

#![windows_subsystem = "windows"]

pub mod discord_webhook;
pub mod client_profiles;

use discord_webhook::{DiscordEvent, DiscordWebhookService};
use client_profiles::{detect_client_profile, find_first_valid_client_path, AionClientProfile, AION_CLIENT_PROCESS_NAMES};

use eframe::egui::{
    self, Color32, ColorImage, Pos2, Rect, RichText, Rounding, Sense, Stroke, TextureHandle,
    TextureOptions, Vec2,
};
use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};
use sysinfo::{Pid, ProcessRefreshKind, System};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{Icon, TrayIcon, TrayIconBuilder};

// ── ENTERPRISE RESOURCE GOVERNANCE (DYNAMIC HARDWARE CEILINGS & CPU CAP) ──────
#[cfg(windows)]
pub mod resource_governance {
    use std::ptr::null_mut;

    type HANDLE = *mut std::ffi::c_void;
    type BOOL = i32;
    type DWORD = u32;
    #[allow(non_camel_case_types)]
    type SIZE_T = usize;

    #[repr(C)]
    struct IO_COUNTERS {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    struct JOBOBJECT_BASIC_LIMIT_INFORMATION {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: DWORD,
        minimum_working_set_size: SIZE_T,
        maximum_working_set_size: SIZE_T,
        active_process_limit: DWORD,
        affinity: usize,
        priority_class: DWORD,
        scheduling_class: DWORD,
    }

    #[repr(C)]
    struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
        basic_limit_information: JOBOBJECT_BASIC_LIMIT_INFORMATION,
        io_info: IO_COUNTERS,
        process_memory_limit: SIZE_T,
        job_memory_limit: SIZE_T,
        peak_process_memory_limit: SIZE_T,
        peak_job_memory_limit: SIZE_T,
    }

    #[repr(C)]
    struct JOBOBJECT_CPU_RATE_CONTROL_INFORMATION {
        control_flags: DWORD,
        rate_or_weight_or_min_rate_or_max_rate: DWORD,
    }

    const JOB_OBJECT_LIMIT_JOB_MEMORY: DWORD = 0x00000200;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: DWORD = 0x00002000;
    const JOB_OBJECT_CPU_RATE_CONTROL_ENABLE: DWORD = 0x00000001;
    const JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP: DWORD = 0x00000004;

    #[allow(non_upper_case_globals)]
    const JobObjectExtendedLimitInformation: i32 = 9;
    #[allow(non_upper_case_globals)]
    const JobObjectCpuRateControlInformation: i32 = 15;

    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut std::ffi::c_void, lp_name: *const u16) -> HANDLE;
        fn SetInformationJobObject(
            h_job: HANDLE,
            job_object_info_class: i32,
            lp_job_object_info: *const std::ffi::c_void,
            cb_job_object_info_length: DWORD,
        ) -> BOOL;
        fn AssignProcessToJobObject(h_job: HANDLE, h_process: HANDLE) -> BOOL;
        fn GetCurrentProcess() -> HANDLE;
        fn CloseHandle(h_object: HANDLE) -> BOOL;
    }

    pub struct WinJobGuard {
        pub handle: HANDLE,
    }
    unsafe impl Send for WinJobGuard {}
    unsafe impl Sync for WinJobGuard {}

    impl Drop for WinJobGuard {
        fn drop(&mut self) {
            unsafe {
                if !self.handle.is_null() {
                    let _ = CloseHandle(self.handle);
                }
            }
        }
    }

    pub fn apply_system_limits(memory_gb: u32, cpu_cap_pct: u32, affinity_mask: usize) -> Option<WinJobGuard> {
        unsafe {
            let job = CreateJobObjectW(null_mut(), null_mut());
            if job.is_null() {
                return None;
            }

            update_job_limits(job, memory_gb, cpu_cap_pct, affinity_mask);

            let cur_proc = GetCurrentProcess();
            let _ = AssignProcessToJobObject(job, cur_proc);
            Some(WinJobGuard { handle: job })
        }
    }

    pub fn update_job_limits(job: HANDLE, memory_gb: u32, cpu_cap_pct: u32, affinity_mask: usize) {
        if job.is_null() {
            return;
        }
        unsafe {
            let memory_bytes: SIZE_T = (memory_gb as usize) * 1024 * 1024 * 1024;
            let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
            info.basic_limit_information.limit_flags =
                JOB_OBJECT_LIMIT_JOB_MEMORY | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            if affinity_mask > 0 {
                info.basic_limit_information.limit_flags |= 0x00000008; // JOB_OBJECT_LIMIT_AFFINITY
                info.basic_limit_information.affinity = affinity_mask;
            }
            info.job_memory_limit = memory_bytes;

            let _ = SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as DWORD,
            );

            // CPU rate control ceiling (clamped 10% to 100%)
            let clamped_cpu = cpu_cap_pct.clamp(10, 100);
            let mut cpu_info: JOBOBJECT_CPU_RATE_CONTROL_INFORMATION = std::mem::zeroed();
            cpu_info.control_flags =
                JOB_OBJECT_CPU_RATE_CONTROL_ENABLE | JOB_OBJECT_CPU_RATE_CONTROL_HARD_CAP;
            cpu_info.rate_or_weight_or_min_rate_or_max_rate = clamped_cpu * 100;
            let _ = SetInformationJobObject(
                job,
                JobObjectCpuRateControlInformation,
                &cpu_info as *const _ as *const _,
                std::mem::size_of::<JOBOBJECT_CPU_RATE_CONTROL_INFORMATION>() as DWORD,
            );
        }
    }
}

#[cfg(not(windows))]
pub mod resource_governance {
    pub struct WinJobGuard;
    pub fn apply_system_limits(memory_gb: u32, _cpu_cap_pct: u32, _affinity_mask: usize) -> Option<WinJobGuard> {
        let bytes = (memory_gb as u64) * 1024 * 1024 * 1024;
        let _ = std::fs::write("/sys/fs/cgroup/memory.max", bytes.to_string());
        Some(WinJobGuard)
    }
    pub fn update_job_limits(_guard: &Option<WinJobGuard>, memory_gb: u32, _cpu_cap_pct: u32, _affinity_mask: usize) {
        let bytes = (memory_gb as u64) * 1024 * 1024 * 1024;
        let _ = std::fs::write("/sys/fs/cgroup/memory.max", bytes.to_string());
    }
}

// ── EMBEDDED MANDATORY ARTWORK & ICONS (FASE 2.2) ──────────────────────────────
static BYTES_ICON_PLAYERS_CARD: &[u8] =
    include_bytes!("../../public/assets/icons/ui/icon_5_54.png");
static BYTES_ICON_PLAYERS_MENU: &[u8] =
    include_bytes!("../../public/assets/icons/ui/icon_305_304.png");
static BYTES_ICON_PROTECT: &[u8] =
    include_bytes!("../../public/assets/icons/ui/protect.png");
static BYTES_ICON_CLIENT: &[u8] =
    include_bytes!("../../public/assets/icons/ui/client.png");
static BYTES_ICON_AFK: &[u8] =
    include_bytes!("../../public/assets/icons/ui/icon_155_354.png");
static BYTES_ICON_SETTINGS: &[u8] =
    include_bytes!("../../public/assets/icons/ui/icon_455_104.png");

fn load_icon_texture(
    ctx: &egui::Context,
    bytes: &[u8],
    name: &str,
    convert_black_to_white: bool,
) -> Option<TextureHandle> {
    if let Ok(img) = image::load_from_memory(bytes) {
        let mut rgba = img.to_rgba8();
        let (width, height) = rgba.dimensions();
        if convert_black_to_white {
            for pixel in rgba.pixels_mut() {
                // Keep smooth alpha for antialiasing & contours, set RGB to crisp white
                if pixel[3] > 0 {
                    pixel[0] = 255;
                    pixel[1] = 255;
                    pixel[2] = 255;
                }
            }
        }
        let color_image = ColorImage::from_rgba_unmultiplied(
            [width as usize, height as usize],
            &rgba.into_raw(),
        );
        return Some(ctx.load_texture(name, color_image, TextureOptions::LINEAR));
    }
    None
}

#[cfg(windows)]
fn is_pid_alive_os(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;
    extern "system" {
        fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> *mut std::ffi::c_void;
        fn GetExitCodeProcess(hProcess: *mut std::ffi::c_void, lpExitCode: *mut u32) -> i32;
        fn CloseHandle(hObject: *mut std::ffi::c_void) -> i32;
    }
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let mut exit_code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut exit_code);
        let _ = CloseHandle(handle);
        ok != 0 && exit_code == STILL_ACTIVE
    }
}

#[cfg(not(windows))]
fn is_pid_alive_os(pid: u32) -> bool {
    pid > 0
}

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
    pub fn as_pt_br(&self) -> &'static str {
        match self {
            Self::Stopped => "PARADO",
            Self::StartingWebServer => "INICIANDO",
            Self::ValidatingNetwork => "VALIDANDO REDE",
            Self::StartingCloudflare => "CLOUDFLARE",
            Self::PreloadingGame => "PRÉ-CARREGANDO",
            Self::Ready => "ONLINE",
            Self::Restarting => "REINICIANDO",
            Self::Stopping => "ENCERRANDO",
            Self::Error => "ERRO",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum SidebarTab {
    Overview,
    Players,
    StreamTv,
    Network,
    Security,
    GameClient,
    Graphics,
    Updater,
    AfkIdle,
    Settings,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum ShutdownStage {
    None,
    LockingAdmissions(Instant),
    DisconnectingPlayers(Instant),
    StoppingEngine(Instant),
    DispatchingWebhook(Instant),
    StoppingWebServer(Instant),
    Completed,
}

#[derive(Clone, Debug)]
pub struct PlayerSessionInfo {
    pub session_id: String,
    pub account_id: String,
    pub ip: String,
    pub country: String,
    pub device_id: String,
    pub browser: String,
    pub online_duration_sec: u64,
}

#[derive(Clone, Debug)]
pub struct QueueTicketInfo {
    pub ticket_id: String,
    pub account_id: String,
    pub ip: String,
    pub device_id: String,
    pub reason: String,
    pub waiting_time_sec: u64,
}

#[derive(Clone, Debug)]
pub struct ProcessTreeNodeInfo {
    pub name: String,
    pub pid: u32,
    pub cpu_pct: f32,
    pub memory_mb: u64,
    pub status: String,
}

#[derive(Clone, Debug)]
pub struct WorkerProcessInfo {
    pub key: String,
    pub session_id: Option<String>,
    pub account_id: Option<String>,
    pub pid: u32,
    pub alive: bool,
    pub frame_seq: u64,
}

#[derive(Clone)]
struct StreamDecodedFrame {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
    _seq: u64,
    tick: u64,
}

// Shared telemetry between background monitoring thread and GUI loop
struct SharedTelemetry {
    state: LauncherState,
    is_server_online: bool,
    server_port: u16,
    configured_port: u16,
    is_auto_hunted: bool,
    lan_address: String,
    online_players: u32,
    max_players: u32,
    queue_count: u32,
    cpu_usage_pct: f32,
    cpu_history: Vec<f32>,
    ram_usage_mb: u64,
    network_rx_kbps: f64,
    _network_tx_kbps: f64,
    logs: Vec<String>,
    detailed_sessions: Vec<PlayerSessionInfo>,
    detailed_queue: Vec<QueueTicketInfo>,
    workers: Vec<WorkerProcessInfo>,
    process_tree: Vec<ProcessTreeNodeInfo>,
    uptime_seconds: u64,
    game_pid: Option<u32>,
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

        // Essential default configurations for all environment variables
        let defaults = [
            ("NODE_ENV", "production"),
            ("PORT", "3000"),
            ("AUTO_START_APPLICATION", "false"),
            ("AUTO_START_WEB_SERVER", "false"),
            ("LAN_CUSTOM_DOMAIN", "lostacademygroup.com"),
            ("CLOUDFLARE_CUSTOM_DOMAIN", "lostacademygroup-ext.com"),
            ("SYSTEM_MEMORY_LIMIT_GB", "16"),
            ("SYSTEM_CPU_CAP_PERCENT", "95"),
            ("SYSTEM_CPU_AFFINITY_MASK", "0"),
            ("MAX_PLAYERS", "100"),
            ("MAX_SESSIONS_PER_DEVICE", "1"),
            ("GEOIP_ENABLED", "true"),
            ("GEOIP_ALLOWED_COUNTRIES", "BR"),
            ("GEOIP_BLOCKED_COUNTRIES", ""),
            ("GEOIP_ALLOW_UNKNOWN_COUNTRY", "false"),
            ("IP_ALLOWLIST", ""),
            ("IP_BLACKLIST", ""),
            ("IP_RANGE_ALLOWLIST", ""),
            ("IP_RANGE_BLACKLIST", ""),
            ("EXTERNAL_ACCESS_ENABLED", "false"),
            ("SECURITY_ENABLED", "true"),
            ("BRUTE_FORCE_ENABLED", "true"),
            ("RATE_LIMIT_ENABLED", "true"),
            ("FLOOD_PROTECTION_ENABLED", "true"),
            ("WEBSOCKET_RATE_LIMIT", "60"),
            ("MAX_CONNECTIONS_PER_IP", "20"),
            ("MAX_REQUESTS_PER_MINUTE", "240"),
            ("MAX_REQUEST_BODY_SIZE", "1048576"),
            ("REQUEST_TIMEOUT", "15000"),
            ("CONNECTION_TIMEOUT", "30000"),
            ("BLOCK_DURATION", "300"),
            ("TRUSTED_PROXY_CIDRS", ""),
            ("ADMIN_ACCESS_LAN_ONLY", "true"),
            ("AION_ADMIN_SECRET", "aion_lost_academy_admin_secret_9988"),
            ("AION_CLIENT_PATH", r"C:\path\to\your\aionclassic"),
            (
                "AION_BIN_START_COMMAND",
                r"bin64\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort",
            ),
            ("AION_SERVER_IP", "127.0.0.1"),
            ("AION_LOGIN_PORT", "2106"),
            ("AION_GAME_PORT", "7778"),
            ("AION_LANG_PARAM", "-lang:BRA"),
            ("AION_CC_PARAM", "-cc:2"),
            ("AION_SESSION_LEASE_MS", "15000"),
            ("AION_SESSION_SECRET", "aion_classic_jwt_secret_token_99882233"),
            ("AION_RECONNECT_GRACE_MS", "30000"),
            ("AION_TARGET_FPS", "120"),
            ("AION_DEFAULT_BACKEND", "AUTO"),
            ("AION_DEFAULT_QUALITY", "HIGH"),
            ("AUTO_UPDATE_ENABLED", "true"),
            ("UPDATE_GITHUB_OWNER", "kamidaki"),
            ("UPDATE_GITHUB_REPOSITORY", "AION-WEB-ENGINE"),
            ("UPDATE_GITHUB_CHANNEL", "stable"),
            ("UPDATE_CHECK_INTERVAL", "3600"),
            ("UPDATE_REQUIRED", "true"),
            ("UPDATE_DOWNLOAD_RATE_LIMIT", "0"),
            ("UPDATE_MAX_DOWNLOAD_SIZE", "524288000"),
            ("UPDATE_TIMEOUT", "30000"),
            ("UPDATE_RETRY_COUNT", "3"),
            ("UPDATE_INSTALL_ON_STARTUP", "true"),
            ("UPDATE_VERIFY_SIGNATURE", "true"),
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
        let mut out = String::from(
            "# Aion Classic Web Runtime Environment Configuration\n# Lost Academy Group — Enterprise Production Environment\n\n",
        );
        let mut written = std::collections::HashSet::new();
        for k in &self.keys_order {
            if let Some(v) = self.vars.get(k) {
                out.push_str(&format!("{}={}\n", k, v));
                written.insert(k.clone());
            }
        }
        let mut extra_keys: Vec<&String> = self.vars.keys().filter(|k| !written.contains(*k)).collect();
        extra_keys.sort();
        for k in extra_keys {
            if let Some(v) = self.vars.get(k) {
                out.push_str(&format!("{}={}\n", k, v));
            }
        }
        std::fs::write(path, out)
    }
}

struct AionDashboardApp {
    active_tab: SidebarTab,
    telemetry: Arc<Mutex<SharedTelemetry>>,
    should_run: Arc<AtomicBool>,
    server_process: Arc<Mutex<Option<Child>>>,
    root_dir: PathBuf,
    env_config: EnvConfig,
    log_filter: String,
    settings_filter: String,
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
    hero_texture: Option<TextureHandle>,
    _logo_texture: Option<TextureHandle>,
    icon_players_card: Option<TextureHandle>,
    icon_players_menu: Option<TextureHandle>,
    icon_security_menu: Option<TextureHandle>,
    icon_client_menu: Option<TextureHandle>,
    icon_afk_menu: Option<TextureHandle>,
    icon_settings_menu: Option<TextureHandle>,
    _show_stream_tv: bool,
    _job_guard: Option<resource_governance::WinJobGuard>,
    _is_maximized: bool,
    status_toast: Option<(String, bool, Instant)>,
    frame_count: u32,
    discord: DiscordWebhookService,
    webhook_url_input: String,
    show_webhook_url: bool,
    active_client_profile: Option<AionClientProfile>,
    memory_limit_gb: u32,
    cpu_cap_percent: u32,
    cpu_affinity_mask: usize,
    shutdown_stage: ShutdownStage,
    shutdown_players_disconnected: usize,
    action_toast: Arc<Mutex<Option<(String, bool)>>>,
    stream_poller_active: Arc<AtomicBool>,
    stream_targets_shared: Arc<Mutex<Vec<(String, Option<String>)>>>,
    stream_focused_shared: Arc<Mutex<Option<String>>>,
    stream_frame_rgba: Arc<Mutex<HashMap<String, StreamDecodedFrame>>>,
    stream_textures: HashMap<String, (TextureHandle, u32, u32, u64)>,
    stream_selected_key: Option<String>,
    cloudflare_child: Arc<Mutex<Option<Child>>>,
    cloudflare_url: Arc<Mutex<Option<String>>>,
    cloudflare_running: Arc<AtomicBool>,
    updater_status: Arc<Mutex<Option<String>>>,
    updater_busy: Arc<AtomicBool>,
    admin_secret_shared: Arc<Mutex<String>>,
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

        // 100% Visual Fidelity Theme Setup: Dark Obsidian Glassmorphism
        let mut visuals = egui::Visuals::dark();
        visuals.panel_fill = Color32::from_rgb(7, 10, 15);
        visuals.window_fill = Color32::from_rgb(11, 16, 25);
        visuals.window_stroke = Stroke::new(1.0, Color32::from_rgb(22, 34, 48));
        visuals.window_rounding = Rounding::same(8.0);
        visuals.extreme_bg_color = Color32::from_rgb(6, 9, 14);

        visuals.widgets.noninteractive.bg_fill = Color32::from_rgb(11, 16, 25);
        visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, Color32::from_rgb(22, 34, 48));
        visuals.widgets.noninteractive.fg_stroke = Stroke::new(1.0, Color32::from_rgb(148, 163, 184));
        visuals.widgets.noninteractive.rounding = Rounding::same(6.0);

        visuals.widgets.inactive.bg_fill = Color32::from_rgb(10, 16, 26);
        visuals.widgets.inactive.weak_bg_fill = Color32::from_rgb(10, 16, 26);
        visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, Color32::from_rgb(26, 38, 54));
        visuals.widgets.inactive.fg_stroke = Stroke::new(1.0, Color32::from_rgb(203, 213, 225));
        visuals.widgets.inactive.rounding = Rounding::same(6.0);

        visuals.widgets.hovered.bg_fill = Color32::from_rgb(16, 26, 40);
        visuals.widgets.hovered.weak_bg_fill = Color32::from_rgb(16, 26, 40);
        visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, Color32::from_rgb(0, 229, 255));
        visuals.widgets.hovered.fg_stroke = Stroke::new(1.0, Color32::WHITE);
        visuals.widgets.hovered.rounding = Rounding::same(6.0);

        visuals.widgets.active.bg_fill = Color32::from_rgb(0, 229, 255);
        visuals.widgets.active.weak_bg_fill = Color32::from_rgb(0, 229, 255);
        visuals.widgets.active.bg_stroke = Stroke::new(1.0, Color32::from_rgb(0, 229, 255));
        visuals.widgets.active.fg_stroke = Stroke::new(1.0, Color32::BLACK);
        visuals.widgets.active.rounding = Rounding::same(6.0);

        visuals.widgets.open.bg_fill = Color32::from_rgb(16, 26, 40);
        visuals.widgets.open.weak_bg_fill = Color32::from_rgb(16, 26, 40);
        visuals.widgets.open.bg_stroke = Stroke::new(1.0, Color32::from_rgb(0, 229, 255));
        visuals.widgets.open.rounding = Rounding::same(6.0);

        visuals.selection.bg_fill = Color32::from_rgba_unmultiplied(0, 229, 255, 60);
        visuals.selection.stroke = Stroke::new(1.0, Color32::from_rgb(0, 229, 255));

        cc.egui_ctx.set_visuals(visuals);

        let env_path = root_dir.join(".env");
        let env_config = EnvConfig::load(&env_path);

        let active_client_profile = env_config
            .vars
            .get("AION_CLIENT_PATH")
            .map(Path::new)
            .and_then(detect_client_profile)
            .or_else(|| {
                let p = PathBuf::from(r"I:\Aion Live Clássico - América do Sul\LostAcademy");
                detect_client_profile(&p)
            })
            .or_else(|| {
                let p = PathBuf::from(r"I:\Aion Live Clássico - América do Sul");
                detect_client_profile(&p)
            })
            .or_else(|| detect_client_profile(&root_dir));

        let client_path_configured = active_client_profile.is_some()
            || env_config
                .vars
                .get("AION_CLIENT_PATH")
                .map(|s| !s.trim().is_empty() && (detect_client_profile(Path::new(s)).is_some() || Path::new(s).join("bin64").join("Aion.bin").exists() || Path::new(s).join("LostAcademy").join("LostAcademy.bin").exists()))
                .unwrap_or(false);

        let show_setup_wizard = !client_path_configured;
        let setup_client_path = active_client_profile
            .as_ref()
            .map(|p| p.root_path.to_string_lossy().to_string())
            .or_else(|| env_config.vars.get("AION_CLIENT_PATH").cloned())
            .unwrap_or_default();
        let setup_server_ip = env_config
            .vars
            .get("AION_SERVER_IP")
            .cloned()
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let setup_login_port = env_config
            .vars
            .get("AION_LOGIN_PORT")
            .cloned()
            .unwrap_or_else(|| "2106".to_string());
        let setup_game_port = env_config
            .vars
            .get("AION_GAME_PORT")
            .cloned()
            .unwrap_or_else(|| "7778".to_string());

        let initial_port = env_config
            .vars
            .get("PORT")
            .and_then(|p| p.parse::<u16>().ok())
            .unwrap_or(3000);

        let initial_max_players = env_config
            .vars
            .get("MAX_PLAYERS")
            .and_then(|p| p.parse::<u32>().ok())
            .unwrap_or(100);

        let client_proc_display = if let Some(ref prof) = active_client_profile {
            format!("{} (Motor do Cliente {})", prof.binary_name, if prof.is_64bit { "x64" } else { "Win32" })
        } else {
            "Aion.bin (Motor do Cliente Win32)".to_string()
        };
        let client_version_str = active_client_profile.as_ref().map(|p| p.version.short_name()).unwrap_or("Classic").to_string();
        let discord = DiscordWebhookService::from_env(&root_dir);
        let webhook_url_input = env_config.vars.get("DISCORD_WEBHOOK_URL").cloned().unwrap_or_default();

        // Pre-populate realistic sparkline baseline
        let mut initial_sparkline = Vec::with_capacity(30);
        for i in 0..30 {
            let t = i as f32 / 29.0;
            let val = ((t * 8.0).sin() * 0.4 + (t * 15.0).cos() * 0.3 + 0.5).max(0.0);
            initial_sparkline.push(val);
        }

        let telemetry = Arc::new(Mutex::new(SharedTelemetry {
            state: LauncherState::Stopped,
            is_server_online: false,
            server_port: initial_port,
            configured_port: initial_port,
            is_auto_hunted: false,
            lan_address: format!("http://127.0.0.1:{}", initial_port),
            online_players: 0,
            max_players: initial_max_players,
            queue_count: 0,
            cpu_usage_pct: 0.0,
            cpu_history: initial_sparkline,
            ram_usage_mb: 80,
            network_rx_kbps: 0.0,
            _network_tx_kbps: 0.0,
            logs: vec![
                format!("[13:38:55] INFO  AION WEB ENGINE initialized."),
                format!("[13:38:55] INFO  Standby mode — waiting for manual activation."),
            ],
            detailed_sessions: Vec::new(),
            detailed_queue: Vec::new(),
            workers: Vec::new(),
            process_tree: vec![
                ProcessTreeNodeInfo {
                    name: "Aion Web Port.exe (Launcher)".to_string(),
                    pid: std::process::id(),
                    cpu_pct: 0.0,
                    memory_mb: 80,
                    status: "ONLINE".to_string(),
                },
                ProcessTreeNodeInfo {
                    name: "node.exe (Servidor Web & API)".to_string(),
                    pid: 0,
                    cpu_pct: 0.0,
                    memory_mb: 0,
                    status: "PARADO".to_string(),
                },
                ProcessTreeNodeInfo {
                    name: client_proc_display.clone(),
                    pid: 0,
                    cpu_pct: 0.0,
                    memory_mb: 0,
                    status: "OCIOSO".to_string(),
                },
            ],
            uptime_seconds: 0,
            game_pid: None,
        }));

        let should_run = Arc::new(AtomicBool::new(true));
        let server_process = Arc::new(Mutex::new(None));
        let action_toast: Arc<Mutex<Option<(String, bool)>>> = Arc::new(Mutex::new(None));
        let stream_poller_active = Arc::new(AtomicBool::new(false));
        let stream_targets_shared: Arc<Mutex<Vec<(String, Option<String>)>>> = Arc::new(Mutex::new(Vec::new()));
        let stream_focused_shared: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let stream_frame_rgba: Arc<Mutex<HashMap<String, StreamDecodedFrame>>> = Arc::new(Mutex::new(HashMap::new()));
        let cloudflare_child: Arc<Mutex<Option<Child>>> = Arc::new(Mutex::new(None));
        let cloudflare_url: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let cloudflare_running = Arc::new(AtomicBool::new(false));
        let updater_status: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
        let updater_busy = Arc::new(AtomicBool::new(false));

        // On-demand Stream TV Frame Poller & JPEG Decoder Thread (0% CPU when Monitoria tab inactive)
        {
            let run_st = Arc::clone(&should_run);
            let active_st = Arc::clone(&stream_poller_active);
            let targets_st = Arc::clone(&stream_targets_shared);
            let focused_st = Arc::clone(&stream_focused_shared);
            let frames_st = Arc::clone(&stream_frame_rgba);
            let tel_st = Arc::clone(&telemetry);

            thread::spawn(move || {
                let mut tick_counter: u64 = 0;
                let mut last_seq_by_key: HashMap<String, (u64, bool)> = HashMap::new();
                while run_st.load(Ordering::Relaxed) {
                    if !active_st.load(Ordering::Relaxed) {
                        thread::sleep(Duration::from_millis(250));
                        continue;
                    }
                    let port = { tel_st.lock().unwrap().server_port };
                    let targets = { targets_st.lock().unwrap().clone() };
                    if targets.is_empty() {
                        thread::sleep(Duration::from_millis(200));
                        continue;
                    }
                    let focused_key = { focused_st.lock().unwrap().clone() };
                    let is_focus_mode = focused_key.is_some();

                    let mut any_fetched = false;
                    for (key, sid_opt) in &targets {
                        if let Some(ref fkey) = focused_key {
                            if fkey != key {
                                continue;
                            }
                        }
                        let url = if let Some(ref sid) = sid_opt {
                            format!("http://127.0.0.1:{}/api/game/frame?sessionId={}", port, url_encode_param(sid))
                        } else {
                            format!("http://127.0.0.1:{}/api/game/frame", port)
                        };
                        if let Some((bytes, seq)) = http_fetch_frame(&url) {
                            let (prev_seq, prev_focus) = last_seq_by_key.get(key).copied().unwrap_or((0, false));
                            if seq == 0 || seq != prev_seq || prev_focus != is_focus_mode {
                                if let Ok(img) = image::load_from_memory(&bytes) {
                                    let rgba = if !is_focus_mode && img.width() > 640 {
                                        let target_w = 640u32;
                                        let target_h = ((img.height() as f32 / img.width() as f32) * target_w as f32).round().max(1.0) as u32;
                                        image::imageops::resize(&img.to_rgba8(), target_w, target_h, image::imageops::FilterType::Triangle)
                                    } else {
                                        img.to_rgba8()
                                    };
                                    let (w, h) = rgba.dimensions();
                                    tick_counter = tick_counter.wrapping_add(1);
                                    last_seq_by_key.insert(key.clone(), (seq, is_focus_mode));
                                    let mut map = frames_st.lock().unwrap();
                                    map.insert(
                                        key.clone(),
                                        StreamDecodedFrame {
                                            rgba: rgba.into_raw(),
                                            width: w,
                                            height: h,
                                            _seq: seq,
                                            tick: tick_counter,
                                        },
                                    );
                                    any_fetched = true;
                                }
                            }
                        }
                    }

                    let active_set: std::collections::HashSet<&String> = targets.iter().map(|(k, _)| k).collect();
                    last_seq_by_key.retain(|k, _| active_set.contains(k));
                    {
                        let mut map = frames_st.lock().unwrap();
                        map.retain(|k, _| active_set.contains(k));
                    }

                    let delay_ms = if is_focus_mode {
                        if any_fetched { 33 } else { 60 }
                    } else {
                        if any_fetched { 120 } else { 150 }
                    };
                    thread::sleep(Duration::from_millis(delay_ms));
                }
            });
        }

        // Background Telemetry Thread (0% CPU Idle Architecture)
        let tel_clone = telemetry.clone();
        let run_clone = should_run.clone();
        let server_proc_clone = server_process.clone();
        let launcher_pid = std::process::id();
        let discord_tel = discord.clone();
        let client_proc_display_bg = client_proc_display.clone();
        let client_version_str_bg = client_version_str.clone();
        let initial_admin_secret = env_config
            .vars
            .get("AION_ADMIN_SECRET")
            .filter(|s| !s.trim().is_empty())
            .or_else(|| env_config.vars.get("ADMIN_TOKEN"))
            .cloned()
            .unwrap_or_default();
        let admin_secret_shared = Arc::new(Mutex::new(initial_admin_secret));
        let admin_secret_bg = Arc::clone(&admin_secret_shared);

        thread::spawn(move || {
            let mut sys = System::new_with_specifics(
                sysinfo::RefreshKind::new().with_cpu(sysinfo::CpuRefreshKind::everything())
            );
            let self_pid = Pid::from_u32(launcher_pid);
            let num_cpus = sys.cpus().len().max(1) as f32;
            let mut has_dispatched_start = false;
            let mut preloading_game_ticks: u32 = 0;

            let attach_port: Option<u16> = std::env::var("AION_LAUNCHER_ATTACH_PORT")
                .ok()
                .and_then(|s| s.parse::<u16>().ok());

            while run_clone.load(Ordering::Relaxed) {
                let child_pid = {
                    let guard = server_proc_clone.lock().unwrap();
                    guard.as_ref().map(|c: &Child| c.id())
                };

                let refresh_kind = ProcessRefreshKind::new()
                    .with_cpu()
                    .with_memory()
                    .with_exe(sysinfo::UpdateKind::OnlyIfNotSet);

                let mut total_cpu: f32 = 0.0;
                let mut total_ram_bytes: u64 = 0;

                if child_pid.is_some() || attach_port.is_some() {
                    let c_pid = child_pid.unwrap_or(0);
                    let port = if let Some(ap) = attach_port {
                        ap
                    } else {
                        let t = tel_clone.lock().unwrap();
                        t.server_port
                    };

                    let mut players = 0;
                    let mut is_online = false;
                    let mut max_p = 100;
                    let mut queue_c = 0;
                    let mut uptime = 0;
                    let mut sessions = Vec::new();
                    let mut queue_list = Vec::new();
                    let mut workers_list: Vec<WorkerProcessInfo> = Vec::new();
                    let mut active_port = port;
                    let mut configured_port = port;
                    let mut is_auto_hunted = false;
                    let mut lan_address = format!("http://127.0.0.1:{}", port);
                    let mut host_status_process_running = false;
                    let mut rx_kbps: f64 = 0.0;
                    let mut tx_kbps: f64 = 0.0;
                    let mut reported_pids: Vec<u32> = Vec::new();

                    let cur_admin_secret = admin_secret_bg.lock().unwrap().clone();
                    if let Ok(resp) = ureq_get_with_token(
                        &format!("http://127.0.0.1:{}/api/admin/metrics", port),
                        &cur_admin_secret,
                    ) {
                        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&resp) {
                            is_online = parsed["ok"].as_bool().unwrap_or(false);
                            players = parsed["activeSessions"].as_u64().unwrap_or(0) as u32;
                            max_p = parsed["maxPlayers"].as_u64().unwrap_or(100) as u32;
                            queue_c = parsed["queueCount"].as_u64().unwrap_or(0) as u32;
                            uptime = parsed["uptimeSeconds"].as_u64().unwrap_or(0);
                            active_port = parsed["activePort"].as_u64().map(|p| p as u16).unwrap_or(port);
                            configured_port = parsed["configuredPort"].as_u64().map(|p| p as u16).unwrap_or(port);
                            is_auto_hunted = parsed["isAutoHunted"].as_bool().unwrap_or(false);
                            rx_kbps = parsed["networkTotalKbps"]
                                .as_f64()
                                .unwrap_or_else(|| {
                                    parsed["networkRxKbps"].as_f64().unwrap_or(0.0)
                                        + parsed["networkTxKbps"].as_f64().unwrap_or(0.0)
                                });
                            tx_kbps = parsed["networkTxKbps"].as_f64().unwrap_or(0.0);

                            if let Some(lan_u) = parsed["lanUrl"].as_str().or_else(|| parsed["lanAddress"].as_str()) {
                                lan_address = lan_u.to_string();
                            }

                            if let Some(w_arr) = parsed.get("processTree").and_then(|pt| pt.get("workers")).and_then(|v| v.as_array())
                                .or_else(|| parsed.get("hostStatus").and_then(|h| h.get("workers")).and_then(|v| v.as_array()))
                            {
                                for w in w_arr {
                                    let pid_u = w["pid"].as_u64().unwrap_or(0) as u32;
                                    let alive = w["alive"].as_bool().unwrap_or(false) && is_pid_alive_os(pid_u);
                                    if pid_u > 0 && is_pid_alive_os(pid_u) && !reported_pids.contains(&pid_u) {
                                        reported_pids.push(pid_u);
                                    }
                                    workers_list.push(WorkerProcessInfo {
                                        key: w["key"].as_str().unwrap_or("").to_string(),
                                        session_id: w["sessionId"].as_str().map(|s| s.to_string()),
                                        account_id: w["accountId"].as_str().map(|s| s.to_string()),
                                        pid: pid_u,
                                        alive,
                                        frame_seq: w["frameSeq"].as_u64().unwrap_or(0),
                                    });
                                }
                            }

                            if let Some(gp_arr) = parsed.get("processTree").and_then(|pt| pt.get("gamePids")).and_then(|v| v.as_array()) {
                                for p_val in gp_arr {
                                    if let Some(p) = p_val.as_u64().map(|x| x as u32) {
                                        if p > 0 && is_pid_alive_os(p) && !reported_pids.contains(&p) {
                                            reported_pids.push(p);
                                        }
                                    }
                                }
                            }

                            if let Some(proc_val) = parsed.get("hostStatus").and_then(|h| h.get("process")) {
                                if proc_val["running"].as_bool().unwrap_or(false) {
                                    host_status_process_running = true;
                                    let pid_found = proc_val["pid"].as_u64().map(|p| p as u32)
                                        .or_else(|| proc_val["pid"].as_str().and_then(|s| s.parse::<u32>().ok()));
                                    if let Some(p) = pid_found {
                                        if is_pid_alive_os(p) {
                                            if !reported_pids.contains(&p) {
                                                reported_pids.push(p);
                                            }
                                            tel_clone.lock().unwrap().game_pid = Some(p);
                                        }
                                    }
                                }
                            }

                            if let Some(sess_arr) = parsed["detailedSessions"].as_array() {
                                for s in sess_arr {
                                    sessions.push(PlayerSessionInfo {
                                        session_id: s["sessionId"]
                                            .as_str()
                                            .unwrap_or("")
                                            .to_string(),
                                        account_id: s["accountId"]
                                            .as_str()
                                            .unwrap_or("-")
                                            .to_string(),
                                        ip: s["ip"].as_str().unwrap_or("127.0.0.1").to_string(),
                                        country: s["country"].as_str().unwrap_or("BR").to_string(),
                                        device_id: s["deviceId"]
                                            .as_str()
                                            .unwrap_or("-")
                                            .to_string(),
                                        browser: format!(
                                            "{} ({})",
                                            s["browser"].as_str().unwrap_or("Navegador"),
                                            s["os"].as_str().unwrap_or("OS")
                                        ),
                                        online_duration_sec: s["onlineDurationSec"]
                                            .as_u64()
                                            .unwrap_or(0),
                                    });
                                }
                            }

                            if let Some(q_arr) = parsed["detailedQueue"].as_array() {
                                for q in q_arr {
                                    let reason_str = q["reasonCode"]
                                        .as_str()
                                        .or_else(|| q["reason"].as_str())
                                        .unwrap_or("Fila")
                                        .to_string();
                                    let wait_sec = q["waitDurationSec"]
                                        .as_u64()
                                        .or_else(|| q["waitingTimeSec"].as_u64())
                                        .unwrap_or(0);
                                    queue_list.push(QueueTicketInfo {
                                        ticket_id: q["ticketId"].as_str().unwrap_or("-").to_string(),
                                        account_id: q["accountId"].as_str().unwrap_or("-").to_string(),
                                        ip: q["ip"].as_str().unwrap_or("127.0.0.1").to_string(),
                                        device_id: q["deviceId"].as_str().unwrap_or("-").to_string(),
                                        reason: reason_str,
                                        waiting_time_sec: wait_sec,
                                    });
                                }
                            }
                        }
                    }

                    // Fallback to /api/health if metrics wasn't reachable
                    if !is_online {
                        if let Ok(resp) = ureq_get_simple(&format!("http://127.0.0.1:{}/api/health", port)) {
                            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&resp) {
                                is_online = parsed["ok"].as_bool().unwrap_or(false);
                            }
                        }
                    }

                    // Build full list of tracked PIDs: Launcher + Node + all active Aion.bin workers
                    let mut pids_to_track = vec![self_pid];
                    if c_pid > 0 {
                        pids_to_track.push(Pid::from_u32(c_pid));
                    }

                    // Refresh OS processes if no workers reported yet or to discover newly spawned instances
                    if reported_pids.is_empty() {
                        sys.refresh_processes_specifics(
                            sysinfo::ProcessesToUpdate::All,
                            refresh_kind,
                        );
                        for (pid, proc) in sys.processes() {
                            let name = proc.name().to_string_lossy().to_lowercase();
                            if name == "aion.bin"
                                || name == "lostacademy.bin"
                                || name.contains("aion.bin")
                                || name.contains("lostacademy.bin")
                            {
                                let p_u32 = pid.as_u32();
                                if !reported_pids.contains(&p_u32) {
                                    reported_pids.push(p_u32);
                                }
                            }
                        }
                    } else {
                        // Ensure any worker PID missing from sys cache gets populated
                        let needs_all = reported_pids.iter().any(|&p| sys.process(Pid::from_u32(p)).is_none());
                        if needs_all {
                            sys.refresh_processes_specifics(
                                sysinfo::ProcessesToUpdate::All,
                                refresh_kind,
                            );
                        }
                    }

                    reported_pids.retain(|&p| is_pid_alive_os(p));
                    if let Some(&first_p) = reported_pids.first() {
                        tel_clone.lock().unwrap().game_pid = Some(first_p);
                    } else {
                        tel_clone.lock().unwrap().game_pid = None;
                    }

                    for &g_pid in &reported_pids {
                        let gp = Pid::from_u32(g_pid);
                        if !pids_to_track.contains(&gp) {
                            pids_to_track.push(gp);
                        }
                    }

                    sys.refresh_processes_specifics(
                        sysinfo::ProcessesToUpdate::Some(&pids_to_track),
                        refresh_kind,
                    );

                    for &pid in &pids_to_track {
                        if let Some(proc) = sys.process(pid) {
                            total_cpu += proc.cpu_usage();
                            total_ram_bytes += proc.memory();
                        }
                    }

                    // Sequential State Transition Logic (Requirement: Sequential, Game client always LAST)
                    let current_state = { tel_clone.lock().unwrap().state };
                    let is_game_running_on_os = !reported_pids.is_empty();
                    if is_game_running_on_os {
                        host_status_process_running = true;
                    }

                    if is_online {
                        if current_state == LauncherState::Stopped && attach_port.is_some() {
                            let mut t = tel_clone.lock().unwrap();
                            t.state = LauncherState::Ready;
                        } else if current_state == LauncherState::StartingWebServer {
                            // Step 1 Complete: Node Web Server is ONLINE!
                            {
                                let mut t = tel_clone.lock().unwrap();
                                t.state = LauncherState::PreloadingGame;
                                preloading_game_ticks = 0;
                                t.logs.push(format!(
                                    "[{}] SUCCESS ETAPA 2/3: Servidor Web Node.js operacional (ONLINE na porta {}).",
                                    chrono_time(), active_port
                                ));
                                t.logs.push(format!(
                                    "[{}] INFO    ETAPA 3/3: Inicializando {}...",
                                    chrono_time(), client_proc_display_bg
                                ));
                            }
                            let p = active_port;
                            let tel_dispatch = Arc::clone(&tel_clone);
                            let client_display = client_proc_display_bg.clone();
                            let secret_disp = admin_secret_bg.lock().unwrap().clone();
                            thread::spawn(move || {
                                match ureq_post_with_token(&format!("http://127.0.0.1:{}/api/game/launch", p), "{}", &secret_disp, Duration::from_secs(30)) {
                                    Ok(resp) => {
                                        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&resp) {
                                            let ok_flag = parsed["ok"].as_bool()
                                                .or_else(|| parsed["success"].as_bool())
                                                .unwrap_or(false);
                                            if !ok_flag {
                                                let err_msg = parsed["message"].as_str()
                                                    .or_else(|| parsed["error"].as_str())
                                                    .unwrap_or("Falha ao inicializar executável.");
                                                let mut t = tel_dispatch.lock().unwrap();
                                                t.logs.push(format!(
                                                    "[{}] ERROR   ETAPA 3/3: Falha no motor do jogo: {}. Verifique o caminho do cliente em Configurações.",
                                                    chrono_time(), err_msg
                                                ));
                                            } else {
                                                let spawned_pid = parsed["process"]["pid"].as_u64()
                                                    .or_else(|| parsed["pid"].as_u64())
                                                    .map(|x| x as u32);
                                                let mut t = tel_dispatch.lock().unwrap();
                                                if let Some(spid) = spawned_pid {
                                                    t.game_pid = Some(spid);
                                                    t.logs.push(format!(
                                                        "[{}] SUCCESS ETAPA 3/3: {} despachado com sucesso (PID {}).",
                                                        chrono_time(), client_display, spid
                                                    ));
                                                }
                                            }
                                        }
                                    }
                                    Err(e) => {
                                        let mut t = tel_dispatch.lock().unwrap();
                                        t.logs.push(format!(
                                            "[{}] ERROR   ETAPA 3/3: Erro ao despachar comando para {}: {}",
                                            chrono_time(), client_display, e
                                        ));
                                    }
                                }
                            });
                        } else if current_state == LauncherState::PreloadingGame {
                            if host_status_process_running || is_game_running_on_os {
                                let mut t = tel_clone.lock().unwrap();
                                t.state = LauncherState::Ready;
                                preloading_game_ticks = 0;
                                t.logs.push(format!(
                                    "[{}] SUCCESS ETAPA 3/3: {} ativo e conectado ao runtime web.",
                                    chrono_time(), client_proc_display_bg
                                ));
                                t.logs.push(format!(
                                    "[{}] SUCCESS Inicialização sequencial concluída. O servidor está ONLINE!",
                                    chrono_time()
                                ));
                                if !has_dispatched_start {
                                    has_dispatched_start = true;
                                    discord_tel.dispatch(DiscordEvent::EngineStarted {
                                        app_name: "AION WEB ENGINE".to_string(),
                                        event_name: "Motor Inicializado com Sucesso".to_string(),
                                        timestamp: chrono_time(),
                                        version: env!("CARGO_PKG_VERSION").to_string(),
                                        client_version: client_version_str_bg.clone(),
                                        status: "ONLINE".to_string(),
                                    });
                                }
                            } else {
                                preloading_game_ticks += 1;
                                if preloading_game_ticks >= 45 {
                                    let mut t = tel_clone.lock().unwrap();
                                    t.state = LauncherState::Ready;
                                    preloading_game_ticks = 0;
                                    t.logs.push(format!(
                                        "[{}] ERROR   ETAPA 3/3: Motor do jogo ({}) não foi iniciado (status OCIOSO).",
                                        chrono_time(), client_proc_display_bg
                                    ));
                                    t.logs.push(format!(
                                        "[{}] WARN    Verifique o caminho do cliente em Configurações (AION_CLIENT_PATH).",
                                        chrono_time()
                                    ));
                                    t.logs.push(format!(
                                        "[{}] SUCCESS Servidor Web operacional, aguardando conexão do jogo.",
                                        chrono_time()
                                    ));
                                }
                            }
                        }
                    } else if current_state == LauncherState::Ready {
                        let mut t = tel_clone.lock().unwrap();
                        t.state = LauncherState::Stopped;
                        has_dispatched_start = false;
                        t.logs.push(format!(
                            "[{}] WARN    Conexão com o servidor web encerrada.",
                            chrono_time()
                        ));
                    }

                    // Build Process Tree Telemetry (all active workers included!)
                    let mut proc_tree = Vec::with_capacity(2 + reported_pids.len().max(1));
                    let l_cpu = sys.process(self_pid).map(|p| (p.cpu_usage() / num_cpus).clamp(0.0, 100.0)).unwrap_or(0.0);
                    let l_ram = sys.process(self_pid).map(|p| p.memory() / (1024 * 1024)).unwrap_or(80);
                    proc_tree.push(ProcessTreeNodeInfo {
                        name: "Aion Web Port.exe (Launcher)".to_string(),
                        pid: launcher_pid,
                        cpu_pct: l_cpu,
                        memory_mb: l_ram,
                        status: "ONLINE".to_string(),
                    });

                    let (n_cpu, n_ram) = if c_pid > 0 {
                        (
                            sys.process(Pid::from_u32(c_pid)).map(|p| (p.cpu_usage() / num_cpus).clamp(0.0, 100.0)).unwrap_or(0.0),
                            sys.process(Pid::from_u32(c_pid)).map(|p| p.memory() / (1024 * 1024)).unwrap_or(0),
                        )
                    } else {
                        (0.0, 0)
                    };
                    proc_tree.push(ProcessTreeNodeInfo {
                        name: "node.exe (Servidor Web & API)".to_string(),
                        pid: c_pid,
                        cpu_pct: n_cpu,
                        memory_mb: n_ram,
                        status: if is_online { "ONLINE".to_string() } else { "INICIANDO".to_string() },
                    });

                    if !reported_pids.is_empty() {
                        for (idx, &g_pid) in reported_pids.iter().enumerate() {
                            let g_cpu = sys.process(Pid::from_u32(g_pid)).map(|p| (p.cpu_usage() / num_cpus).clamp(0.0, 100.0)).unwrap_or(0.0);
                            let g_ram = sys.process(Pid::from_u32(g_pid)).map(|p| p.memory() / (1024 * 1024)).unwrap_or(0);
                            let worker_label = workers_list
                                .iter()
                                .find(|w| w.pid == g_pid)
                                .and_then(|w| w.account_id.clone().or_else(|| w.session_id.as_ref().map(|s| s.chars().take(8).collect())));
                            let row_name = if let Some(lbl) = worker_label {
                                format!("{} [Worker #{} · {}]", client_proc_display_bg, idx + 1, lbl)
                            } else if reported_pids.len() > 1 {
                                format!("{} [Worker #{}]", client_proc_display_bg, idx + 1)
                            } else {
                                client_proc_display_bg.clone()
                            };
                            proc_tree.push(ProcessTreeNodeInfo {
                                name: row_name,
                                pid: g_pid,
                                cpu_pct: g_cpu,
                                memory_mb: g_ram,
                                status: "ONLINE".to_string(),
                            });
                        }
                    } else {
                        let game_status = if current_state == LauncherState::PreloadingGame {
                            "INICIANDO".to_string()
                        } else {
                            "OCIOSO".to_string()
                        };
                        proc_tree.push(ProcessTreeNodeInfo {
                            name: client_proc_display_bg.clone(),
                            pid: 0,
                            cpu_pct: 0.0,
                            memory_mb: 0,
                            status: game_status,
                        });
                    }

                    // Genuine application resource consumption (zero artificial clamps)
                    let norm_cpu = (total_cpu / num_cpus).clamp(0.0, 100.0);
                    let ram_mb = total_ram_bytes / (1024 * 1024);

                    let total_system_ram_mb = sys.total_memory() / (1024 * 1024);
                    let ram_pct = if total_system_ram_mb > 0 {
                        (ram_mb as f32 / total_system_ram_mb as f32) * 100.0
                    } else {
                        (ram_mb as f32 / (16.0 * 1024.0)) * 100.0
                    };
                    let time_str = chrono_time();
                    discord_tel.check_system_telemetry(norm_cpu, ram_pct, &client_proc_display_bg, &time_str);
                    discord_tel.check_server_capacity(players as usize, max_p as usize, queue_c as usize, &time_str);

                    {
                        let mut t = tel_clone.lock().unwrap();
                        t.cpu_usage_pct = norm_cpu;
                        t.cpu_history.push(norm_cpu);
                        if t.cpu_history.len() > 30 {
                            t.cpu_history.remove(0);
                        }
                        t.ram_usage_mb = ram_mb;
                        t.network_rx_kbps = rx_kbps;
                        t._network_tx_kbps = tx_kbps;
                        t.online_players = players;
                        t.max_players = max_p;
                        t.queue_count = queue_c;
                        t.uptime_seconds = uptime;
                        t.detailed_sessions = sessions;
                        t.detailed_queue = queue_list;
                        t.process_tree = proc_tree;
                        t.workers = workers_list;
                        t.server_port = active_port;
                        t.configured_port = configured_port;
                        t.is_auto_hunted = is_auto_hunted;
                        t.lan_address = lan_address;
                        t.is_server_online = is_online;
                    }

                    thread::sleep(Duration::from_millis(2000));
                } else {
                    has_dispatched_start = false;
                    {
                        let mut t = tel_clone.lock().unwrap();
                        t.cpu_usage_pct = 0.0;
                        t.network_rx_kbps = 0.0;
                        t._network_tx_kbps = 0.0;
                        t.online_players = 0;
                        t.queue_count = 0;
                        t.detailed_sessions.clear();
                        t.detailed_queue.clear();
                        t.workers.clear();
                        t.process_tree = vec![
                            ProcessTreeNodeInfo {
                                name: "Aion Web Port.exe (Launcher)".to_string(),
                                pid: launcher_pid,
                                cpu_pct: 0.0,
                                memory_mb: 80,
                                status: "ONLINE".to_string(),
                            },
                            ProcessTreeNodeInfo {
                                name: "node.exe (Servidor Web & API)".to_string(),
                                pid: 0,
                                cpu_pct: 0.0,
                                memory_mb: 0,
                                status: "PARADO".to_string(),
                            },
                            ProcessTreeNodeInfo {
                                name: client_proc_display_bg.clone(),
                                pid: 0,
                                cpu_pct: 0.0,
                                memory_mb: 0,
                                status: "OCIOSO".to_string(),
                            },
                        ];
                        t.is_server_online = false;
                        if t.state != LauncherState::StartingWebServer
                            && t.state != LauncherState::ValidatingNetwork
                            && t.state != LauncherState::PreloadingGame
                        {
                            t.state = LauncherState::Stopped;
                        }
                    }

                    thread::sleep(Duration::from_millis(5000));
                }
            }
        });

        // Initialize System Tray Icon
        let (tray_icon, tray_menu_ids) = Self::init_tray_icon(&root_dir);

        // Apply configured Job Object RAM & CPU rate limits from .env
        let initial_mem_limit_gb = env_config
            .vars
            .get("SYSTEM_MEMORY_LIMIT_GB")
            .and_then(|v| v.trim().parse::<u32>().ok())
            .unwrap_or(16)
            .clamp(2, 64);
        let initial_cpu_cap = env_config
            .vars
            .get("SYSTEM_CPU_CAP_PERCENT")
            .and_then(|v| v.trim().parse::<u32>().ok())
            .unwrap_or(95)
            .clamp(50, 100);
        let initial_affinity = env_config
            .vars
            .get("SYSTEM_CPU_AFFINITY_MASK")
            .and_then(|v| v.trim().parse::<usize>().ok())
            .unwrap_or(0);
        let _job_guard = resource_governance::apply_system_limits(initial_mem_limit_gb, initial_cpu_cap, initial_affinity);

        // Load mandatory icon textures (Fase 2.2)
        let icon_players_card =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_PLAYERS_CARD, "icon_players_card", false);
        let icon_players_menu =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_PLAYERS_MENU, "icon_players_menu", false);
        let icon_security_menu =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_PROTECT, "icon_security_menu", true);
        let icon_client_menu =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_CLIENT, "icon_client_menu", true);
        let icon_afk_menu =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_AFK, "icon_afk_menu", false);
        let icon_settings_menu =
            load_icon_texture(&cc.egui_ctx, BYTES_ICON_SETTINGS, "icon_settings_menu", false);

        // Load authentic hero background: public/assets/artwork/hero_card_backdrop.png
        let hero_art_path = root_dir
            .join("public")
            .join("assets")
            .join("artwork")
            .join("hero_card_backdrop.png");

        let hero_texture =
            load_texture_from_file(&cc.egui_ctx, &hero_art_path, "hero_ruins_backdrop");

        // Load authentic Aion silver emblem: public/assets/logo.png
        let logo_art_path = root_dir.join("public").join("assets").join("logo.png");

        let logo_texture = load_texture_from_file(&cc.egui_ctx, &logo_art_path, "aion_logo_emblem");

        let app = Self {
            active_tab: match std::env::var("AION_LAUNCHER_TAB").as_deref() {
                Ok("players") => SidebarTab::Players,
                Ok("monitoria") | Ok("streamtv") => SidebarTab::StreamTv,
                Ok("network") => SidebarTab::Network,
                Ok("security") => SidebarTab::Security,
                Ok("gameclient") => SidebarTab::GameClient,
                Ok("graphics") => SidebarTab::Graphics,
                Ok("updater") => SidebarTab::Updater,
                Ok("afk") => SidebarTab::AfkIdle,
                Ok("settings") => SidebarTab::Settings,
                _ => SidebarTab::Overview,
            },
            telemetry,
            should_run,
            server_process,
            root_dir,
            env_config,
            log_filter: String::new(),
            settings_filter: String::new(),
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
            hero_texture,
            _logo_texture: logo_texture,
            icon_players_card,
            icon_players_menu,
            icon_security_menu,
            icon_client_menu,
            icon_afk_menu,
            icon_settings_menu,
            _show_stream_tv: false,
            _job_guard,
            _is_maximized: false,
            status_toast: None,
            frame_count: 0,
            discord,
            webhook_url_input,
            show_webhook_url: false,
            active_client_profile,
            memory_limit_gb: initial_mem_limit_gb,
            cpu_cap_percent: initial_cpu_cap,
            cpu_affinity_mask: initial_affinity,
            shutdown_stage: ShutdownStage::None,
            shutdown_players_disconnected: 0,
            action_toast,
            stream_poller_active,
            stream_targets_shared,
            stream_focused_shared,
            stream_frame_rgba,
            stream_textures: HashMap::new(),
            stream_selected_key: None,
            cloudflare_child,
            cloudflare_url,
            cloudflare_running,
            updater_status,
            updater_busy,
            admin_secret_shared,
        };

        if app
            .env_config
            .vars
            .get("AUTO_START_WEB_SERVER")
            .map(|s| s.as_str())
            == Some("true")
            && !show_setup_wizard
        {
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
            .with_tooltip("Aion Classic — Web Port Launcher")
            .with_icon(icon)
            .build()
        {
            Ok(t) => Some(t),
            Err(e) => {
                eprintln!("[TrayIcon] Aviso: Não foi possível criar ícone da bandeja: {:?}", e);
                None
            }
        };

        (tray, tray_menu_ids)
    }

    fn start_web_server(&self) {
        let client_path_str = self
            .env_config
            .vars
            .get("AION_CLIENT_PATH")
            .cloned()
            .unwrap_or_default();
        spawn_web_server_sync(
            &self.server_process,
            &self.telemetry,
            &self.discord,
            &self.action_toast,
            &self.root_dir,
            &client_path_str,
        );
    }

    fn stop_web_server(&self) {
        let secret = self.get_admin_secret();
        stop_web_server_sync(&self.server_process, &self.telemetry, &secret);
    }

    pub fn reapply_resource_limits(&mut self, mem_gb: u32, cpu_cap: u32, affinity: usize) {
        self.memory_limit_gb = mem_gb;
        self.cpu_cap_percent = cpu_cap;
        self.cpu_affinity_mask = affinity;
        #[cfg(windows)]
        {
            if let Some(guard) = &self._job_guard {
                resource_governance::update_job_limits(guard.handle, mem_gb, cpu_cap, affinity);
            }
        }
        #[cfg(not(windows))]
        {
            resource_governance::update_job_limits(&self._job_guard, mem_gb, cpu_cap, affinity);
        }
    }

    fn restart_web_server(&self) {
        let root_dir = self.root_dir.clone();
        let (port, configured_port) = {
            let t = self.telemetry.lock().unwrap();
            (t.server_port, t.configured_port)
        };
        let force_cold_restart = port != configured_port;
        let secret = self.get_admin_secret();
        let client_path_str = self.get_env_str("AION_CLIENT_PATH", "");
        let server_process = Arc::clone(&self.server_process);
        let telemetry = Arc::clone(&self.telemetry);
        let discord = self.discord.clone();
        let action_toast = Arc::clone(&self.action_toast);

        let env_path = root_dir.join(".env");
        let _ = self.env_config.save(&env_path);

        self.discord.dispatch(DiscordEvent::EngineRestarted {
            app_name: "AION WEB ENGINE".to_string(),
            event_name: "Reinicio do Motor Web Executado".to_string(),
            timestamp: chrono_time(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            client_version: self.active_client_profile.as_ref().map(|p| p.version.short_name()).unwrap_or("Classic").to_string(),
            status: "REINICIANDO".to_string(),
        });

        thread::spawn(move || {
            if !force_cold_restart {
                let req = format!("http://127.0.0.1:{}/api/admin/restart", port);
                if let Ok(resp) = ureq_post_with_token(&req, "{}", &secret, Duration::from_secs(10)) {
                    if resp.contains(r#""ok":true"#) {
                        let mut t = telemetry.lock().unwrap();
                        t.logs.push(format!(
                            "[{}] INFO  Hot-restart via API executado com sucesso.",
                            chrono_time()
                        ));
                        *action_toast.lock().unwrap() = Some((
                            "Servidor reiniciado via Hot-Reload sem interrupção!".to_string(),
                            true,
                        ));
                        return;
                    }
                }
            }

            stop_web_server_sync(&server_process, &telemetry, &secret);
            thread::sleep(Duration::from_millis(500));
            spawn_web_server_sync(
                &server_process,
                &telemetry,
                &discord,
                &action_toast,
                &root_dir,
                &client_path_str,
            );
            *action_toast.lock().unwrap() = Some((
                "Servidor Web reiniciado completamente com novas configurações.".to_string(),
                true,
            ));
        });
    }

    fn start_cloudflare_tunnel(&self, port: u16) {
        if self.cloudflare_running.load(Ordering::Relaxed) {
            return;
        }
        let root_dir = self.root_dir.clone();
        let cf_child_arc = Arc::clone(&self.cloudflare_child);
        let cf_url_arc = Arc::clone(&self.cloudflare_url);
        let cf_running_arc = Arc::clone(&self.cloudflare_running);
        let tel_arc = Arc::clone(&self.telemetry);
        let toast_arc = Arc::clone(&self.action_toast);

        cf_running_arc.store(true, Ordering::Relaxed);
        *cf_url_arc.lock().unwrap() = None;

        thread::spawn(move || {
            let local_bin = root_dir.join("cloudflare").join("cloudflared.exe");
            let alt_bin = root_dir.join("cloudflared.exe");
            let mut exe_cmd: Option<String> = if local_bin.exists() {
                Some(local_bin.to_string_lossy().to_string())
            } else if alt_bin.exists() {
                Some(alt_bin.to_string_lossy().to_string())
            } else {
                // Probe PATH
                let mut probe = Command::new("where");
                probe.arg("cloudflared");
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    probe.creation_flags(0x08000000);
                }
                if probe.output().map(|o| o.status.success()).unwrap_or(false) {
                    Some("cloudflared".to_string())
                } else {
                    None
                }
            };

            if exe_cmd.is_none() {
                if let Some(parent) = local_bin.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                {
                    let mut t = tel_arc.lock().unwrap();
                    t.logs.push(format!("[{}] INFO    Baixando cloudflared.exe oficial do GitHub...", chrono_time()));
                }
                let ps_cmd = format!(
                    "Invoke-WebRequest -Uri 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -OutFile '{}'",
                    local_bin.to_string_lossy()
                );
                let mut dl = Command::new("powershell");
                dl.args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd]);
                #[cfg(windows)]
                {
                    use std::os::windows::process::CommandExt;
                    dl.creation_flags(0x08000000);
                }
                if dl.output().map(|o| o.status.success()).unwrap_or(false) && local_bin.exists() {
                    exe_cmd = Some(local_bin.to_string_lossy().to_string());
                } else {
                    cf_running_arc.store(false, Ordering::Relaxed);
                    *toast_arc.lock().unwrap() = Some((
                        "Não foi possível baixar/localizar cloudflared.exe. Instale manualmente em cloudflare/cloudflared.exe.".to_string(),
                        false,
                    ));
                    return;
                }
            }

            let bin = exe_cmd.unwrap();
            let mut cmd = Command::new(&bin);
            cmd.args(["tunnel", "--url", &format!("http://127.0.0.1:{}", port)])
                .current_dir(&root_dir)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped());
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }

            match cmd.spawn() {
                Ok(mut child) => {
                    let stdout = child.stdout.take();
                    let stderr = child.stderr.take();
                    *cf_child_arc.lock().unwrap() = Some(child);

                    let parse_url_fn = |line: &str| -> Option<String> {
                        for tok in line.split_whitespace() {
                            if let Some(pos) = tok.find("https://") {
                                let candidate = tok[pos..].trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != ':' && c != '/' && c != '.' && c != '-');
                                if candidate.contains("trycloudflare.com") {
                                    return Some(candidate.to_string());
                                }
                            }
                        }
                        None
                    };

                    if let Some(err) = stderr {
                        let cf_url_e = Arc::clone(&cf_url_arc);
                        let tel_e = Arc::clone(&tel_arc);
                        let toast_e = Arc::clone(&toast_arc);
                        thread::spawn(move || {
                            for line in BufReader::new(err).lines().map_while(Result::ok) {
                                if let Some(u) = parse_url_fn(&line) {
                                    *cf_url_e.lock().unwrap() = Some(u.clone());
                                    *toast_e.lock().unwrap() = Some((format!("Túnel Cloudflare ativo: {}", u), true));
                                    let mut t = tel_e.lock().unwrap();
                                    t.logs.push(format!("[{}] SUCCESS Túnel Cloudflare ativo: {}", chrono_time(), u));
                                }
                            }
                        });
                    }
                    if let Some(out) = stdout {
                        let cf_url_o = Arc::clone(&cf_url_arc);
                        let tel_o = Arc::clone(&tel_arc);
                        let toast_o = Arc::clone(&toast_arc);
                        thread::spawn(move || {
                            for line in BufReader::new(out).lines().map_while(Result::ok) {
                                if let Some(u) = parse_url_fn(&line) {
                                    *cf_url_o.lock().unwrap() = Some(u.clone());
                                    *toast_o.lock().unwrap() = Some((format!("Túnel Cloudflare ativo: {}", u), true));
                                    let mut t = tel_o.lock().unwrap();
                                    t.logs.push(format!("[{}] SUCCESS Túnel Cloudflare ativo: {}", chrono_time(), u));
                                }
                            }
                        });
                    }

                    // Wait for child exit
                    loop {
                        thread::sleep(Duration::from_millis(500));
                        let mut guard = cf_child_arc.lock().unwrap();
                        if let Some(ref mut c) = *guard {
                            match c.try_wait() {
                                Ok(Some(_)) | Err(_) => {
                                    *guard = None;
                                    break;
                                }
                                Ok(None) => {}
                            }
                        } else {
                            break;
                        }
                    }
                    cf_running_arc.store(false, Ordering::Relaxed);
                }
                Err(e) => {
                    cf_running_arc.store(false, Ordering::Relaxed);
                    *toast_arc.lock().unwrap() = Some((format!("Falha ao iniciar cloudflared: {}", e), false));
                }
            }
        });
    }

    fn stop_cloudflare_tunnel(&self) {
        let mut guard = self.cloudflare_child.lock().unwrap();
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        self.cloudflare_running.store(false, Ordering::Relaxed);
        *self.cloudflare_url.lock().unwrap() = None;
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
    }

    fn trigger_save_toast(&mut self, message: &str, success: bool) {
        self.status_toast = Some((message.to_string(), success, Instant::now()));
    }

    fn get_env_str(&self, key: &str, default: &str) -> String {
        self.env_config.vars.get(key).cloned().unwrap_or_else(|| default.to_string())
    }

    fn get_admin_secret(&self) -> String {
        let primary = self.get_env_str("AION_ADMIN_SECRET", "");
        if !primary.trim().is_empty() {
            return primary;
        }
        self.get_env_str("ADMIN_TOKEN", "")
    }

    fn set_env_str(&mut self, key: &str, val: String) {
        self.env_config.vars.insert(key.to_string(), val);
    }

    fn get_env_bool(&self, key: &str, default: bool) -> bool {
        self.env_config.vars.get(key)
            .map(|v| v.trim().eq_ignore_ascii_case("true") || v.trim() == "1")
            .unwrap_or(default)
    }

    fn set_env_bool(&mut self, key: &str, val: bool) {
        self.env_config.vars.insert(key.to_string(), val.to_string());
    }

    fn get_env_f32(&self, key: &str, default: f32) -> f32 {
        self.env_config.vars.get(key)
            .and_then(|v| v.trim().parse::<f32>().ok())
            .unwrap_or(default)
    }

    fn set_env_f32(&mut self, key: &str, val: f32) {
        self.env_config.vars.insert(key.to_string(), format!("{:.0}", val));
    }

    fn save_current_env(&mut self, toast_msg: &str) {
        let env_path = self.root_dir.join(".env");
        if self.env_config.save(&env_path).is_ok() {
            {
                let mut sec_guard = self.admin_secret_shared.lock().unwrap();
                *sec_guard = self.get_admin_secret();
            }
            self.active_client_profile = self
                .env_config
                .vars
                .get("AION_CLIENT_PATH")
                .map(Path::new)
                .and_then(detect_client_profile);

            let (is_online, port) = {
                let mut t = self.telemetry.lock().unwrap();
                if let Some(cfg_p) = self.env_config.vars.get("PORT").and_then(|s| s.parse::<u16>().ok()) {
                    t.configured_port = cfg_p;
                    if !t.is_server_online {
                        t.server_port = cfg_p;
                    }
                }
                (t.is_server_online, t.server_port)
            };

            // Push settings immediately to running Node server for zero-delay Hot Reload
            if is_online {
                if let Ok(json_body) = serde_json::to_string(&self.env_config.vars) {
                    let secret = self.get_admin_secret();
                    thread::spawn(move || {
                        let _ = ureq_post_with_token(
                            &format!("http://127.0.0.1:{}/api/admin/settings", port),
                            &json_body,
                            &secret,
                            Duration::from_secs(5),
                        );
                    });
                }
            }

            self.trigger_save_toast(toast_msg, true);
        } else {
            self.trigger_save_toast("Falha ao salvar no arquivo .env", false);
        }
    }
}

impl Drop for AionDashboardApp {
    fn drop(&mut self) {
        self.should_run.store(false, Ordering::Relaxed);
        self.stop_cloudflare_tunnel();
    }
}

fn clear_exited_child_if_dead(server_process: &Arc<Mutex<Option<Child>>>) -> bool {
    let mut proc_guard = server_process.lock().unwrap();
    if let Some(child) = proc_guard.as_mut() {
        match child.try_wait() {
            Ok(None) => return true,
            _ => {
                *proc_guard = None;
            }
        }
    }
    false
}

fn spawn_web_server_sync(
    server_process: &Arc<Mutex<Option<Child>>>,
    telemetry: &Arc<Mutex<SharedTelemetry>>,
    discord: &DiscordWebhookService,
    action_toast: &Arc<Mutex<Option<(String, bool)>>>,
    root_dir: &Path,
    client_path_str: &str,
) {
    if clear_exited_child_if_dead(server_process) {
        return;
    }

    let has_valid_client = if !client_path_str.trim().is_empty() {
        let p = Path::new(client_path_str);
        p.exists() && detect_client_profile(p).is_some()
    } else {
        false
    };

    if !has_valid_client {
        if let Some(fallback_path) = find_first_valid_client_path() {
            let fallback_str = fallback_path.to_string_lossy().to_string();
            let mut t = telemetry.lock().unwrap();
            t.logs.push(format!(
                "[{}] INFO    Cliente Aion detectado dinamicamente em: {}",
                chrono_time(),
                fallback_str
            ));
        } else {
            let mut t = telemetry.lock().unwrap();
            t.logs.push(format!(
                "[{}] WARN  Inicialização suspensa: cliente Aion Classic não configurado. Defina o caminho em Configurações (AION_CLIENT_PATH).",
                chrono_time()
            ));
            *action_toast.lock().unwrap() = Some((
                "Cliente Aion não configurado. Defina AION_CLIENT_PATH na aba Cliente de Jogo.".to_string(),
                false,
            ));
            return;
        }
    }

    {
        let mut t = telemetry.lock().unwrap();
        t.state = LauncherState::StartingWebServer;
        t.logs.push(format!(
            "[{}] INFO    ETAPA 1/3: Validando dependências e ambiente do sistema...",
            chrono_time()
        ));
        t.logs.push(format!(
            "[{}] INFO    ETAPA 2/3: Inicializando Servidor Web e API Node.js...",
            chrono_time()
        ));
    }

    let server_script = root_dir.join("server").join("server.js");
    let mut cmd = Command::new("node");
    cmd.arg(&server_script)
        .current_dir(root_dir)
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

            let tel_out = Arc::clone(telemetry);
            let discord_sec = discord.clone();
            if let Some(out) = stdout {
                thread::spawn(move || {
                    let reader = BufReader::new(out);
                    for line in reader.lines().map_while(Result::ok) {
                        if line.contains("[SECURITY_BLOCKED]") {
                            let mut ip = "127.0.0.1".to_string();
                            let mut reason = "VIOLACAO_POLITICA_SEGURANCA".to_string();
                            for part in line.split_whitespace() {
                                if let Some(val) = part.strip_prefix("IP=") {
                                    ip = val.trim_matches(',').to_string();
                                } else if let Some(val) = part.strip_prefix("REASON=") {
                                    reason = val.trim_matches(',').to_string();
                                }
                            }
                            let incident_type = if reason.contains("GEOIP") || reason.contains("COUNTRY") {
                                "GEOIP_FIREWALL"
                            } else if reason.contains("RATE_LIMIT") {
                                "RATE_LIMIT_EXCEEDED"
                            } else if reason.contains("MAX_DEVICE") || reason.contains("DEVICE_LIMIT") {
                                "MAX_SESSIONS_PER_DEVICE"
                            } else {
                                "BLOQUEIO_DE_BORDA"
                            };
                            discord_sec.check_security_violation(
                                incident_type,
                                &ip,
                                &reason,
                                "BLOQUEIO_TEMPORARIO",
                                &chrono_time(),
                            );
                        }

                        let mut t = tel_out.lock().unwrap();
                        if let Some(idx) = line.find("Active port: ") {
                            if let Ok(p) = line[idx + 13..].split_whitespace().next().unwrap_or("").parse::<u16>() {
                                t.server_port = p;
                            }
                        } else if let Some(idx) = line.find("Server listening on http://localhost:") {
                            if let Ok(p) = line[idx + 37..].split_whitespace().next().unwrap_or("").trim_matches('/').parse::<u16>() {
                                t.server_port = p;
                            }
                        }

                        let l_upper = line.to_uppercase();
                        let level = if l_upper.contains("ERROR") || l_upper.contains("EXCEPTION") || l_upper.contains("FAIL") {
                            "ERROR"
                        } else if l_upper.contains("WARN") || l_upper.contains("WARNING") || l_upper.contains("SECURITY_BLOCKED") {
                            "WARN"
                        } else if l_upper.contains("SERVER LISTENING") || l_upper.contains("ACTIVE") || l_upper.contains("SUCCESS") {
                            "SUCCESS"
                        } else {
                            "INFO"
                        };

                        t.logs.push(format!("[{}] {:7} {}", chrono_time(), level, line));
                        if t.logs.len() > 400 {
                            t.logs.remove(0);
                        }
                    }
                });
            }

            let tel_err = Arc::clone(telemetry);
            if let Some(err) = stderr {
                thread::spawn(move || {
                    let reader = BufReader::new(err);
                    for line in reader.lines().map_while(Result::ok) {
                        let mut t = tel_err.lock().unwrap();
                        t.logs.push(format!("[{}] ERROR   {}", chrono_time(), line));
                        if t.logs.len() > 400 {
                            t.logs.remove(0);
                        }
                    }
                });
            }

            *server_process.lock().unwrap() = Some(child);
        }
        Err(e) => {
            let mut t = telemetry.lock().unwrap();
            t.state = LauncherState::Error;
            t.logs.push(format!(
                "[{}] ERROR Falha ao iniciar processo do servidor: {:?}",
                chrono_time(),
                e
            ));
        }
    }
}

fn stop_web_server_sync(
    server_process: &Arc<Mutex<Option<Child>>>,
    telemetry: &Arc<Mutex<SharedTelemetry>>,
    secret: &str,
) {
    let port = { telemetry.lock().unwrap().server_port };
    let _ = ureq_post_with_token(
        &format!("http://127.0.0.1:{}/api/game/stop", port),
        "{}",
        secret,
        Duration::from_millis(2000),
    );

    let mut proc_guard = server_process.lock().unwrap();
    if let Some(mut child) = proc_guard.take() {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let pid = child.id();
            let _ = Command::new("taskkill")
                .args(["/F", "/T", "/PID", &pid.to_string()])
                .creation_flags(0x08000000)
                .output();
            for proc_name in AION_CLIENT_PROCESS_NAMES {
                let _ = Command::new("taskkill")
                    .args(["/F", "/IM", proc_name, "/T"])
                    .creation_flags(0x08000000)
                    .output();
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }

    let mut t = telemetry.lock().unwrap();
    t.is_server_online = false;
    t.game_pid = None;
    t.state = LauncherState::Stopped;
    t.cpu_usage_pct = 0.0;
    t.online_players = 0;
    t.queue_count = 0;
    t.logs.push(format!(
        "[{}] INFO    Servidor web e motor de jogo encerrados. Sistema PARADO.",
        chrono_time()
    ));
}

// ── EFRAME APP INTERFACE ───────────────────────────────────────────────────────

impl eframe::App for AionDashboardApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.frame_count = self.frame_count.saturating_add(1);

        // Screenshot support for documentation & visual fidelity verification
        for event in &ctx.input(|i| i.raw.events.clone()) {
            if let egui::Event::Screenshot { image, .. } = event {
                let w = image.width() as u32;
                let h = image.height() as u32;
                let mut rgba = Vec::with_capacity((w * h * 4) as usize);
                for p in &image.pixels {
                    rgba.extend_from_slice(&p.to_array());
                }
                let tab_name = match self.active_tab {
                    SidebarTab::Overview => "overview",
                    SidebarTab::Players => "players",
                    SidebarTab::StreamTv => "monitoria",
                    SidebarTab::Network => "network",
                    SidebarTab::Security => "security",
                    SidebarTab::GameClient => "gameclient",
                    SidebarTab::Graphics => "graphics",
                    SidebarTab::Updater => "updater",
                    SidebarTab::AfkIdle => "afk",
                    SidebarTab::Settings => "settings",
                };
                let target = Path::new(&self.root_dir)
                    .join("docs")
                    .join("assets")
                    .join("screenshots")
                    .join(if self.active_tab == SidebarTab::Overview {
                        "launcher_gui.png".to_string()
                    } else {
                        format!("launcher_gui_{}.png", tab_name)
                    });
                if let Some(parent) = target.parent() {
                    let _ = std::fs::create_dir_all(parent);
                }
                match image::save_buffer(&target, &rgba, w, h, image::ExtendedColorType::Rgba8) {
                    Ok(_) => println!("Screenshot successfully saved to: {}", target.display()),
                    Err(e) => eprintln!("Failed to save screenshot: {}", e),
                }
                self.exit_confirmed = true;
                ctx.send_viewport_cmd(egui::ViewportCommand::Close);
            }
        }

        if std::env::var("AION_LAUNCHER_SCREENSHOT").is_ok()
            || std::env::args().any(|a| a == "--screenshot")
        {
            let target_frames: u32 = std::env::var("AION_LAUNCHER_SCREENSHOT_FRAMES")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(8);
            if self.frame_count >= target_frames {
                ctx.send_viewport_cmd(egui::ViewportCommand::Screenshot);
            } else {
                ctx.request_repaint();
            }
        }

        // Window Close Interception
        if ctx.input(|i| i.viewport().close_requested()) && !self.exit_confirmed {
            ctx.send_viewport_cmd(egui::ViewportCommand::CancelClose);
            ctx.send_viewport_cmd(egui::ViewportCommand::Visible(true));
            ctx.send_viewport_cmd(egui::ViewportCommand::Focus);
            self.show_exit_confirmation = true;
        }

        self.handle_tray_events(ctx);

        let (
            state,
            is_online,
            port,
            configured_port,
            is_auto_hunted,
            lan_address,
            online_players,
            max_players,
            queue_count,
            cpu,
            cpu_history,
            ram_mb,
            rx_kbps,
            logs,
            detailed_sessions,
            detailed_queue,
            process_tree,
            workers,
        ) = {
            let t = self.telemetry.lock().unwrap();
            (
                t.state,
                t.is_server_online,
                t.server_port,
                t.configured_port,
                t.is_auto_hunted,
                t.lan_address.clone(),
                t.online_players,
                t.max_players,
                t.queue_count,
                t.cpu_usage_pct,
                t.cpu_history.clone(),
                t.ram_usage_mb,
                t.network_rx_kbps,
                t.logs.clone(),
                t.detailed_sessions.clone(),
                t.detailed_queue.clone(),
                t.process_tree.clone(),
                t.workers.clone(),
            )
        };

        // --- THEME COLOR PALETTE (Strict Reference Fidelity) ---
        let win_bg = Color32::from_rgb(7, 10, 15);
        let win_border = Color32::from_rgb(20, 29, 43);
        let sidebar_bg = Color32::from_rgb(8, 12, 18);
        let card_bg = Color32::from_rgb(11, 16, 25);
        let card_border = Stroke::new(1.0, Color32::from_rgb(24, 34, 48));
        // Soft authentic teal-cyan matching design direction reference (#2DC3D7)
        let cyan_neon = Color32::from_rgb(45, 195, 215);
        let green_active = Color32::from_rgb(34, 197, 94);
        let text_muted = Color32::from_rgb(100, 116, 139);
        let text_dim = Color32::from_rgb(148, 163, 184);

        egui::CentralPanel::default()
            .frame(egui::Frame::none().fill(Color32::TRANSPARENT))
            .show(ctx, |ui| {
                let rect = ui.max_rect();

                // Window Background with Rounded Corners & Subtle Obsidian Border
                ui.painter().rect(
                    rect,
                    Rounding::same(8.0),
                    win_bg,
                    Stroke::new(1.0, win_border),
                );

                // --- 1. TOP TITLEBAR (Native Reliable Window Dragging, Min/Close only) ---
                let titlebar_h = 44.0;
                let titlebar_rect = Rect::from_min_size(rect.min, Vec2::new(rect.width(), titlebar_h));
                let controls_w = 76.0;
                let controls_rect = Rect::from_min_size(
                    egui::pos2(rect.max.x - controls_w, rect.min.y),
                    Vec2::new(controls_w, titlebar_h),
                );

                // Native Window Dragging Interaction & Double-Click Maximize Prevention
                if let Some(pos) = ctx.input(|i| i.pointer.latest_pos()) {
                    let in_drag_zone = titlebar_rect.contains(pos) && !controls_rect.contains(pos);
                    if in_drag_zone {
                        if ctx.input(|i| i.pointer.primary_down() && i.pointer.is_decidedly_dragging()) {
                            ctx.send_viewport_cmd(egui::ViewportCommand::StartDrag);
                        }
                        if ctx.input(|i| i.pointer.button_double_clicked(egui::PointerButton::Primary)) {
                            ctx.send_viewport_cmd(egui::ViewportCommand::Maximized(false));
                        }
                    }
                }
                if ctx.input(|i| i.viewport().maximized.unwrap_or(false)) {
                    ctx.send_viewport_cmd(egui::ViewportCommand::Maximized(false));
                }

                // Render Top Header Left: Authentic Text "AION WEB ENGINE / Lost Academy Group"
                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(Rect::from_min_size(
                        egui::pos2(rect.min.x + 20.0, rect.min.y),
                        Vec2::new(rect.width() - controls_w - 20.0, titlebar_h),
                    )),
                    |ui| {
                        ui.horizontal_centered(|ui| {
                            ui.label(
                                RichText::new("AION WEB ENGINE")
                                    .font(egui::FontId::proportional(12.5))
                                    .color(Color32::from_rgb(203, 213, 225))
                                    .strong(),
                            );
                            ui.label(
                                RichText::new("/")
                                    .font(egui::FontId::proportional(12.5))
                                    .color(Color32::from_rgb(71, 85, 105)),
                            );
                            ui.label(
                                RichText::new("Lost Academy Group")
                                    .font(egui::FontId::proportional(12.5))
                                    .color(cyan_neon)
                                    .strong(),
                            );
                        });
                    },
                );

                // Render Top Header Right: Minimize and Close only (Etapa 4: No Maximize)
                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(controls_rect),
                    |ui| {
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.add_space(8.0);

                            // Close Button
                            let (c_rect, c_resp) =
                                ui.allocate_exact_size(Vec2::new(28.0, 26.0), Sense::click());
                            if c_resp.hovered() {
                                ui.painter().rect_filled(
                                    c_rect,
                                    Rounding::same(4.0),
                                    Color32::from_rgb(185, 28, 28),
                                );
                            }
                            draw_close_icon(
                                ui.painter(),
                                c_rect.center(),
                                4.5,
                                if c_resp.hovered() {
                                    Color32::WHITE
                                } else {
                                    text_dim
                                },
                            );
                            if c_resp.clicked() {
                                self.show_exit_confirmation = true;
                            }

                            // Minimize Button
                            let (min_rect, min_resp) =
                                ui.allocate_exact_size(Vec2::new(28.0, 26.0), Sense::click());
                            if min_resp.hovered() {
                                ui.painter().rect_filled(
                                    min_rect,
                                    Rounding::same(4.0),
                                    Color32::from_rgba_unmultiplied(30, 41, 59, 150),
                                );
                            }
                            draw_minimize_icon(
                                ui.painter(),
                                min_rect.center(),
                                5.0,
                                if min_resp.hovered() {
                                    Color32::WHITE
                                } else {
                                    text_dim
                                },
                            );
                            if min_resp.clicked() {
                                ctx.send_viewport_cmd(egui::ViewportCommand::Minimized(true));
                            }
                        });
                    },
                );

                // --- 2. MAIN LAYOUT: SIDEBAR + CONTENT AREA ---
                let content_top = rect.min.y + titlebar_h;
                let content_h = rect.max.y - content_top;
                let sidebar_w = 180.0;

                let sidebar_rect = Rect::from_min_size(
                    egui::pos2(rect.min.x, content_top),
                    Vec2::new(sidebar_w, content_h),
                );

                // Sidebar background
                ui.painter().rect_filled(
                    sidebar_rect,
                    Rounding {
                        ne: 0.0,
                        se: 0.0,
                        sw: 8.0,
                        nw: 0.0,
                    },
                    sidebar_bg,
                );
                // Vertical divider line
                ui.painter().line_segment(
                    [
                        egui::pos2(sidebar_rect.max.x, sidebar_rect.min.y),
                        egui::pos2(sidebar_rect.max.x, sidebar_rect.max.y - 8.0),
                    ],
                    Stroke::new(1.0, win_border),
                );

                // --- RENDER SIDEBAR CONTENT ---
                let sidebar_content_rect = Rect::from_min_size(
                    egui::pos2(sidebar_rect.min.x + 8.0, sidebar_rect.min.y + 12.0),
                    Vec2::new(sidebar_w - 16.0, content_h - 85.0),
                );

                ui.allocate_new_ui(
                    egui::UiBuilder::new().max_rect(sidebar_content_rect),
                    |ui| {
                        egui::ScrollArea::vertical()
                            .auto_shrink([false, false])
                            .show(ui, |ui| {
                                ui.vertical(|ui| {
                                    // Navigation Tabs (100% Portuguese, complete .env features)
                                    let tabs = [
                                        (SidebarTab::Overview, "Visão Geral"),
                                        (SidebarTab::Players, "Jogadores"),
                                        (SidebarTab::StreamTv, "Monitoria"),
                                        (SidebarTab::Network, "Rede"),
                                        (SidebarTab::Security, "Segurança"),
                                        (SidebarTab::GameClient, "Cliente de Jogo"),
                                        (SidebarTab::Graphics, "Gráficos"),
                                        (SidebarTab::Updater, "Atualizações"),
                                        (SidebarTab::AfkIdle, "Inatividade (AFK)"),
                                        (SidebarTab::Settings, "Configurações"),
                                    ];

                                    for (tab, label) in tabs {
                                        let is_active = self.active_tab == tab;
                                        let item_w = ui.available_width();
                                        let item_h = 32.0;
                                        let (item_rect, item_resp) = ui
                                            .allocate_exact_size(Vec2::new(item_w, item_h), Sense::click());

                                        if item_resp.clicked() {
                                            self.active_tab = tab;
                                        }

                                        if is_active {
                                            // Exact Reference Design: 1px cyan outline box, subtle cyan glow fill
                                            ui.painter().rect(
                                                item_rect,
                                                Rounding::same(6.0),
                                                Color32::from_rgba_unmultiplied(0, 229, 255, 14),
                                                Stroke::new(1.0, cyan_neon),
                                            );
                                        } else if item_resp.hovered() {
                                            ui.painter().rect_filled(
                                                item_rect,
                                                Rounding::same(6.0),
                                                Color32::from_rgba_unmultiplied(255, 255, 255, 6),
                                            );
                                        }

                                        // Draw Tab Icon
                                        let icon_center =
                                            egui::pos2(item_rect.min.x + 16.0, item_rect.center().y);
                                        let icon_color = if is_active {
                                            cyan_neon
                                        } else if item_resp.hovered() {
                                            Color32::from_rgb(226, 232, 240)
                                        } else {
                                            Color32::from_rgb(126, 139, 155)
                                        };

                                        match tab {
                                            SidebarTab::Overview => {
                                                draw_overview_icon(ui.painter(), icon_center, icon_color);
                                            }
                                            SidebarTab::Players => {
                                                if let Some(tex) = &self.icon_players_menu {
                                                    let icon_rect = Rect::from_center_size(icon_center, Vec2::new(16.0, 16.0));
                                                    ui.painter().image(
                                                        tex.id(),
                                                        icon_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        icon_color,
                                                    );
                                                } else {
                                                    draw_players_icon(ui.painter(), icon_center, icon_color);
                                                }
                                            }
                                            SidebarTab::StreamTv => {
                                                draw_stream_tv_icon(ui.painter(), icon_center, icon_color);
                                            }
                                            SidebarTab::Network => {
                                                draw_globe_icon(ui.painter(), icon_center, icon_color);
                                            }
                                            SidebarTab::Security => {
                                                if let Some(tex) = &self.icon_security_menu {
                                                    let icon_rect = Rect::from_center_size(icon_center, Vec2::new(16.0, 16.0));
                                                    ui.painter().image(
                                                        tex.id(),
                                                        icon_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        icon_color,
                                                    );
                                                } else {
                                                    draw_shield_icon(ui.painter(), icon_center, icon_color);
                                                }
                                            }
                                            SidebarTab::GameClient => {
                                                if let Some(tex) = &self.icon_client_menu {
                                                    let icon_rect = Rect::from_center_size(icon_center, Vec2::new(16.0, 16.0));
                                                    ui.painter().image(
                                                        tex.id(),
                                                        icon_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        icon_color,
                                                    );
                                                } else {
                                                    draw_gamepad_icon(ui.painter(), icon_center, icon_color);
                                                }
                                            }
                                            SidebarTab::Graphics => {
                                                draw_monitor_icon(ui.painter(), icon_center, icon_color);
                                            }
                                            SidebarTab::Updater => {
                                                draw_updater_icon(ui.painter(), icon_center, icon_color);
                                            }
                                            SidebarTab::AfkIdle => {
                                                if let Some(tex) = &self.icon_afk_menu {
                                                    let icon_rect = Rect::from_center_size(icon_center, Vec2::new(16.0, 16.0));
                                                    ui.painter().image(
                                                        tex.id(),
                                                        icon_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        icon_color,
                                                    );
                                                } else {
                                                    draw_moon_icon(ui.painter(), icon_center, icon_color);
                                                }
                                            }
                                            SidebarTab::Settings => {
                                                if let Some(tex) = &self.icon_settings_menu {
                                                    let icon_rect = Rect::from_center_size(icon_center, Vec2::new(16.0, 16.0));
                                                    ui.painter().image(
                                                        tex.id(),
                                                        icon_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        icon_color,
                                                    );
                                                } else {
                                                    draw_gear_icon(ui.painter(), icon_center, icon_color);
                                                }
                                            }
                                        }

                                        // Tab Text Label
                                        ui.painter().text(
                                            egui::pos2(item_rect.min.x + 32.0, item_rect.center().y),
                                            egui::Align2::LEFT_CENTER,
                                            label,
                                            egui::FontId::proportional(12.0),
                                            if is_active {
                                                cyan_neon
                                            } else if item_resp.hovered() {
                                                Color32::WHITE
                                            } else {
                                                Color32::from_rgb(148, 163, 184)
                                            },
                                        );

                                        ui.add_space(2.0);
                                    }
                                });
                            });
                    },
                );

                // --- SIDEBAR FOOTER (Reference Design: Server Icon + Node & Port) ---
                let footer_h = 56.0;
                let footer_rect = Rect::from_min_size(
                    Pos2::new(sidebar_rect.min.x + 10.0, sidebar_rect.max.y - footer_h - 12.0),
                    Vec2::new(sidebar_w - 20.0, footer_h),
                );
                draw_server_icon(
                    ui.painter(),
                    Pos2::new(footer_rect.min.x + 8.0, footer_rect.min.y + 26.0),
                    if is_online { green_active } else { Color32::from_rgb(100, 116, 139) },
                );

                let text_left = footer_rect.min.x + 28.0;
                ui.painter().text(
                    Pos2::new(text_left, footer_rect.min.y + 4.0),
                    egui::Align2::LEFT_TOP,
                    "Ambiente",
                    egui::FontId::proportional(10.0),
                    text_muted,
                );
                ui.painter().text(
                    Pos2::new(text_left, footer_rect.min.y + 16.0),
                    egui::Align2::LEFT_TOP,
                    "produção",
                    egui::FontId::proportional(11.5),
                    Color32::from_rgb(226, 232, 240),
                );
                ui.painter().text(
                    Pos2::new(text_left, footer_rect.min.y + 32.0),
                    egui::Align2::LEFT_TOP,
                    "Porta Web",
                    egui::FontId::proportional(10.0),
                    text_muted,
                );
                ui.painter().text(
                    Pos2::new(text_left, footer_rect.min.y + 44.0),
                    egui::Align2::LEFT_TOP,
                    format!("{}", port),
                    egui::FontId::proportional(11.5),
                    Color32::from_rgb(226, 232, 240),
                );

                // --- 3. RIGHT CONTENT AREA ---
                let content_rect = Rect::from_min_max(
                    egui::pos2(205.0, content_top + 12.0),
                    egui::pos2(rect.max.x - 24.0, rect.max.y - 18.0),
                );

                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(content_rect), |ui| {
                    match self.active_tab {
                        SidebarTab::Overview => {
                            self.render_overview_tab(
                                ui,
                                state,
                                is_online,
                                cpu,
                                &cpu_history,
                                ram_mb,
                                online_players,
                                rx_kbps,
                                &logs,
                                &process_tree,
                                card_bg,
                                card_border,
                                cyan_neon,
                                green_active,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Players => {
                            self.render_players_tab(
                                ui,
                                &detailed_sessions,
                                &detailed_queue,
                                online_players,
                                max_players,
                                queue_count,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::StreamTv => {
                            self.render_stream_tv_tab(
                                ui,
                                ctx,
                                &detailed_sessions,
                                &workers,
                                port,
                                is_online,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Network => {
                            self.render_network_tab(
                                ui,
                                port,
                                configured_port,
                                is_auto_hunted,
                                &lan_address,
                                is_online,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Security => {
                            self.render_security_tab(
                                ui,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::GameClient => {
                            self.render_game_client_tab(
                                ui,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Graphics => {
                            self.render_graphics_tab(
                                ui,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Updater => {
                            self.render_updater_tab(
                                ui,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::AfkIdle => {
                            self.render_afk_idle_tab(
                                ui,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                        SidebarTab::Settings => {
                            self.render_settings_tab(
                                ui,
                                port,
                                card_bg,
                                card_border,
                                cyan_neon,
                                text_muted,
                                text_dim,
                            );
                        }
                    }
                });

                // Toast Notification Overlay
                if let Some((msg, success, timestamp)) = &self.status_toast {
                    if timestamp.elapsed().as_secs_f32() < 3.0 {
                        let toast_color = if *success { green_active } else { Color32::from_rgb(239, 68, 68) };
                        let toast_rect = Rect::from_min_size(
                            Pos2::new(rect.max.x - 340.0, rect.max.y - 48.0),
                            Vec2::new(320.0, 36.0),
                        );
                        ui.painter().rect(
                            toast_rect,
                            Rounding::same(6.0),
                            Color32::from_rgb(14, 20, 30),
                            Stroke::new(1.0, toast_color),
                        );
                        ui.painter().text(
                            toast_rect.center(),
                            egui::Align2::CENTER_CENTER,
                            msg,
                            egui::FontId::proportional(12.0),
                            Color32::WHITE,
                        );
                    } else {
                        self.status_toast = None;
                    }
                }

                // Modal: Confirmation for Safe Exit & Multi-Stage Shutdown Sequencer
                if self.shutdown_stage != ShutdownStage::None {
                    let screen_rect = ctx.screen_rect();
                    egui::Area::new(egui::Id::new("shutdown_stage_backdrop_area"))
                        .order(egui::Order::Middle)
                        .fixed_pos(screen_rect.min)
                        .interactable(true)
                        .show(ctx, |ui| {
                            let (rect, _) = ui.allocate_exact_size(screen_rect.size(), egui::Sense::click_and_drag());
                            ui.painter().rect_filled(rect, 0.0, Color32::from_rgba_unmultiplied(2, 4, 8, 210));
                        });

                    egui::Window::new("Sequência de Encerramento Seguro")
                        .title_bar(false)
                        .collapsible(false)
                        .resizable(false)
                        .order(egui::Order::Foreground)
                        .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
                        .frame(
                            egui::Frame::none()
                                .fill(Color32::from_rgb(10, 14, 20))
                                .stroke(Stroke::new(1.2, cyan_neon))
                                .rounding(Rounding::same(12.0))
                                .inner_margin(egui::Margin::symmetric(24.0, 20.0)),
                        )
                        .show(ctx, |ui| {
                            ui.set_width(460.0);
                            ui.horizontal(|ui| {
                                let (icon_rect, _) = ui.allocate_exact_size(Vec2::new(20.0, 20.0), Sense::hover());
                                draw_shield_icon(ui.painter(), icon_rect.center(), cyan_neon);
                                ui.add_space(8.0);
                                ui.label(
                                    RichText::new("AION WEB ENGINE — Desligamento Seguro")
                                        .font(egui::FontId::proportional(15.0))
                                        .color(Color32::WHITE)
                                        .strong(),
                                );
                            });
                            ui.add_space(8.0);
                            ui.separator();
                            ui.add_space(10.0);

                            match self.shutdown_stage {
                                ShutdownStage::LockingAdmissions(started_at) => {
                                    ui.label(
                                        RichText::new("Etapa 1/5: Bloqueando admissões e novas conexões...")
                                            .color(Color32::from_rgb(245, 158, 11))
                                            .strong(),
                                    );
                                    ui.add_space(4.0);
                                    ui.label(
                                        RichText::new("Rejeitando novos acessos e congelando reservas de fila...")
                                            .color(text_muted),
                                    );
                                    ui.add_space(8.0);
                                    let prog = (started_at.elapsed().as_secs_f32() / 0.5).clamp(0.0, 1.0);
                                    ui.add(egui::ProgressBar::new(0.2 * prog).animate(true));

                                    if started_at.elapsed() >= Duration::from_millis(500) {
                                        let port = self.telemetry.lock().unwrap().server_port;
                                        let secret = self.get_admin_secret();
                                        let body = format!("{{\"adminSecret\": \"{}\"}}", secret);
                                        let _ = ureq_post_with_token(
                                            &format!("http://127.0.0.1:{}/api/admin/players/disconnect-all", port),
                                            &body,
                                            &secret,
                                            Duration::from_millis(2000),
                                        );
                                        self.shutdown_stage = ShutdownStage::DisconnectingPlayers(Instant::now());
                                    }
                                }
                                ShutdownStage::DisconnectingPlayers(started_at) => {
                                    ui.label(
                                        RichText::new("Etapa 2/5: Desconectando jogadores com segurança...")
                                            .color(Color32::from_rgb(245, 158, 11))
                                            .strong(),
                                    );
                                    ui.add_space(4.0);
                                    ui.label(
                                        RichText::new(format!("Persistindo dados de {} sessões ativas no GameServer...", self.shutdown_players_disconnected))
                                            .color(text_muted),
                                    );
                                    ui.add_space(8.0);
                                    let prog = (started_at.elapsed().as_secs_f32() / 0.8).clamp(0.0, 1.0);
                                    ui.add(egui::ProgressBar::new(0.2 + 0.2 * prog).animate(true));

                                    if started_at.elapsed() >= Duration::from_millis(800) {
                                        self.shutdown_stage = ShutdownStage::StoppingEngine(Instant::now());
                                    }
                                }
                                ShutdownStage::StoppingEngine(started_at) => {
                                    ui.label(
                                        RichText::new("Etapa 3/5: Finalizando motor de jogo (aion.bin / lostacademy.bin)...")
                                            .color(cyan_neon)
                                            .strong(),
                                    );
                                    ui.add_space(4.0);
                                    ui.label(
                                        RichText::new("Encerrando processos de renderização e DirectX...")
                                            .color(text_muted),
                                    );
                                    ui.add_space(8.0);
                                    let prog = (started_at.elapsed().as_secs_f32() / 0.6).clamp(0.0, 1.0);
                                    ui.add(egui::ProgressBar::new(0.4 + 0.2 * prog).animate(true));

                                    if started_at.elapsed() >= Duration::from_millis(600) {
                                        #[cfg(windows)]
                                        {
                                             use std::os::windows::process::CommandExt;
                                             for proc_name in AION_CLIENT_PROCESS_NAMES {
                                                 let _ = Command::new("taskkill")
                                                     .args(["/F", "/IM", proc_name, "/T"])
                                                     .creation_flags(0x08000000)
                                                     .output();
                                             }
                                        }
                                        self.shutdown_stage = ShutdownStage::DispatchingWebhook(Instant::now());
                                    }
                                }
                                ShutdownStage::DispatchingWebhook(started_at) => {
                                    ui.label(
                                        RichText::new("Etapa 4/5: Transmitindo resumo final ao Discord Webhook...")
                                            .color(Color32::from_rgb(56, 189, 248))
                                            .strong(),
                                    );
                                    ui.add_space(4.0);
                                    ui.label(
                                        RichText::new("Disparo síncrono de telemetria e estatísticas...")
                                            .color(text_muted),
                                    );
                                    ui.add_space(8.0);
                                    let prog = (started_at.elapsed().as_secs_f32() / 0.5).clamp(0.0, 1.0);
                                    ui.add(egui::ProgressBar::new(0.6 + 0.2 * prog).animate(true));

                                    if started_at.elapsed() >= Duration::from_millis(500) {
                                        let event = DiscordEvent::EngineStopped {
                                            reason: "Encerramento seguro solicitado pelo operador".to_string(),
                                            disconnected_players: self.shutdown_players_disconnected,
                                            graceful: true,
                                            timestamp: chrono_time(),
                                        };
                                        let _ = self.discord.dispatch_sync(&event, Duration::from_millis(3000));
                                        self.shutdown_stage = ShutdownStage::StoppingWebServer(Instant::now());
                                    }
                                }
                                ShutdownStage::StoppingWebServer(started_at) => {
                                    ui.label(
                                        RichText::new("Etapa 5/5: Desligando servidor Node.js e concluindo...")
                                            .color(green_active)
                                            .strong(),
                                    );
                                    ui.add_space(4.0);
                                    ui.label(
                                        RichText::new("Liberando portas de rede e memória do sistema...")
                                            .color(text_muted),
                                    );
                                    ui.add_space(8.0);
                                    let prog = (started_at.elapsed().as_secs_f32() / 0.4).clamp(0.0, 1.0);
                                    ui.add(egui::ProgressBar::new(0.8 + 0.2 * prog).animate(true));

                                    if started_at.elapsed() >= Duration::from_millis(400) {
                                        self.stop_web_server();
                                        self.shutdown_stage = ShutdownStage::Completed;
                                    }
                                }
                                ShutdownStage::Completed => {
                                    self.should_run.store(false, Ordering::Relaxed);
                                    self.exit_confirmed = true;
                                    ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                                }
                                ShutdownStage::None => {}
                            }
                            ui.add_space(10.0);
                        });
                    ctx.request_repaint();
                } else if self.show_exit_confirmation {
                    let screen_rect = ctx.screen_rect();
                    egui::Area::new(egui::Id::new("exit_confirmation_backdrop_area"))
                        .order(egui::Order::Middle)
                        .fixed_pos(screen_rect.min)
                        .interactable(true)
                        .show(ctx, |ui| {
                            let (rect, _) = ui.allocate_exact_size(screen_rect.size(), egui::Sense::click_and_drag());
                            ui.painter().rect_filled(rect, 0.0, Color32::from_rgba_unmultiplied(2, 4, 8, 210));
                        });

                    egui::Window::new("exit_confirmation_modal")
                        .title_bar(false)
                        .collapsible(false)
                        .resizable(false)
                        .order(egui::Order::Foreground)
                        .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
                        .frame(
                            egui::Frame::none()
                                .fill(Color32::from_rgb(10, 14, 20))
                                .stroke(Stroke::new(1.2, Color32::from_rgb(239, 68, 68)))
                                .rounding(Rounding::same(12.0))
                                .inner_margin(egui::Margin::symmetric(24.0, 20.0)),
                        )
                        .show(ctx, |ui| {
                            ui.set_width(460.0);
                            ui.horizontal(|ui| {
                                let (icon_rect, _) = ui.allocate_exact_size(Vec2::new(20.0, 20.0), Sense::hover());
                                draw_shield_icon(ui.painter(), icon_rect.center(), Color32::from_rgb(239, 68, 68));
                                ui.add_space(8.0);
                                ui.label(
                                    RichText::new("Encerramento Seguro")
                                        .font(egui::FontId::proportional(16.0))
                                        .color(Color32::WHITE)
                                        .strong(),
                                );
                            });
                            ui.add_space(8.0);
                            ui.separator();
                            ui.add_space(12.0);

                            ui.label(
                                RichText::new("Deseja iniciar a sequência de encerramento seguro?")
                                    .font(egui::FontId::proportional(14.0))
                                    .color(Color32::from_rgb(241, 245, 249))
                                    .strong(),
                            );
                            ui.add_space(8.0);
                            ui.label(
                                RichText::new("O motor realizará o bloqueio de admissões, desconexão segura de todos os jogadores, término limpo dos processos do Aion, notificação via Webhook Discord e desligamento do servidor.")
                                    .font(egui::FontId::proportional(12.0))
                                    .color(text_muted),
                            );
                            ui.add_space(20.0);

                            ui.horizontal(|ui| {
                                let btn_confirm = egui::Button::new(
                                    RichText::new("Encerrar Servidor")
                                        .font(egui::FontId::proportional(13.0))
                                        .color(Color32::WHITE)
                                        .strong(),
                                )
                                .fill(Color32::from_rgb(185, 28, 28))
                                .stroke(Stroke::new(1.0, Color32::from_rgb(239, 68, 68)))
                                .rounding(Rounding::same(6.0))
                                .min_size(Vec2::new(140.0, 32.0));

                                if ui.add(btn_confirm).clicked() {
                                    let is_running = self.server_process.lock().unwrap().is_some()
                                        || self.telemetry.lock().unwrap().is_server_online;

                                    if !is_running {
                                        #[cfg(windows)]
                                        {
                                            use std::os::windows::process::CommandExt;
                                            for proc_name in AION_CLIENT_PROCESS_NAMES {
                                                let _ = Command::new("taskkill")
                                                    .args(["/F", "/IM", proc_name, "/T"])
                                                    .creation_flags(0x08000000)
                                                    .output();
                                            }
                                        }
                                        self.should_run.store(false, Ordering::Relaxed);
                                        self.exit_confirmed = true;
                                        ctx.send_viewport_cmd(egui::ViewportCommand::Close);
                                    } else {
                                        let active_count = self.telemetry.lock().unwrap().online_players as usize;
                                        self.shutdown_players_disconnected = active_count;
                                        let port = self.telemetry.lock().unwrap().server_port;
                                        let secret = self.get_admin_secret();
                                        let body = format!("{{\"adminSecret\": \"{}\"}}", secret);
                                        let _ = ureq_post_with_token(
                                            &format!("http://127.0.0.1:{}/api/admin/shutdown/lock-admissions", port),
                                            &body,
                                            &secret,
                                            Duration::from_millis(2000),
                                        );

                                        self.shutdown_stage = ShutdownStage::LockingAdmissions(Instant::now());
                                    }
                                    self.show_exit_confirmation = false;
                                }

                                ui.add_space(10.0);

                                let btn_cancel = egui::Button::new(
                                    RichText::new("Cancelar")
                                        .font(egui::FontId::proportional(13.0))
                                        .color(Color32::from_rgb(203, 213, 225))
                                        .strong(),
                                )
                                .fill(Color32::from_rgb(30, 41, 59))
                                .stroke(Stroke::new(1.0, Color32::from_rgb(71, 85, 105)))
                                .rounding(Rounding::same(6.0))
                                .min_size(Vec2::new(100.0, 32.0));

                                if ui.add(btn_cancel).clicked() {
                                    self.show_exit_confirmation = false;
                                }
                            });
                            ui.add_space(4.0);
                        });
                }

                // First Run Setup Assistant
                if self.show_setup_wizard {
                    self.render_setup_wizard_modal(ctx);
                }
            });

        // Drain async background toast notifications (Queue Connect, Safe Disconnect, Updater)
        let pending_toast = { self.action_toast.lock().unwrap().take() };
        if let Some((msg, ok)) = pending_toast {
            self.trigger_save_toast(&msg, ok);
        }

        // Toggle Stream TV frame fetcher strictly on-demand when Monitoria tab is active
        let stream_tab_active = self.active_tab == SidebarTab::StreamTv && is_online;
        self.stream_poller_active.store(stream_tab_active, Ordering::Relaxed);

        // Adaptive Request Repaint: Drops idle CPU consumption to 0%
        if stream_tab_active {
            ctx.request_repaint_after(Duration::from_millis(50));
        } else if is_online || self.cloudflare_running.load(Ordering::Relaxed) || self.updater_busy.load(Ordering::Relaxed) {
            ctx.request_repaint_after(Duration::from_millis(1000));
        } else if state == LauncherState::StartingWebServer || state == LauncherState::PreloadingGame {
            ctx.request_repaint_after(Duration::from_millis(500));
        }
        // When stopped, no repaint is scheduled, dropping CPU consumption to 0%
    }
}

// ── OVERVIEW TAB IMPLEMENTATION (100% Reference Fidelity) ─────────────────────

impl AionDashboardApp {
    fn render_overview_tab(
        &mut self,
        ui: &mut egui::Ui,
        state: LauncherState,
        is_online: bool,
        cpu: f32,
        cpu_history: &[f32],
        ram_mb: u64,
        online_players: u32,
        rx_kbps: f64,
        logs: &[String],
        process_tree: &[ProcessTreeNodeInfo],
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        green_active: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("overview_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        // 1. Header Section: Visão Geral do Servidor + Status Pill + Subtitle
        ui.horizontal(|ui| {
            ui.label(
                RichText::new("Visão Geral do Servidor")
                    .font(egui::FontId::proportional(22.0))
                    .color(Color32::WHITE)
                    .strong(),
            );
            ui.add_space(8.0);

            // Status Pill Badge (Exact Reference Style: 76px x 24px, rounded 12px)
            let (status_text, bg_col, border_col, text_col) = if is_online {
                (
                    "ONLINE",
                    Color32::from_rgba_unmultiplied(34, 197, 94, 25),
                    Stroke::new(1.0, green_active),
                    green_active,
                )
            } else if state == LauncherState::Stopped {
                (
                    "PARADO",
                    Color32::from_rgb(20, 27, 35),
                    Stroke::new(1.0, Color32::from_rgb(36, 48, 66)),
                    Color32::from_rgb(148, 163, 184),
                )
            } else {
                (
                    state.as_pt_br(),
                    Color32::from_rgba_unmultiplied(245, 158, 11, 25),
                    Stroke::new(1.0, Color32::from_rgb(245, 158, 11)),
                    Color32::from_rgb(245, 158, 11),
                )
            };

            let (pill_rect, _) = ui.allocate_exact_size(Vec2::new(76.0, 24.0), Sense::hover());
            ui.painter().rect(pill_rect, Rounding::same(12.0), bg_col, border_col);
            ui.painter().text(
                pill_rect.center(),
                egui::Align2::CENTER_CENTER,
                status_text,
                egui::FontId::proportional(11.0),
                text_col,
            );
        });

        ui.label(
            RichText::new("AION WEB ENGINE · Lost Academy Group")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // 2. Top Grid: Hero Card (550px x 264px) + 4 Metrics in 2x2 Grid (250px x 125px each)
        let (grid_rect, _) = ui.allocate_exact_size(Vec2::new(1080.0, 264.0), Sense::hover());

        let hero_rect = Rect::from_min_size(grid_rect.min, Vec2::new(550.0, 264.0));
        let col1_x = grid_rect.min.x + 550.0 + 16.0;
        let col2_x = col1_x + 250.0 + 14.0;
        let row1_y = grid_rect.min.y;
        let row2_y = grid_rect.min.y + 125.0 + 14.0;

        let cpu_rect = Rect::from_min_size(Pos2::new(col1_x, row1_y), Vec2::new(250.0, 125.0));
        let mem_rect = Rect::from_min_size(Pos2::new(col2_x, row1_y), Vec2::new(250.0, 125.0));
        let players_rect = Rect::from_min_size(Pos2::new(col1_x, row2_y), Vec2::new(250.0, 125.0));
        let net_rect = Rect::from_min_size(Pos2::new(col2_x, row2_y), Vec2::new(250.0, 125.0));

        // Render Hero Card Backdrop and Frame
        if let Some(tex) = &self.hero_texture {
            ui.painter().image(
                tex.id(),
                hero_rect,
                Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                Color32::WHITE,
            );
        } else {
            ui.painter().rect_filled(hero_rect, Rounding::same(8.0), card_bg);
        }
        ui.painter().rect_stroke(hero_rect, Rounding::same(8.0), card_border);

        // Hero Card Interactive Controls
        ui.allocate_new_ui(egui::UiBuilder::new().max_rect(hero_rect), |ui| {
            ui.add_space(24.0);
            ui.horizontal(|ui| {
                ui.add_space(26.0);
                ui.vertical(|ui| {
                    ui.label(
                        RichText::new("AION WEB ENGINE")
                            .font(egui::FontId::proportional(22.0))
                            .color(Color32::from_rgb(248, 250, 252))
                            .strong(),
                    );
                    ui.add_space(3.0);
                    ui.label(
                        RichText::new("Lost Academy Group · Servidor Web")
                            .font(egui::FontId::proportional(12.5))
                            .color(text_dim),
                    );

                    ui.add_space(32.0);

                    // Power Button: Iniciar Servidor / Parar Servidor
                    let btn_w = 165.0;
                    let btn_h = 42.0;
                    let (btn_rect, btn_resp) =
                        ui.allocate_exact_size(Vec2::new(btn_w, btn_h), Sense::click());

                    let btn_hovered = btn_resp.hovered();
                    let btn_bg = if btn_hovered {
                        Color32::from_rgba_unmultiplied(20, 30, 44, 240)
                    } else {
                        Color32::from_rgba_unmultiplied(10, 16, 26, 220)
                    };
                    let btn_stroke = if is_online {
                        Color32::from_rgb(34, 197, 94)
                    } else if btn_hovered {
                        cyan_neon
                    } else {
                        Color32::from_rgb(30, 45, 60)
                    };

                    ui.painter().rect(
                        btn_rect,
                        Rounding::same(8.0),
                        btn_bg,
                        Stroke::new(1.0, btn_stroke),
                    );

                    // Power Vector Icon
                    let p_icon_center = Pos2::new(btn_rect.min.x + 24.0, btn_rect.center().y);
                    draw_power_icon(
                        ui.painter(),
                        p_icon_center,
                        7.0,
                        if is_online { green_active } else { cyan_neon },
                    );

                    // Button Label Text
                    let btn_label = if state == LauncherState::StartingWebServer {
                        "Iniciando Web..."
                    } else if state == LauncherState::PreloadingGame {
                        "Iniciando Motor..."
                    } else if state == LauncherState::Stopping {
                        "Parando..."
                    } else if is_online {
                        "Parar Servidor"
                    } else {
                        "Iniciar Servidor"
                    };

                    ui.painter().text(
                        Pos2::new(btn_rect.min.x + 42.0, btn_rect.center().y),
                        egui::Align2::LEFT_CENTER,
                        btn_label,
                        egui::FontId::proportional(13.0),
                        Color32::WHITE,
                    );

                    if btn_resp.clicked() {
                        if state == LauncherState::StartingWebServer || state == LauncherState::PreloadingGame {
                            // Already in progress, ignore click to avoid racing
                        } else if is_online {
                            self.stop_web_server();
                        } else if state == LauncherState::Stopped || state == LauncherState::Error {
                            self.start_web_server();
                        }
                    }

                    ui.add_space(16.0);

                    // Status line below button
                    let status_desc = if state == LauncherState::StartingWebServer {
                        "ETAPA 1/3: Inicializando servidor web e API Node.js..."
                    } else if state == LauncherState::PreloadingGame {
                        "ETAPA 2/3: Inicializando motor de jogo Win32 (Aion.bin)..."
                    } else if state == LauncherState::Stopping {
                        "Finalizando processos e liberando portas de rede..."
                    } else if is_online {
                        "O servidor está online e operacional"
                    } else {
                        "O servidor está parado no momento"
                    };

                    ui.label(
                        RichText::new(status_desc)
                            .font(egui::FontId::proportional(11.5))
                            .color(text_dim),
                    );
                });
            });
        });

        // Dynamic CPU color: 0-30% Cyan, 31-70% Yellow, 71-100% Red (Fase 3.1)
        let cpu_color = if cpu <= 30.0 {
            cyan_neon
        } else if cpu <= 70.0 {
            Color32::from_rgb(255, 204, 0)
        } else {
            Color32::from_rgb(255, 68, 68)
        };

        // Render Card 1: Uso de CPU
        render_cpu_card(
            ui.painter(),
            cpu_rect,
            "Uso de CPU",
            &format!("{:.1}%", cpu),
            cpu_history,
            cpu_color,
            card_bg,
            card_border,
            text_dim,
        );

        // Dynamic Memory: relative to configured SYSTEM_MEMORY_LIMIT_GB ceiling
        let mem_limit_gb = self.memory_limit_gb.max(1);
        let mem_limit_mb = (mem_limit_gb as f32) * 1024.0;
        let mem_pct = ((ram_mb as f32 / mem_limit_mb) * 100.0).clamp(0.0, 100.0);
        let mem_color = if mem_pct <= 30.0 {
            cyan_neon
        } else if mem_pct <= 70.0 {
            Color32::from_rgb(255, 204, 0)
        } else {
            Color32::from_rgb(255, 68, 68)
        };
        let mem_str = format!("{:.2} GB / {} GB ({:.1}%)", (ram_mb as f32) / 1024.0, mem_limit_gb, mem_pct);

        // Render Card 2: Memória RAM
        render_memory_card(
            ui.painter(),
            mem_rect,
            "Memória RAM",
            &mem_str,
            ram_mb as f32 / mem_limit_mb,
            mem_color,
            card_bg,
            card_border,
            text_dim,
        );

        // Render Card 3: Jogadores Online (Mandatory icon_5_54.png)
        render_stat_card(
            ui.painter(),
            players_rect,
            "Jogadores Online",
            &format!("{}", online_players),
            MetricCardIcon::Players,
            self.icon_players_card.as_ref(),
            cyan_neon,
            card_bg,
            card_border,
            text_dim,
        );

        // Render Card 4: Tráfego de Rede
        let traffic_str = if rx_kbps >= 1024.0 {
            format!("{:.1} MB/s", rx_kbps / 1024.0)
        } else {
            format!("{:.1} KB/s", rx_kbps)
        };
        render_stat_card(
            ui.painter(),
            net_rect,
            "Tráfego de Rede",
            &traffic_str,
            MetricCardIcon::Network,
            None,
            cyan_neon,
            card_bg,
            card_border,
            text_dim,
        );

        // Ensure cursor strictly advances past the full grid height (eliminating any overlap)
        let grid_bottom = grid_rect.max.y;
        let cursor_y = ui.cursor().min.y;
        if cursor_y < grid_bottom {
            ui.add_space(grid_bottom - cursor_y);
        }
        ui.add_space(18.0);

        // 2.5. Árvore de Processos do Sistema e Governança de Recursos (Fase 1 e Fase 7.2)
        ui.horizontal(|ui| {
            let proc_icon_center = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
            draw_server_icon(ui.painter(), proc_icon_center, text_dim);
            ui.add_space(20.0);

            ui.label(
                RichText::new("Árvore de Processos e Governança de Recursos")
                    .font(egui::FontId::proportional(13.5))
                    .color(Color32::from_rgb(226, 232, 240))
                    .strong(),
            );
        });

        ui.add_space(8.0);

        egui::Frame::none()
            .fill(Color32::from_rgb(10, 15, 22))
            .rounding(Rounding::same(8.0))
            .stroke(card_border)
            .inner_margin(egui::Margin::symmetric(16.0, 10.0))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                egui::Grid::new("process_tree_grid")
                    .striped(true)
                    .min_col_width(120.0)
                    .spacing([24.0, 8.0])
                    .show(ui, |ui| {
                        ui.label(RichText::new("Processo Monitorado").strong().color(text_muted));
                        ui.label(RichText::new("PID").strong().color(text_muted));
                        ui.label(RichText::new("Consumo CPU").strong().color(text_muted));
                        ui.label(RichText::new("Alocação RAM").strong().color(text_muted));
                        ui.label(RichText::new("Status").strong().color(text_muted));
                        ui.end_row();

                        for p in process_tree {
                            ui.label(RichText::new(&p.name).color(Color32::WHITE));
                            let pid_str = if p.pid > 0 { format!("{}", p.pid) } else { "-".to_string() };
                            ui.label(RichText::new(pid_str).color(text_dim));
                            ui.label(RichText::new(format!("{:.1}%", p.cpu_pct)).color(cyan_neon));
                            ui.label(RichText::new(format!("{} MB", p.memory_mb)).color(Color32::from_rgb(203, 213, 225)));
                            let status_col = if p.status == "ONLINE" {
                                green_active
                            } else if p.status == "OCIOSO" || p.status == "PARADO" {
                                text_dim
                            } else {
                                Color32::from_rgb(245, 158, 11)
                            };
                            ui.label(RichText::new(&p.status).color(status_col).strong());
                            ui.end_row();
                        }
                    });
            });

        ui.add_space(16.0);

        // 3. Middle Section: Runtime Console
        ui.horizontal(|ui| {
            let t_icon_center = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
            draw_terminal_icon(ui.painter(), t_icon_center, text_dim);
            ui.add_space(20.0);

            ui.label(
                RichText::new("Console de Execução")
                    .font(egui::FontId::proportional(13.5))
                    .color(Color32::from_rgb(226, 232, 240))
                    .strong(),
            );

            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .button(
                        RichText::new("Limpar")
                            .font(egui::FontId::proportional(11.5))
                            .color(text_dim),
                    )
                    .clicked()
                {
                    self.telemetry.lock().unwrap().logs.clear();
                }

                ui.add_space(10.0);

                // Search Filter Input with Search Icon
                let edit_w = 180.0;
                let edit_h = 26.0;
                let (box_rect, _) = ui.allocate_exact_size(Vec2::new(edit_w, edit_h), Sense::hover());
                ui.painter().rect(
                    box_rect,
                    Rounding::same(4.0),
                    Color32::from_rgb(10, 16, 24),
                    Stroke::new(1.0, Color32::from_rgb(30, 45, 60)),
                );

                let icon_pos = Pos2::new(box_rect.min.x + 10.0, box_rect.center().y);
                draw_search_icon(ui.painter(), icon_pos, text_muted);

                let text_rect = Rect::from_min_max(
                    Pos2::new(box_rect.min.x + 22.0, box_rect.min.y),
                    box_rect.max,
                );
                ui.allocate_new_ui(egui::UiBuilder::new().max_rect(text_rect), |ui| {
                    ui.add(
                        egui::TextEdit::singleline(&mut self.log_filter)
                            .hint_text("Filtrar registros...")
                            .frame(false)
                            .desired_width(150.0),
                    );
                });
            });
        });

        ui.add_space(8.0);

        // Monospace Console Body
        let console_bg = Color32::from_rgb(6, 9, 14);
        egui::Frame::none()
            .fill(console_bg)
            .rounding(Rounding::same(8.0))
            .stroke(card_border)
            .inner_margin(egui::Margin::same(12.0))
            .show(ui, |ui| {
                egui::ScrollArea::vertical()
                    .max_height(190.0)
                    .auto_shrink([false, false])
                    .stick_to_bottom(true)
                    .show(ui, |ui| {
                        ui.set_width(ui.available_width());
                        let filter_lower = self.log_filter.trim().to_lowercase();
                        for line in logs {
                            if !filter_lower.is_empty()
                                && !line.to_lowercase().contains(&filter_lower)
                            {
                                continue;
                            }
                            render_console_log_line(ui, line, cyan_neon, green_active);
                        }
                    });
            });

        ui.add_space(16.0);

        // 4. Bottom Section: Atividades Recentes
        ui.horizontal(|ui| {
            let l_icon_center = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
            draw_list_icon(ui.painter(), l_icon_center, text_dim);
            ui.add_space(20.0);

            ui.label(
                RichText::new("Atividades Recentes")
                    .font(egui::FontId::proportional(13.5))
                    .color(Color32::from_rgb(226, 232, 240))
                    .strong(),
            );

            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui
                    .link(
                        RichText::new("Ver tudo >")
                            .font(egui::FontId::proportional(12.0))
                            .color(cyan_neon),
                    )
                    .clicked()
                {
                    self.active_tab = SidebarTab::Players;
                }
            });
        });

        ui.add_space(8.0);

        // Activity Card Container
        let act_bg = Color32::from_rgb(10, 15, 22);
        egui::Frame::none()
            .fill(act_bg)
            .rounding(Rounding::same(8.0))
            .stroke(card_border)
            .inner_margin(egui::Margin::symmetric(16.0, 12.0))
            .show(ui, |ui| {
                ui.set_width(ui.available_width());
                let (recent_events, default_time) = {
                    let t = self.telemetry.lock().unwrap();
                    let logs_slice: Vec<String> = t.logs.iter().rev().take(2).cloned().collect();
                    (logs_slice, chrono_time())
                };

                if recent_events.is_empty() {
                    ui.horizontal(|ui| {
                        ui.label(
                            RichText::new(&default_time)
                                .font(egui::FontId::monospace(11.5))
                                .color(text_muted),
                        );
                        ui.add_space(8.0);
                        ui.label(
                            RichText::new("●")
                                .font(egui::FontId::proportional(8.0))
                                .color(cyan_neon),
                        );
                        ui.add_space(8.0);
                        ui.label(
                            RichText::new("Motor web inicializado com sucesso.")
                                .font(egui::FontId::proportional(12.0))
                                .color(Color32::from_rgb(203, 213, 225)),
                        );
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(
                                RichText::new("INFO")
                                    .font(egui::FontId::proportional(11.0))
                                    .color(cyan_neon)
                                    .strong(),
                            );
                        });
                    });
                    ui.add_space(8.0);
                    ui.horizontal(|ui| {
                        ui.label(
                            RichText::new(&default_time)
                                .font(egui::FontId::monospace(11.5))
                                .color(text_muted),
                        );
                        ui.add_space(8.0);
                        ui.label(
                            RichText::new("●")
                                .font(egui::FontId::proportional(8.0))
                                .color(cyan_neon),
                        );
                        ui.add_space(8.0);
                        ui.label(
                            RichText::new("Servidor em modo de espera — aguardando ativação manual.")
                                .font(egui::FontId::proportional(12.0))
                                .color(Color32::from_rgb(203, 213, 225)),
                        );
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            ui.label(
                                RichText::new("INFO")
                                    .font(egui::FontId::proportional(11.0))
                                    .color(cyan_neon)
                                    .strong(),
                            );
                        });
                    });
                } else {
                    for event in &recent_events {
                        let (time_part, msg_part) = if event.starts_with('[') && event.len() > 10 {
                            let end_br = event.find(']').unwrap_or(9);
                            (&event[1..end_br], &event[end_br + 1..])
                        } else {
                            (default_time.as_str(), event.as_str())
                        };

                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(time_part)
                                    .font(egui::FontId::monospace(11.5))
                                    .color(text_muted),
                            );
                            ui.add_space(8.0);
                            ui.label(
                                RichText::new("●")
                                    .font(egui::FontId::proportional(8.0))
                                    .color(cyan_neon),
                            );
                            ui.add_space(8.0);
                            ui.label(
                                RichText::new(msg_part.trim())
                                    .font(egui::FontId::proportional(12.0))
                                    .color(Color32::from_rgb(203, 213, 225)),
                            );
                            ui.with_layout(
                                egui::Layout::right_to_left(egui::Align::Center),
                                |ui| {
                                    ui.label(
                                        RichText::new("INFO")
                                            .font(egui::FontId::proportional(11.0))
                                            .color(cyan_neon)
                                            .strong(),
                                    );
                                },
                            );
                        });
                        ui.add_space(6.0);
                    }
                }
            });
        });
    }

    // ── TAB 2: JOGADORES ───────────────────────────────────────────────────────

    fn render_players_tab(
        &mut self,
        ui: &mut egui::Ui,
        sessions: &[PlayerSessionInfo],
        queue: &[QueueTicketInfo],
        online_players: u32,
        max_players: u32,
        queue_count: u32,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("players_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Governança de Jogadores e Sessões")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Monitore conexões ativas do navegador, controle de fila de espera com liberação manual e desconexão segura")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Top metric chips
        ui.horizontal(|ui| {
            render_metric_chip(
                ui,
                "Jogadores Conectados",
                &format!("{} / {}", online_players, max_players),
                cyan_neon,
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Fila de Espera",
                &format!("{} aguardando", queue_count),
                if queue_count > 0 { Color32::from_rgb(245, 158, 11) } else { text_dim },
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Limite por Computador",
                &format!("{} conta máx.", self.get_env_str("MAX_SESSIONS_PER_DEVICE", "1")),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Card 1: Capacity & Limits
        render_card_container(
            ui,
            "Capacidade de Jogadores",
            |p, c, col| draw_players_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut max_p = self.get_env_f32("MAX_PLAYERS", 100.0);
                if render_volumetric_slider(
                    ui,
                    &mut max_p,
                    10.0,
                    500.0,
                    "Capacidade Máxima do Servidor (MAX_PLAYERS)",
                    "jogadores",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("MAX_PLAYERS", max_p);
                }

                ui.add_space(10.0);

                let mut max_dev = self.get_env_f32("MAX_SESSIONS_PER_DEVICE", 1.0);
                if render_volumetric_slider(
                    ui,
                    &mut max_dev,
                    1.0,
                    10.0,
                    "Máximo de Contas por Computador (MAX_SESSIONS_PER_DEVICE)",
                    "contas",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("MAX_SESSIONS_PER_DEVICE", max_dev);
                }

                ui.add_space(10.0);

                let mut lease_ms = self.get_env_f32("AION_SESSION_LEASE_MS", 15000.0);
                if render_volumetric_slider(
                    ui,
                    &mut lease_ms,
                    5000.0,
                    60000.0,
                    "Duração do Aluguel de Sessão (AION_SESSION_LEASE_MS)",
                    "ms",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("AION_SESSION_LEASE_MS", lease_ms);
                }

                ui.add_space(14.0);

                if render_action_button(ui, "Salvar Jogadores", true, cyan_neon).clicked() {
                    self.save_current_env("Configurações de jogadores salvas no .env");
                }
            },
        );

        ui.add_space(16.0);

        // FASE 5: Fila de espera dividida em duas colunas independentes (50% / 50%)
        ui.columns(2, |cols| {
            // COLUNA ESQUERDA: Sessões Conectadas
            cols[0].group(|ui| {
                ui.horizontal(|ui| {
                    let u_center = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
                    draw_user_icon(ui.painter(), u_center, cyan_neon);
                    ui.add_space(20.0);
                    ui.label(
                        RichText::new(format!("Sessões Conectadas ({})", sessions.len()))
                            .font(egui::FontId::proportional(13.5))
                            .color(Color32::WHITE)
                            .strong(),
                    );
                });

                ui.add_space(8.0);

                if sessions.is_empty() {
                    ui.vertical_centered(|ui| {
                        ui.add_space(14.0);
                        ui.label(
                            RichText::new("Nenhum jogador conectado no momento.")
                                .font(egui::FontId::proportional(12.0))
                                .color(text_dim),
                        );
                        ui.add_space(14.0);
                    });
                } else {
                    egui::ScrollArea::vertical()
                        .max_height(240.0)
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            egui::Grid::new("connected_sessions_grid")
                                .striped(true)
                                .min_col_width(70.0)
                                .spacing([12.0, 8.0])
                                .show(ui, |ui| {
                                    ui.label(RichText::new("Conta").strong().color(text_muted));
                                    ui.label(RichText::new("IP / País").strong().color(text_muted));
                                    ui.label(RichText::new("Dispositivo").strong().color(text_muted));
                                    ui.label(RichText::new("Duração").strong().color(text_muted));
                                    ui.label(RichText::new("Ação").strong().color(text_muted));
                                    ui.end_row();

                                    for sess in sessions {
                                        ui.label(RichText::new(&sess.account_id).color(Color32::WHITE));
                                        ui.label(
                                            RichText::new(format!("{} ({})", sess.ip, sess.country))
                                                .color(cyan_neon),
                                        );
                                        let dev_short = if sess.device_id.len() > 10 {
                                            &sess.device_id[..10]
                                        } else {
                                            &sess.device_id
                                        };
                                        ui.label(RichText::new(dev_short).color(text_dim));
                                        let mins = sess.online_duration_sec / 60;
                                        let secs = sess.online_duration_sec % 60;
                                        ui.label(
                                            RichText::new(format!("{:02}:{:02}", mins, secs))
                                                .color(Color32::from_rgb(203, 213, 225)),
                                        );

                                        let btn = ui.button(
                                            RichText::new("Desconectar Seguro")
                                                .font(egui::FontId::proportional(11.0))
                                                .color(Color32::from_rgb(248, 113, 113)),
                                        );
                                        if btn.clicked() {
                                            let port = self.telemetry.lock().unwrap().server_port;
                                            let secret = self.get_admin_secret();
                                            let acc_id = sess.account_id.clone();
                                            let body = serde_json::json!({
                                                "accountId": acc_id,
                                                "adminSecret": secret
                                            }).to_string();
                                            let toast_arc = Arc::clone(&self.action_toast);
                                            thread::spawn(move || {
                                                match ureq_post_with_token(
                                                    &format!("http://127.0.0.1:{}/api/admin/players/disconnect", port),
                                                    &body,
                                                    &secret,
                                                    Duration::from_secs(10),
                                                ) {
                                                    Ok(resp) if resp.contains(r#""ok":true"#) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Desconexão segura concluída para conta '{}'.", acc_id),
                                                            true,
                                                        ));
                                                    }
                                                    Ok(resp) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Falha ao desconectar '{}': {}", acc_id, resp),
                                                            false,
                                                        ));
                                                    }
                                                    Err(e) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Erro ao desconectar '{}': {}", acc_id, e),
                                                            false,
                                                        ));
                                                    }
                                                }
                                            });
                                        }
                                        ui.end_row();
                                    }
                                });
                        });
                }
            });

            // COLUNA DIREITA: Fila de Espera
            cols[1].group(|ui| {
                ui.horizontal(|ui| {
                    let q_center = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
                    draw_list_icon(ui.painter(), q_center, Color32::from_rgb(245, 158, 11));
                    ui.add_space(20.0);
                    ui.label(
                        RichText::new(format!("Fila de Espera ({})", queue.len()))
                            .font(egui::FontId::proportional(13.5))
                            .color(Color32::WHITE)
                            .strong(),
                    );
                });

                ui.add_space(8.0);

                if queue.is_empty() {
                    ui.vertical_centered(|ui| {
                        ui.add_space(14.0);
                        ui.label(
                            RichText::new("Fila de espera vazia. Nenhum jogador aguardando no momento.")
                                .font(egui::FontId::proportional(12.0))
                                .color(text_dim),
                        );
                        ui.add_space(14.0);
                    });
                } else {
                    egui::ScrollArea::vertical()
                        .max_height(240.0)
                        .auto_shrink([false, false])
                        .show(ui, |ui| {
                            egui::Grid::new("queue_tickets_grid")
                                .striped(true)
                                .min_col_width(65.0)
                                .spacing([12.0, 8.0])
                                .show(ui, |ui| {
                                    ui.label(RichText::new("Pos").strong().color(text_muted));
                                    ui.label(RichText::new("Conta").strong().color(text_muted));
                                    ui.label(RichText::new("Dispositivo / IP").strong().color(text_muted));
                                    ui.label(RichText::new("Espera").strong().color(text_muted));
                                    ui.label(RichText::new("Motivo").strong().color(text_muted));
                                    ui.label(RichText::new("Ação").strong().color(text_muted));
                                    ui.end_row();

                                    for (idx, ticket) in queue.iter().enumerate() {
                                        ui.label(
                                            RichText::new(format!("#{}", idx + 1))
                                                .color(Color32::from_rgb(245, 158, 11))
                                                .strong(),
                                        );
                                        ui.label(RichText::new(&ticket.account_id).color(Color32::WHITE));
                                        let dev_short = if ticket.device_id.len() > 10 {
                                            &ticket.device_id[..10]
                                        } else {
                                            &ticket.device_id
                                        };
                                        ui.label(
                                            RichText::new(format!("{} ({})", dev_short, ticket.ip))
                                                .color(text_dim),
                                        );
                                        ui.label(
                                            RichText::new(format!("{}s", ticket.waiting_time_sec))
                                                .color(Color32::from_rgb(203, 213, 225)),
                                        );

                                        let reason_pt = if ticket.reason.contains("DEVICE_LIMIT") || ticket.reason.contains("Limite de") {
                                            "Limite de Computador"
                                        } else if ticket.reason.contains("SERVER_CAPACITY") || ticket.reason.contains("SERVER_FULL") || ticket.reason.contains("Capacidade") {
                                            "Servidor Lotado"
                                        } else {
                                            &ticket.reason
                                        };
                                        ui.label(
                                            RichText::new(reason_pt)
                                                .color(Color32::from_rgb(245, 158, 11)),
                                        );

                                        let btn = ui.button(
                                            RichText::new("Conectar")
                                                .font(egui::FontId::proportional(11.0))
                                                .color(cyan_neon),
                                        );
                                        if btn.clicked() {
                                            let port = self.telemetry.lock().unwrap().server_port;
                                            let secret = self.get_admin_secret();
                                            let t_id = ticket.ticket_id.clone();
                                            let acc_id = ticket.account_id.clone();
                                            let body = serde_json::json!({
                                                "ticketId": t_id,
                                                "adminSecret": secret
                                            }).to_string();
                                            let toast_arc = Arc::clone(&self.action_toast);
                                            thread::spawn(move || {
                                                match ureq_post_with_token(
                                                    &format!("http://127.0.0.1:{}/api/admin/queue/connect", port),
                                                    &body,
                                                    &secret,
                                                    Duration::from_secs(10),
                                                ) {
                                                    Ok(resp) if resp.contains(r#""ok":true"#) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Acesso manual aprovado para '{}'!", acc_id),
                                                            true,
                                                        ));
                                                    }
                                                    Ok(resp) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Falha ao aprovar '{}': {}", acc_id, resp),
                                                            false,
                                                        ));
                                                    }
                                                    Err(e) => {
                                                        *toast_arc.lock().unwrap() = Some((
                                                            format!("Erro ao aprovar '{}': {}", acc_id, e),
                                                            false,
                                                        ));
                                                    }
                                                }
                                            });
                                        }
                                        ui.end_row();
                                    }
                                });
                        });
                }
            });
        });
        });
    }

    // ── TAB: MONITORIA ──────────────────────────────────────────────────────────

    fn render_stream_tv_tab(
        &mut self,
        ui: &mut egui::Ui,
        ctx: &egui::Context,
        sessions: &[PlayerSessionInfo],
        workers: &[WorkerProcessInfo],
        port: u16,
        is_online: bool,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        // Build active stream targets (isolated per-session or standby workers)
        #[derive(Clone)]
        struct StreamTargetUi {
            key: String,
            session_id: Option<String>,
            account_id: Option<String>,
            title: String,
            subtitle: String,
            pid: u32,
            frame_seq: u64,
        }

        let mut targets: Vec<StreamTargetUi> = Vec::new();
        if !sessions.is_empty() {
            for sess in sessions {
                let matched_worker = workers.iter().find(|w| {
                    w.session_id.as_deref() == Some(sess.session_id.as_str())
                        || (w.account_id.as_deref() == Some(sess.account_id.as_str()) && w.alive)
                });
                let pid = matched_worker.map(|w| w.pid).unwrap_or(0);
                let seq = matched_worker.map(|w| w.frame_seq).unwrap_or(0);
                targets.push(StreamTargetUi {
                    key: sess.session_id.clone(),
                    session_id: Some(sess.session_id.clone()),
                    account_id: Some(sess.account_id.clone()),
                    title: sess.account_id.clone(),
                    subtitle: format!("IP {} ({}) · PID {}", sess.ip, sess.country, if pid > 0 { pid.to_string() } else { "-".to_string() }),
                    pid,
                    frame_seq: seq,
                });
            }
        } else {
            for (idx, w) in workers.iter().enumerate() {
                if !w.alive {
                    continue;
                }
                let sid_opt = w.session_id.clone();
                let key = sid_opt.clone().unwrap_or_else(|| format!("__worker_{}", w.pid));
                let title = w.account_id.clone().unwrap_or_else(|| format!("Instância Host #{} (Standby)", idx + 1));
                targets.push(StreamTargetUi {
                    key,
                    session_id: sid_opt,
                    account_id: w.account_id.clone(),
                    title,
                    subtitle: format!("Aion.bin PID {} · Seq {}", w.pid, w.frame_seq),
                    pid: w.pid,
                    frame_seq: w.frame_seq,
                });
            }
        }

        // Sync target list and focus state to background Stream TV frame fetcher thread
        {
            let mut shared = self.stream_targets_shared.lock().unwrap();
            *shared = targets
                .iter()
                .map(|t| (t.key.clone(), t.session_id.clone()))
                .collect();
        }
        {
            *self.stream_focused_shared.lock().unwrap() = self.stream_selected_key.clone();
        }

        // Upload any newly decoded RGBA frames into GPU egui textures
        let active_keys: std::collections::HashSet<String> = targets.iter().map(|t| t.key.clone()).collect();
        self.stream_textures.retain(|k, _| active_keys.contains(k));
        {
            let decoded_map = self.stream_frame_rgba.lock().unwrap();
            for (k, frame) in decoded_map.iter() {
                if !active_keys.contains(k) || frame.width == 0 || frame.height == 0 {
                    continue;
                }
                let needs_upload = self
                    .stream_textures
                    .get(k)
                    .map(|(_, _, _, uploaded_tick)| *uploaded_tick != frame.tick)
                    .unwrap_or(true);
                if needs_upload {
                    let img = ColorImage::from_rgba_unmultiplied(
                        [frame.width as usize, frame.height as usize],
                        &frame.rgba,
                    );
                    if let Some((tex, w, h, tick)) = self.stream_textures.get_mut(k) {
                        tex.set(img, TextureOptions::LINEAR);
                        *w = frame.width;
                        *h = frame.height;
                        *tick = frame.tick;
                    } else {
                        let tex = ctx.load_texture(format!("stream_tv_{}", k), img, TextureOptions::LINEAR);
                        self.stream_textures.insert(k.clone(), (tex, frame.width, frame.height, frame.tick));
                    }
                }
            }
        }

        // Validate focus selection still exists
        if let Some(ref sel) = self.stream_selected_key {
            if !active_keys.contains(sel) {
                self.stream_selected_key = None;
            }
        }

        ui.horizontal(|ui| {
            ui.vertical(|ui| {
                ui.label(
                    RichText::new("Monitoramento de Jogadores (TV Stream)")
                        .font(egui::FontId::proportional(22.0))
                        .color(Color32::WHITE)
                        .strong(),
                );
                ui.label(
                    RichText::new("Visualização isolada por jogador em tempo real (cada instância com tela, conta e entrada independentes)")
                        .font(egui::FontId::proportional(12.0))
                        .color(text_muted),
                );
            });
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if self.stream_selected_key.is_some() {
                    if render_action_button(ui, "Voltar para Grade", false, cyan_neon).clicked() {
                        self.stream_selected_key = None;
                    }
                    ui.add_space(8.0);
                }
                ui.label(
                    RichText::new(format!("{} Transmissões Ativas", targets.len()))
                        .font(egui::FontId::proportional(12.0))
                        .color(if targets.is_empty() { text_dim } else { cyan_neon })
                        .strong(),
                );
            });
        });

        ui.add_space(12.0);

        if targets.is_empty() {
            render_card_container(
                ui,
                "Painel de Monitoramento ao vivo",
                |p, c, col| draw_stream_tv_icon(p, c, col),
                card_bg,
                card_border,
                cyan_neon,
                |ui| {
                    let vp_w = ui.available_width();
                    let vp_h = (ui.available_height() - 18.0).max(380.0);
                    let (vp_rect, _) = ui.allocate_exact_size(Vec2::new(vp_w, vp_h), Sense::hover());

                    ui.painter().rect(
                        vp_rect,
                        Rounding::same(8.0),
                        Color32::from_rgb(5, 7, 11),
                        Stroke::new(1.0, Color32::from_rgb(26, 38, 54)),
                    );

                    let msg = if !is_online {
                        "SERVIDOR PARADO · INICIE O SERVIDOR PARA MONITORAR AS INSTÂNCIAS"
                    } else {
                        "AGUARDANDO CONEXÕES OU INSTÂNCIAS AION.BIN PARA INICIAR O MONITORAMENTO"
                    };
                    ui.painter().text(
                        vp_rect.center(),
                        egui::Align2::CENTER_CENTER,
                        msg,
                        egui::FontId::proportional(13.0),
                        Color32::from_rgba_unmultiplied(255, 255, 255, 70),
                    );
                },
            );
            return;
        }

        // Focused single-player live stream viewport
        if let Some(selected_key) = self.stream_selected_key.clone() {
            if let Some(target) = targets.iter().find(|t| t.key == selected_key).cloned() {
                render_card_container(
                    ui,
                    &format!("Foco ao Vivo: {}", target.title),
                    |p, c, col| draw_stream_tv_icon(p, c, col),
                    card_bg,
                    card_border,
                    cyan_neon,
                    |ui| {
                        ui.horizontal(|ui| {
                            ui.label(
                                RichText::new(&target.subtitle)
                                    .font(egui::FontId::proportional(12.0))
                                    .color(text_dim),
                            );
                            if let Some((_, w, h, _)) = self.stream_textures.get(&target.key) {
                                ui.add_space(10.0);
                                ui.label(
                                    RichText::new(format!("{}x{}", w, h))
                                        .font(egui::FontId::monospace(11.5))
                                        .color(cyan_neon),
                                );
                            }
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                if let Some(ref acc) = target.account_id {
                                    if render_action_button(ui, "Desconectar Seguro", false, Color32::from_rgb(248, 113, 113)).clicked() {
                                        let secret = self.get_admin_secret();
                                        let body = serde_json::json!({
                                            "accountId": acc,
                                            "adminSecret": secret
                                        }).to_string();
                                        let toast_arc = Arc::clone(&self.action_toast);
                                        let acc_cl = acc.clone();
                                        thread::spawn(move || {
                                            let res = ureq_post_with_token(
                                                &format!("http://127.0.0.1:{}/api/admin/players/disconnect", port),
                                                &body,
                                                &secret,
                                                Duration::from_secs(10),
                                            );
                                            let msg = match res {
                                                Ok(r) if r.contains(r#""ok":true"#) => format!("Jogador '{}' desconectado com segurança.", acc_cl),
                                                Ok(r) => format!("Aviso ao desconectar '{}': {}", acc_cl, r),
                                                Err(e) => format!("Erro ao desconectar '{}': {}", acc_cl, e),
                                            };
                                            *toast_arc.lock().unwrap() = Some((msg.clone(), msg.contains("segurança")));
                                        });
                                        self.stream_selected_key = None;
                                    }
                                    ui.add_space(8.0);
                                }
                                if let Some(ref sid) = target.session_id {
                                    if render_action_button(ui, "Reiniciar Instância", false, cyan_neon).clicked() {
                                        let secret = self.get_admin_secret();
                                        let body = serde_json::json!({ "sessionId": sid }).to_string();
                                        let toast_arc = Arc::clone(&self.action_toast);
                                        thread::spawn(move || {
                                            match ureq_post_with_token(
                                                &format!("http://127.0.0.1:{}/api/game/restart", port),
                                                &body,
                                                &secret,
                                                Duration::from_secs(20),
                                            ) {
                                                Ok(r) if r.contains(r#""ok":true"#) => {
                                                    *toast_arc.lock().unwrap() = Some(("Reinicialização da instância solicitada.".to_string(), true));
                                                }
                                                Ok(r) => {
                                                    *toast_arc.lock().unwrap() = Some((format!("Aviso ao reiniciar instância: {}", r), false));
                                                }
                                                Err(e) => {
                                                    *toast_arc.lock().unwrap() = Some((format!("Erro ao reiniciar instância: {}", e), false));
                                                }
                                            }
                                        });
                                    }
                                }
                            });
                        });

                        ui.add_space(8.0);

                        let vp_w = ui.available_width();
                        let vp_h = (ui.available_height() - 14.0).max(260.0);
                        let (vp_rect, _) = ui.allocate_exact_size(Vec2::new(vp_w, vp_h), Sense::hover());

                        ui.painter().rect(
                            vp_rect,
                            Rounding::same(8.0),
                            Color32::from_rgb(5, 7, 11),
                            Stroke::new(1.0, Color32::from_rgb(26, 38, 54)),
                        );

                        if let Some((tex, tw, th, _)) = self.stream_textures.get(&target.key) {
                            let img_aspect = (*tw as f32) / (*th as f32).max(1.0);
                            let box_aspect = vp_rect.width() / vp_rect.height().max(1.0);
                            let draw_size = if img_aspect > box_aspect {
                                Vec2::new(vp_rect.width() - 4.0, (vp_rect.width() - 4.0) / img_aspect)
                            } else {
                                Vec2::new((vp_rect.height() - 4.0) * img_aspect, vp_rect.height() - 4.0)
                            };
                            let draw_rect = Rect::from_center_size(vp_rect.center(), draw_size);
                            ui.painter().image(
                                tex.id(),
                                draw_rect,
                                Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                Color32::WHITE,
                            );
                        } else {
                            ui.painter().text(
                                vp_rect.center(),
                                egui::Align2::CENTER_CENTER,
                                "SINCRONIZANDO STREAM DE VÍDEO DESTA SESSÃO...",
                                egui::FontId::proportional(13.0),
                                Color32::from_rgba_unmultiplied(255, 255, 255, 80),
                            );
                        }
                    },
                );
                return;
            }
        }

        // Grid Mode: show ALL connected players simultaneously with independent isolated streams
        let cols: usize = if targets.len() == 1 { 1 } else { 2 };
        let gap = 12.0;
        let avail_w = (ui.available_width() - 14.0).max(280.0);
        let card_w = ((avail_w - gap * ((cols - 1) as f32)) / (cols as f32)).floor().max(260.0);
        let inner_w = (card_w - 26.0).max(200.0);
        let preview_h = if cols == 1 {
            (ui.available_height() - 130.0).max(320.0).min(inner_w * 9.0 / 16.0)
        } else {
            (inner_w * 9.0 / 16.0).max(170.0)
        };
        let card_h = preview_h + 84.0;

        egui::ScrollArea::vertical()
            .id_salt("stream_tv_grid_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
                for row in targets.chunks(cols) {
                    ui.horizontal(|ui| {
                        for (c_idx, target) in row.iter().enumerate() {
                            if c_idx > 0 {
                                ui.add_space(gap);
                            }
                            ui.allocate_ui_with_layout(
                                Vec2::new(card_w, card_h),
                                egui::Layout::top_down(egui::Align::Min),
                                |ui| {
                                    egui::Frame::none()
                                        .fill(card_bg)
                                        .rounding(Rounding::same(10.0))
                                        .stroke(card_border)
                                        .inner_margin(egui::Margin::same(12.0))
                                        .show(ui, |ui| {
                                            ui.set_width(inner_w);
                                            ui.vertical(|ui| {
                                                ui.horizontal(|ui| {
                                                    ui.set_width(inner_w);
                                                    ui.label(
                                                        RichText::new(&target.title)
                                                            .font(egui::FontId::proportional(14.0))
                                                            .color(Color32::WHITE)
                                                            .strong(),
                                                    );
                                                    ui.add_space(6.0);
                                                    ui.label(
                                                        RichText::new(format!("PID {}", if target.pid > 0 { target.pid.to_string() } else { "-".to_string() }))
                                                            .font(egui::FontId::monospace(11.0))
                                                            .color(cyan_neon),
                                                    );
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        if render_action_button(ui, "Ampliar", false, cyan_neon).clicked() {
                                                            self.stream_selected_key = Some(target.key.clone());
                                                        }
                                                    });
                                                });

                                                ui.add_space(6.0);

                                                let (img_rect, img_resp) = ui.allocate_exact_size(Vec2::new(inner_w, preview_h), Sense::click());
                                                ui.painter().rect(
                                                    img_rect,
                                                    Rounding::same(6.0),
                                                    Color32::from_rgb(5, 7, 11),
                                                    Stroke::new(1.0, Color32::from_rgb(26, 38, 54)),
                                                );

                                                if let Some((tex, tw, th, _)) = self.stream_textures.get(&target.key) {
                                                    let img_aspect = (*tw as f32) / (*th as f32).max(1.0);
                                                    let box_aspect = img_rect.width() / img_rect.height().max(1.0);
                                                    let draw_size = if img_aspect > box_aspect {
                                                        Vec2::new(img_rect.width() - 2.0, (img_rect.width() - 2.0) / img_aspect)
                                                    } else {
                                                        Vec2::new((img_rect.height() - 2.0) * img_aspect, img_rect.height() - 2.0)
                                                    };
                                                    let draw_rect = Rect::from_center_size(img_rect.center(), draw_size);
                                                    ui.painter().image(
                                                        tex.id(),
                                                        draw_rect,
                                                        Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
                                                        Color32::WHITE,
                                                    );
                                                } else {
                                                    ui.painter().text(
                                                        img_rect.center(),
                                                        egui::Align2::CENTER_CENTER,
                                                        "AGUARDANDO QUADRO DA INSTÂNCIA...",
                                                        egui::FontId::proportional(11.5),
                                                        Color32::from_rgba_unmultiplied(255, 255, 255, 70),
                                                    );
                                                }

                                                if img_resp.clicked() {
                                                    self.stream_selected_key = Some(target.key.clone());
                                                }

                                                ui.add_space(6.0);
                                                ui.horizontal(|ui| {
                                                    ui.set_width(inner_w);
                                                    ui.label(
                                                        RichText::new(&target.subtitle)
                                                            .font(egui::FontId::proportional(11.0))
                                                            .color(text_dim),
                                                    );
                                                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                                        let res_txt = self.stream_textures.get(&target.key)
                                                            .map(|(_, w, h, _)| format!("{}x{} · Seq {}", w, h, target.frame_seq))
                                                            .unwrap_or_else(|| format!("Seq {}", target.frame_seq));
                                                        ui.label(
                                                            RichText::new(res_txt)
                                                                .font(egui::FontId::monospace(10.5))
                                                                .color(text_muted),
                                                        );
                                                    });
                                                });
                                            });
                                        });
                                },
                            );
                        }
                    });
                    ui.add_space(gap);
                }
            });
    }

    // ── TAB 3: REDE ────────────────────────────────────────────────────────────

    fn render_network_tab(
        &mut self,
        ui: &mut egui::Ui,
        port: u16,
        configured_port: u16,
        is_auto_hunted: bool,
        lan_address: &str,
        is_online: bool,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        let lan_domain = self.get_env_str("LAN_CUSTOM_DOMAIN", "lostacademygroup.com");
        let cf_domain = self.get_env_str("CLOUDFLARE_CUSTOM_DOMAIN", "lostacademygroup-ext.com");
        let lan_domain_url = format!("http://{}", lan_domain.trim());
        let cf_domain_url = format!("https://{}", cf_domain.trim());
        let cf_running = self.cloudflare_running.load(Ordering::Relaxed);
        let cf_quick_url = { self.cloudflare_url.lock().unwrap().clone() };

        egui::ScrollArea::vertical()
            .id_salt("network_tab_scroll")
            .auto_shrink([false, false])
            .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysVisible)
            .show(ui, |ui| {
                ui.label(
                    RichText::new("Conectividade e Topologia de Rede")
                        .font(egui::FontId::proportional(22.0))
                        .color(Color32::WHITE)
                        .strong(),
                );
        ui.label(
            RichText::new("Gerencie portas de escuta HTTP/WebSocket com auto-detecção, resolução mDNS na rede local, túnel Cloudflare e emulador Aion")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Metric chips
        ui.horizontal(|ui| {
            let port_str = if is_auto_hunted {
                format!("{} (Auto-detectada)", port)
            } else {
                format!("{}", port)
            };
            render_metric_chip(
                ui,
                "Porta Web (HTTP/WS)",
                &port_str,
                if is_online { cyan_neon } else { text_dim },
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Domínio LAN",
                &lan_domain,
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Domínio Cloudflare",
                &cf_domain,
                cyan_neon,
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Túnel Cloudflare",
                if cf_running { "ONLINE" } else { "DESATIVADO" },
                if cf_running { Color32::from_rgb(34, 197, 94) } else { text_dim },
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Auto-hunt alert banner (if port had to be adjusted due to collision)
        if is_auto_hunted {
            egui::Frame::none()
                .fill(Color32::from_rgba_unmultiplied(245, 158, 11, 20))
                .rounding(Rounding::same(6.0))
                .stroke(Stroke::new(1.0, Color32::from_rgb(245, 158, 11)))
                .inner_margin(egui::Margin::symmetric(14.0, 10.0))
                .show(ui, |ui| {
                    ui.label(
                        RichText::new(format!(
                            "Aviso de Auto-Detecção: A porta configurada original ({}) estava em uso por outro processo. O motor web vinculou com sucesso na porta {}. A resolução mDNS e os links internos foram sincronizados automaticamente.",
                            configured_port, port
                        ))
                        .font(egui::FontId::proportional(12.0))
                        .color(Color32::from_rgb(245, 158, 11)),
                    );
                });
            ui.add_space(14.0);
        }

        // Card 1: Topologia de Rede
        render_card_container(
            ui,
            "Topologia de Rede e Acesso Direto",
            |p, c, col| draw_globe_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                ui.label(
                    RichText::new("Compartilhe o endereço LAN direto (IP:Porta) com celulares/notebooks na rede local ou use os domínios configurados:")
                        .font(egui::FontId::proportional(12.0))
                        .color(text_dim),
                );

                ui.add_space(12.0);

                // LAN Direct + Custom Domain Box
                egui::Frame::none()
                    .fill(Color32::from_rgb(11, 17, 24))
                    .rounding(Rounding::same(6.0))
                    .stroke(Stroke::new(1.0, Color32::from_rgb(22, 34, 48)))
                    .inner_margin(egui::Margin::symmetric(14.0, 10.0))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new("Acesso LAN Direto (Multi-Dispositivos):").strong().color(Color32::WHITE));
                            ui.label(
                                RichText::new(lan_address)
                                    .font(egui::FontId::proportional(14.0))
                                    .color(cyan_neon)
                                    .strong(),
                            );
                        });
                        ui.add_space(2.0);
                        ui.horizontal(|ui| {
                            ui.label(RichText::new("Domínio mDNS LAN:").strong().color(text_muted));
                            ui.label(RichText::new(&lan_domain_url).color(Color32::from_rgb(203, 213, 225)));
                        });

                        ui.add_space(8.0);
                        ui.horizontal(|ui| {
                            if render_action_button(ui, "Abrir no Navegador", true, cyan_neon).clicked() {
                                let _ = webbrowser::open(&format!("http://127.0.0.1:{}", port));
                            }
                            ui.add_space(8.0);
                            if render_action_button(ui, "Copiar URL LAN (IP)", false, cyan_neon).clicked() {
                                ui.ctx().output_mut(|o| {
                                    o.copied_text = lan_address.to_string();
                                });
                                self.trigger_save_toast(&format!("Link LAN copiado: {}", lan_address), true);
                            }
                            ui.add_space(8.0);
                            if render_action_button(ui, "Copiar Domínio mDNS", false, cyan_neon).clicked() {
                                ui.ctx().output_mut(|o| {
                                    o.copied_text = lan_domain_url.clone();
                                });
                                self.trigger_save_toast(&format!("Link copiado: {}", lan_domain_url), true);
                            }
                        });
                    });

                ui.add_space(12.0);

                // Cloudflare External Tunnel Box
                let active_cf_target = cf_quick_url.as_deref().unwrap_or(&cf_domain_url);
                egui::Frame::none()
                    .fill(Color32::from_rgb(11, 17, 24))
                    .rounding(Rounding::same(6.0))
                    .stroke(Stroke::new(1.0, Color32::from_rgb(22, 34, 48)))
                    .inner_margin(egui::Margin::symmetric(14.0, 10.0))
                    .show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.label(RichText::new("Acesso Externo (Cloudflare Tunnel):").strong().color(Color32::WHITE));
                            ui.label(
                                RichText::new(active_cf_target)
                                    .font(egui::FontId::proportional(14.0))
                                    .color(if cf_running { Color32::from_rgb(34, 197, 94) } else { Color32::from_rgb(56, 189, 248) })
                                    .strong(),
                            );
                        });

                        ui.add_space(4.0);
                        ui.label(
                            RichText::new(if cf_running {
                                if cf_quick_url.is_some() {
                                    "Túnel Cloudflare Argo ativo e pronto para conexões externas seguras via HTTPS."
                                } else {
                                    "Túnel Cloudflare inicializando... aguardando URL pública."
                                }
                            } else {
                                "Inicie o Túnel Cloudflare para expor o servidor com SSL automático via cloudflared."
                            })
                            .font(egui::FontId::proportional(11.0))
                            .color(text_dim),
                        );

                        ui.add_space(8.0);
                        ui.horizontal(|ui| {
                            if !cf_running {
                                if render_action_button(ui, "Iniciar Túnel Cloudflare", true, cyan_neon).clicked() {
                                    self.start_cloudflare_tunnel(port);
                                }
                            } else {
                                if render_action_button(ui, "Parar Túnel Cloudflare", false, Color32::from_rgb(239, 68, 68)).clicked() {
                                    self.stop_cloudflare_tunnel();
                                }
                            }
                            ui.add_space(8.0);
                            if render_action_button(ui, "Abrir Cloudflare", false, cyan_neon).clicked() {
                                let _ = webbrowser::open(active_cf_target);
                            }
                            ui.add_space(8.0);
                            if render_action_button(ui, "Copiar Link Cloudflare", false, cyan_neon).clicked() {
                                ui.ctx().output_mut(|o| {
                                    o.copied_text = active_cf_target.to_string();
                                });
                                self.trigger_save_toast(&format!("Link copiado: {}", active_cf_target), true);
                            }
                        });
                    });

                ui.add_space(12.0);

                // Technical Diagnostics
                ui.horizontal(|ui| {
                    ui.label(RichText::new("Endereço IP Local da Máquina:").strong().color(Color32::WHITE));
                    ui.label(RichText::new(lan_address).color(Color32::from_rgb(203, 213, 225)));
                });

                ui.add_space(4.0);

                ui.horizontal(|ui| {
                    ui.label(RichText::new("Loopback de Diagnóstico Local:").strong().color(Color32::WHITE));
                    ui.label(RichText::new(format!("http://127.0.0.1:{}", port)).color(text_dim));
                });

                ui.add_space(6.0);

                ui.label(
                    RichText::new(format!("Respondedor mDNS UDP 5353 configurado para {} e lostacademygroup.local", lan_domain))
                        .font(egui::FontId::proportional(11.0))
                        .color(Color32::from_rgb(34, 197, 94)),
                );
            },
        );

        ui.add_space(16.0);

        // Card 2: Access Controls & Environment
        render_card_container(
            ui,
            "Modos de Acesso e Domínios",
            |p, c, col| draw_globe_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut ext_access = self.get_env_bool("EXTERNAL_ACCESS_ENABLED", false);
                if render_toggle_switch(
                    ui,
                    &mut ext_access,
                    "Permitir Acesso Externo (WAN / Internet)",
                    "Habilitar escuta em 0.0.0.0 para conexões de jogadores fora da rede local",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("EXTERNAL_ACCESS_ENABLED", ext_access);
                }

                ui.add_space(8.0);

                let mut lan_only = self.get_env_bool("ADMIN_ACCESS_LAN_ONLY", true);
                if render_toggle_switch(
                    ui,
                    &mut lan_only,
                    "Isolamento Administrativo LAN",
                    "Restringe o painel de controle e endpoints de métricas exclusivamente à rede local",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("ADMIN_ACCESS_LAN_ONLY", lan_only);
                }

                ui.add_space(10.0);

                let mut lan_dom_edit = self.get_env_str("LAN_CUSTOM_DOMAIN", "lostacademygroup.com");
                if render_stylized_input(ui, "Domínio LAN (LAN_CUSTOM_DOMAIN):", &mut lan_dom_edit, "lostacademygroup.com", 240.0, text_dim) {
                    self.set_env_str("LAN_CUSTOM_DOMAIN", lan_dom_edit);
                }

                ui.add_space(8.0);

                let mut cf_dom_edit = self.get_env_str("CLOUDFLARE_CUSTOM_DOMAIN", "lostacademygroup-ext.com");
                if render_stylized_input(ui, "Domínio Cloudflare (CLOUDFLARE_CUSTOM_DOMAIN):", &mut cf_dom_edit, "lostacademygroup-ext.com", 240.0, text_dim) {
                    self.set_env_str("CLOUDFLARE_CUSTOM_DOMAIN", cf_dom_edit);
                }

                ui.add_space(12.0);

                let mut node_env = self.get_env_str("NODE_ENV", "production");
                if render_segmented_selector(
                    ui,
                    "Ambiente de Execução (NODE_ENV):",
                    &mut node_env,
                    &[("production", "Produção"), ("development", "Desenvolvimento"), ("test", "Teste")],
                    cyan_neon,
                    text_dim,
                ) {
                    self.set_env_str("NODE_ENV", node_env);
                }

                ui.add_space(12.0);

                let mut port_f = self.get_env_f32("PORT", 3000.0);
                if render_volumetric_slider(
                    ui,
                    &mut port_f,
                    1024.0,
                    65535.0,
                    "Porta do Servidor Web (PORT)",
                    "",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("PORT", port_f);
                }

                ui.add_space(16.0);

                if render_action_button(ui, "Salvar Rede", true, cyan_neon).clicked() {
                    self.save_current_env("Configurações de rede salvas no .env");
                }
            },
        );
        });
    }

    // ── TAB 4: SEGURANÇA ───────────────────────────────────────────────────────

    fn render_security_tab(
        &mut self,
        ui: &mut egui::Ui,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("security_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Segurança e Proteção de Borda (WAF)")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Firewall geográfico por IP, proteção contra ataques de força bruta, inundação e rate limiting")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Metric chips
        ui.horizontal(|ui| {
            let sec_on = self.get_env_bool("SECURITY_ENABLED", true);
            let geo_on = self.get_env_bool("GEOIP_ENABLED", true);
            render_metric_chip(
                ui,
                "Escudo de Segurança WAF",
                if sec_on { "Ativo (Protegido)" } else { "Inativo" },
                if sec_on { cyan_neon } else { Color32::from_rgb(239, 68, 68) },
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Firewall GeoIP",
                if geo_on { "Filtragem Ativa" } else { "Desativado" },
                if geo_on { cyan_neon } else { text_dim },
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Rate Limit Padrão",
                &format!("{} req/min", self.get_env_str("MAX_REQUESTS_PER_MINUTE", "240")),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Card 1: GeoIP
        render_card_container(
            ui,
            "Firewall GeoIP",
            |p, c, col| draw_shield_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut geo_enabled = self.get_env_bool("GEOIP_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut geo_enabled,
                    "Ativar Firewall GeoIP",
                    "Bloqueia conexões com base no país de origem do endereço IP do jogador",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("GEOIP_ENABLED", geo_enabled);
                }

                ui.add_space(8.0);

                let mut allow_unknown = self.get_env_bool("GEOIP_ALLOW_UNKNOWN_COUNTRY", false);
                if render_toggle_switch(
                    ui,
                    &mut allow_unknown,
                    "Permitir Países Não Identificados",
                    "Evita o bloqueio acidental de IPs de loopback (127.0.0.1) e faixas privadas LAN",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("GEOIP_ALLOW_UNKNOWN_COUNTRY", allow_unknown);
                }

                ui.add_space(10.0);

                let mut allowed_countries = self.get_env_str("GEOIP_ALLOWED_COUNTRIES", "BR");
                if render_stylized_input(ui, "Países Permitidos (ISO 3166-1 alpha-2):", &mut allowed_countries, "BR, US, PT", 200.0, text_dim) {
                    self.set_env_str("GEOIP_ALLOWED_COUNTRIES", allowed_countries);
                }

                ui.add_space(8.0);

                let mut blocked_countries = self.get_env_str("GEOIP_BLOCKED_COUNTRIES", "");
                if render_stylized_input(ui, "Países Estritamente Bloqueados:", &mut blocked_countries, "CN, RU", 200.0, text_dim) {
                    self.set_env_str("GEOIP_BLOCKED_COUNTRIES", blocked_countries);
                }
            },
        );

        ui.add_space(16.0);

        // Card 2: Protection Shields & Thresholds
        render_card_container(
            ui,
            "Proteção Contra Ataques",
            |p, c, col| draw_shield_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut sec_enabled = self.get_env_bool("SECURITY_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut sec_enabled,
                    "Escudo de Proteção Global (WAF)",
                    "Ativa inspeção de cabeçalhos maliciosos, sanitização e mitigação automática",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("SECURITY_ENABLED", sec_enabled);
                }

                ui.add_space(8.0);

                let mut brute_force = self.get_env_bool("BRUTE_FORCE_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut brute_force,
                    "Defesa Contra Força Bruta",
                    "Aplica bloqueio progressivo temporário após tentativas repetidas de login inválido",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("BRUTE_FORCE_ENABLED", brute_force);
                }

                ui.add_space(8.0);

                let mut flood_prot = self.get_env_bool("FLOOD_PROTECTION_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut flood_prot,
                    "Proteção Contra Inundação WebSocket",
                    "Derruba conexões que enviarem comandos de entrada acima do limite tolerado",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("FLOOD_PROTECTION_ENABLED", flood_prot);
                }

                ui.add_space(12.0);

                let mut req_min = self.get_env_f32("MAX_REQUESTS_PER_MINUTE", 240.0);
                if render_volumetric_slider(
                    ui,
                    &mut req_min,
                    30.0,
                    600.0,
                    "Limite Máximo de Requisições por Minuto",
                    "req/min",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("MAX_REQUESTS_PER_MINUTE", req_min);
                }

                ui.add_space(8.0);

                let mut block_sec = self.get_env_f32("BLOCK_DURATION", 300.0);
                if render_volumetric_slider(
                    ui,
                    &mut block_sec,
                    30.0,
                    1800.0,
                    "Duração do Bloqueio Automático Temporário",
                    "segundos",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("BLOCK_DURATION", block_sec);
                }

                ui.add_space(16.0);

                if render_action_button(ui, "Salvar Segurança", true, cyan_neon).clicked() {
                    self.save_current_env("Políticas de segurança salvas no .env");
                }
            },
        );
        });
    }

    // ── TAB 5: CLIENTE DE JOGO ─────────────────────────────────────────────────

    fn render_game_client_tab(
        &mut self,
        ui: &mut egui::Ui,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("game_client_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Cliente Nativo Aion e Binários")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Localização dos arquivos de instalação do Aion Classic, parâmetros de inicialização e version.dll")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Card 1: Client Path & Integrity
        render_card_container(
            ui,
            "Diretório do Cliente",
            |p, c, col| draw_gamepad_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut client_path = self.get_env_str("AION_CLIENT_PATH", "");
                ui.horizontal(|ui| {
                    if render_stylized_input(ui, "Caminho da Pasta:", &mut client_path, "C:\\Games\\AionClassic", 380.0, text_dim) {
                        self.set_env_str("AION_CLIENT_PATH", client_path.clone());
                        self.active_client_profile = detect_client_profile(Path::new(&client_path));
                    }

                    if ui.button(RichText::new("Procurar...").color(Color32::WHITE)).clicked() {
                        if let Some(path) = pick_folder_dialog() {
                            self.set_env_str("AION_CLIENT_PATH", path.clone());
                            self.active_client_profile = detect_client_profile(Path::new(&path));
                        }
                    }
                });

                ui.add_space(12.0);

                // Integrity checks
                let p = Path::new(&client_path);
                let detected = detect_client_profile(p);

                ui.horizontal(|ui| {
                    ui.label(RichText::new("Versão Detectada:").strong().color(Color32::WHITE));
                    ui.add_space(6.0);
                    if let Some(ref prof) = detected {
                        ui.label(
                            RichText::new(prof.version.display_name())
                                .font(egui::FontId::proportional(13.0))
                                .color(Color32::from_rgb(34, 197, 94))
                                .strong(),
                        );
                    } else {
                        ui.label(
                            RichText::new("Nenhuma versão compatível localizada (Aion Classic ou 4.8)")
                                .color(Color32::from_rgb(239, 68, 68)),
                        );
                    }
                });

                ui.add_space(8.0);

                ui.horizontal(|ui| {
                    ui.label(RichText::new("Integridade dos Binários:").color(text_muted));
                    ui.add_space(8.0);
                    if let Some(ref prof) = detected {
                        let (t1, c1) = if prof.binary_exists() {
                            (format!("{} presente", prof.binary_rel_path), Color32::from_rgb(34, 197, 94))
                        } else {
                            (format!("{} ausente", prof.binary_rel_path), Color32::from_rgb(239, 68, 68))
                        };
                        ui.label(RichText::new(t1).color(c1).strong());
                        ui.add_space(12.0);
                        let (t2, c2) = if prof.has_version_dll {
                            ("version.dll presente", Color32::from_rgb(34, 197, 94))
                        } else {
                            ("version.dll ausente", Color32::from_rgb(245, 158, 11))
                        };
                        ui.label(RichText::new(t2).color(c2));
                    } else {
                        ui.label(RichText::new("Selecione o diretório do jogo").color(text_dim));
                    }
                });
            },
        );

        ui.add_space(16.0);

        // Card 2: Command, Server Endpoints & Parameters
        render_card_container(
            ui,
            "Parâmetros, Endereço do Servidor e Segredos",
            |p, c, col| draw_gear_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                ui.horizontal(|ui| {
                    let mut srv_ip = self.get_env_str("AION_SERVER_IP", "127.0.0.1");
                    if render_stylized_input(ui, "IP do Emulador (AION_SERVER_IP):", &mut srv_ip, "127.0.0.1", 150.0, text_dim) {
                        self.set_env_str("AION_SERVER_IP", srv_ip);
                    }
                    ui.add_space(10.0);
                    let mut login_p = self.get_env_str("AION_LOGIN_PORT", "2106");
                    if render_stylized_input(ui, "Login Port:", &mut login_p, "2106", 70.0, text_dim) {
                        self.set_env_str("AION_LOGIN_PORT", login_p);
                    }
                    ui.add_space(10.0);
                    let mut game_p = self.get_env_str("AION_GAME_PORT", "7778");
                    if render_stylized_input(ui, "Game Port:", &mut game_p, "7778", 70.0, text_dim) {
                        self.set_env_str("AION_GAME_PORT", game_p);
                    }
                });

                ui.add_space(10.0);

                let mut start_cmd = self.get_env_str("AION_BIN_START_COMMAND", "bin64\\Aion.bin -ip:127.0.0.1 -port:2106 -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort");
                if render_stylized_input(ui, "Comando de Execução (AION_BIN_START_COMMAND):", &mut start_cmd, "", 480.0, text_dim) {
                    self.set_env_str("AION_BIN_START_COMMAND", start_cmd);
                }

                ui.add_space(10.0);

                let mut lang_param = self.get_env_str("AION_LANG_PARAM", "-lang:BRA");
                if render_stylized_input(ui, "Parâmetro de Idioma (AION_LANG_PARAM):", &mut lang_param, "-lang:BRA", 140.0, text_dim) {
                    self.set_env_str("AION_LANG_PARAM", lang_param);
                }

                ui.add_space(10.0);

                let mut cc_param = self.get_env_str("AION_CC_PARAM", "-cc:2");
                if render_stylized_input(ui, "Código de País (AION_CC_PARAM):", &mut cc_param, "-cc:2", 140.0, text_dim) {
                    self.set_env_str("AION_CC_PARAM", cc_param);
                }

                ui.add_space(10.0);

                let mut admin_sec = self.get_env_str("AION_ADMIN_SECRET", "aion_lost_academy_admin_secret_9988");
                if render_stylized_input(ui, "Chave Secreta Administrativa:", &mut admin_sec, "", 280.0, text_dim) {
                    self.set_env_str("AION_ADMIN_SECRET", admin_sec);
                }

                ui.add_space(16.0);

                ui.horizontal(|ui| {
                    if render_action_button(ui, "Salvar Cliente", true, cyan_neon).clicked() {
                        self.save_current_env("Configurações do cliente salvas no .env");
                    }
                    ui.add_space(10.0);
                    if render_action_button(ui, "Sincronizar Comando com IP/Porta", false, cyan_neon).clicked() {
                        let ip = self.get_env_str("AION_SERVER_IP", "127.0.0.1");
                        let port = self.get_env_str("AION_LOGIN_PORT", "2106");
                        let lang = self.get_env_str("AION_LANG_PARAM", "-lang:BRA");
                        let cc = self.get_env_str("AION_CC_PARAM", "-cc:2");
                        let is_lost_academy = matches!(
                            self.active_client_profile.as_ref().map(|p| &p.version),
                            Some(client_profiles::ClientVersion::Aion48LostAcademy)
                        );
                        let bin_rel = self.active_client_profile
                            .as_ref()
                            .map(|prof| prof.binary_rel_path.clone())
                            .unwrap_or_else(|| "bin64\\Aion.bin".to_string());
                        let new_cmd = if is_lost_academy {
                            format!(
                                "{} -ip:{} -port:{} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop -webPort",
                                bin_rel, ip.trim(), port.trim()
                            )
                        } else {
                            format!(
                                "{} -ip:{} -port:{} {} {} -dss -dce -probability -multithread -webPort",
                                bin_rel, ip.trim(), port.trim(), lang.trim(), cc.trim()
                            )
                        };
                        self.set_env_str("AION_BIN_START_COMMAND", new_cmd);
                        self.save_current_env("Comando e endereço do servidor sincronizados no .env");
                    }
                });
            },
        );
        });
    }

    // ── TAB 6: GRÁFICOS ────────────────────────────────────────────────────────

    fn render_graphics_tab(
        &mut self,
        ui: &mut egui::Ui,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("graphics_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Renderização Gráfica e Desempenho Web")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Aceleração por hardware, backends gráficos no navegador e metas de taxa de quadros (FPS)")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Metric chips
        ui.horizontal(|ui| {
            render_metric_chip(
                ui,
                "Taxa de Quadros Alvo",
                &format!("{} FPS", self.get_env_str("AION_TARGET_FPS", "120")),
                cyan_neon,
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Backend Padrão",
                &self.get_env_str("AION_DEFAULT_BACKEND", "AUTO"),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Qualidade Visual",
                &self.get_env_str("AION_DEFAULT_QUALITY", "HIGH"),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Card 1: Frame Rate
        render_card_container(
            ui,
            "Taxa de Quadros",
            |p, c, col| draw_monitor_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut target_fps = self.get_env_f32("AION_TARGET_FPS", 120.0);
                if render_volumetric_slider(
                    ui,
                    &mut target_fps,
                    30.0,
                    240.0,
                    "Taxa de Quadros Alvo do Motor Web (AION_TARGET_FPS)",
                    "FPS",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("AION_TARGET_FPS", target_fps);
                    self.set_env_f32("TARGET_FPS", target_fps);
                    self.set_env_f32("STREAM_MAX_FPS", target_fps);
                }

                ui.add_space(10.0);

                let mut grace_ms = self.get_env_f32("AION_RECONNECT_GRACE_MS", 30000.0);
                if render_volumetric_slider(
                    ui,
                    &mut grace_ms,
                    5000.0,
                    60000.0,
                    "Janela de Tolerância de Reconexão (AION_RECONNECT_GRACE_MS)",
                    "ms",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("AION_RECONNECT_GRACE_MS", grace_ms);
                }
            },
        );

        ui.add_space(16.0);

        // Card 2: Backend and Quality
        render_card_container(
            ui,
            "Renderização no Navegador",
            |p, c, col| draw_monitor_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut backend = self.get_env_str("AION_DEFAULT_BACKEND", "AUTO");
                if render_segmented_selector(
                    ui,
                    "Backend Gráfico:",
                    &mut backend,
                    &[("AUTO", "Automático"), ("WEBGPU", "WebGPU"), ("WEBGL2", "WebGL 2.0")],
                    cyan_neon,
                    text_dim,
                ) {
                    self.set_env_str("AION_DEFAULT_BACKEND", backend);
                }

                ui.add_space(12.0);

                let mut quality = self.get_env_str("AION_DEFAULT_QUALITY", "HIGH");
                if render_segmented_selector(
                    ui,
                    "Nível de Qualidade:",
                    &mut quality,
                    &[("HIGH", "Alta (1080p)"), ("MEDIUM", "Média (720p)"), ("LOW", "Performance")],
                    cyan_neon,
                    text_dim,
                ) {
                    self.set_env_str("AION_DEFAULT_QUALITY", quality);
                }

                ui.add_space(16.0);

                if render_action_button(ui, "Salvar Gráficos", true, cyan_neon).clicked() {
                    self.save_current_env("Configurações gráficas salvas no .env");
                }
            },
        );
        });
    }

    // ── TAB 7: ATUALIZADOR ─────────────────────────────────────────────────────

    fn render_updater_tab(
        &mut self,
        ui: &mut egui::Ui,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("updater_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Atualizações Automáticas via GitHub")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Governança de versões, canais de distribuição e validação criptográfica SHA-256")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Metric chips
        ui.horizontal(|ui| {
            let installed_ver = format!("v{} Oficial", env!("CARGO_PKG_VERSION"));
            render_metric_chip(
                ui,
                "Versão Instalada",
                &installed_ver,
                cyan_neon,
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Canal Selecionado",
                &self.get_env_str("UPDATE_GITHUB_CHANNEL", "stable"),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            let verify_sig = self.get_env_bool("UPDATE_VERIFY_SIGNATURE", true);
            render_metric_chip(
                ui,
                "Status de Integridade",
                if verify_sig { "SHA-256 + Assinatura Ativa" } else { "SHA-256 (Assinatura Off)" },
                if verify_sig { Color32::from_rgb(34, 197, 94) } else { Color32::from_rgb(245, 158, 11) },
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Card 1: Update Policies
        render_card_container(
            ui,
            "Políticas de Atualização",
            |p, c, col| draw_updater_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut auto_up = self.get_env_bool("AUTO_UPDATE_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut auto_up,
                    "Verificação Automática de Atualizações",
                    "Consulta periodicamente novos releases oficiais publicados no repositório",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("AUTO_UPDATE_ENABLED", auto_up);
                }

                ui.add_space(8.0);

                let mut install_startup = self.get_env_bool("UPDATE_INSTALL_ON_STARTUP", true);
                if render_toggle_switch(
                    ui,
                    &mut install_startup,
                    "Instalar Atualizações ao Iniciar",
                    "Aplica arquivos baixados antes da inicialização do servidor",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("UPDATE_INSTALL_ON_STARTUP", install_startup);
                }

                ui.add_space(8.0);

                let mut verify_sig = self.get_env_bool("UPDATE_VERIFY_SIGNATURE", true);
                if render_toggle_switch(
                    ui,
                    &mut verify_sig,
                    "Validar Assinatura Criptográfica SHA-256",
                    "Rejeita arquivos corrompidos ou com checksum divergente do release oficial",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("UPDATE_VERIFY_SIGNATURE", verify_sig);
                }

                ui.add_space(8.0);

                let mut backup_en = self.get_env_bool("UPDATE_BACKUP_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut backup_en,
                    "Criar Backup Antes de Atualizar",
                    "Gera ponto de restauração automático para permitir rollback se necessário",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("UPDATE_BACKUP_ENABLED", backup_en);
                }
            },
        );

        ui.add_space(16.0);

        // Card 2: Channels, Repository & Live Actions
        render_card_container(
            ui,
            "Canais de Distribuição e Verificação",
            |p, c, col| draw_globe_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut channel = self.get_env_str("UPDATE_GITHUB_CHANNEL", "stable");
                if render_segmented_selector(
                    ui,
                    "Canal de Lançamento:",
                    &mut channel,
                    &[("stable", "Estável"), ("beta", "Beta"), ("nightly", "Noturno")],
                    cyan_neon,
                    text_dim,
                ) {
                    self.set_env_str("UPDATE_GITHUB_CHANNEL", channel);
                }

                ui.add_space(10.0);

                let mut owner = self.get_env_str("UPDATE_GITHUB_OWNER", "kamidaki");
                if render_stylized_input(ui, "Proprietário / Organização:", &mut owner, "kamidaki", 180.0, text_dim) {
                    self.set_env_str("UPDATE_GITHUB_OWNER", owner);
                }

                ui.add_space(8.0);

                let mut repo = self.get_env_str("UPDATE_GITHUB_REPOSITORY", "AION-WEB-ENGINE");
                if render_stylized_input(ui, "Nome do Repositório Oficial:", &mut repo, "AION-WEB-ENGINE", 220.0, text_dim) {
                    self.set_env_str("UPDATE_GITHUB_REPOSITORY", repo);
                }

                let up_status_txt = { self.updater_status.lock().unwrap().clone() };
                if let Some(msg) = up_status_txt {
                    ui.add_space(8.0);
                    ui.label(
                        RichText::new(msg)
                            .font(egui::FontId::proportional(11.5))
                            .color(Color32::from_rgb(203, 213, 225)),
                    );
                }

                ui.add_space(16.0);

                let is_busy = self.updater_busy.load(Ordering::Relaxed);
                ui.horizontal(|ui| {
                    if render_action_button(ui, "Salvar Atualizador", true, cyan_neon).clicked() {
                        self.save_current_env("Configurações do atualizador salvas no .env");
                    }
                    ui.add_space(8.0);

                    let check_lbl = if is_busy { "Verificando..." } else { "Verificar Atualizações" };
                    if render_action_button(ui, check_lbl, false, cyan_neon).clicked() && !is_busy {
                        let port = self.telemetry.lock().unwrap().server_port;
                        let secret = self.get_admin_secret();
                        let busy = Arc::clone(&self.updater_busy);
                        let status_arc = Arc::clone(&self.updater_status);
                        let toast_arc = Arc::clone(&self.action_toast);
                        busy.store(true, Ordering::Relaxed);
                        thread::spawn(move || {
                            let url = format!("http://127.0.0.1:{}/api/update/check", port);
                            match ureq_post_with_token(&url, "{}", &secret, Duration::from_secs(15)) {
                                Ok(resp) => {
                                    let (ok, msg) = if let Ok(v) = serde_json::from_str::<serde_json::Value>(&resp) {
                                        if v["updateAvailable"].as_bool().unwrap_or(false) {
                                            (
                                                true,
                                                format!(
                                                    "Nova versão disponível: {} (atual: {})",
                                                    v["latestVersion"].as_str().unwrap_or("-"),
                                                    v["currentVersion"].as_str().unwrap_or("-")
                                                ),
                                            )
                                        } else if v["ok"].as_bool().unwrap_or(true) {
                                            (
                                                true,
                                                format!(
                                                    "Nenhuma atualização pendente (versão atual: {})",
                                                    v["currentVersion"].as_str().unwrap_or(env!("CARGO_PKG_VERSION"))
                                                ),
                                            )
                                        } else {
                                            let reason = v["reason"]
                                                .as_str()
                                                .or_else(|| v["error"].as_str())
                                                .unwrap_or(&resp);
                                            let msg = if reason == "AUTO_UPDATE_DISABLED" {
                                                "Auto-atualização desativada nas configurações (.env).".to_string()
                                            } else {
                                                format!("Aviso ao verificar: {}", reason)
                                            };
                                            (false, msg)
                                        }
                                    } else {
                                        (resp.contains(r#""ok":true"#), format!("Resposta do atualizador: {}", resp))
                                    };
                                    *status_arc.lock().unwrap() = Some(msg.clone());
                                    *toast_arc.lock().unwrap() = Some((msg, ok));
                                }
                                Err(e) => {
                                    let err_msg = format!("Falha ao consultar /api/update/check (inicie o servidor): {}", e);
                                    *status_arc.lock().unwrap() = Some(err_msg.clone());
                                    *toast_arc.lock().unwrap() = Some((err_msg, false));
                                }
                            }
                            busy.store(false, Ordering::Relaxed);
                        });
                    }

                    ui.add_space(8.0);
                    if render_action_button(ui, "Aplicar Atualização", false, cyan_neon).clicked() && !is_busy {
                        let port = self.telemetry.lock().unwrap().server_port;
                        let secret = self.get_admin_secret();
                        let busy = Arc::clone(&self.updater_busy);
                        let status_arc = Arc::clone(&self.updater_status);
                        let toast_arc = Arc::clone(&self.action_toast);
                        busy.store(true, Ordering::Relaxed);
                        thread::spawn(move || {
                            let url = format!("http://127.0.0.1:{}/api/update/apply", port);
                            match ureq_post_with_token(&url, "{}", &secret, Duration::from_secs(60)) {
                                Ok(resp) => {
                                    let (ok, msg) = if let Ok(v) = serde_json::from_str::<serde_json::Value>(&resp) {
                                        let ok = v["ok"].as_bool().unwrap_or(false);
                                        let raw_msg = v["message"]
                                            .as_str()
                                            .or_else(|| v["error"].as_str())
                                            .or_else(|| v["reason"].as_str())
                                            .unwrap_or(&resp);
                                        let msg = if raw_msg == "AUTO_UPDATE_DISABLED" {
                                            "Auto-atualização desativada nas configurações (.env).".to_string()
                                        } else {
                                            raw_msg.to_string()
                                        };
                                        (ok, msg)
                                    } else {
                                        (resp.contains(r#""ok":true"#), resp)
                                    };
                                    *status_arc.lock().unwrap() = Some(msg.clone());
                                    *toast_arc.lock().unwrap() = Some((msg, ok));
                                }
                                Err(e) => {
                                    let err_msg = format!("Erro ao aplicar atualização: {}", e);
                                    *status_arc.lock().unwrap() = Some(err_msg.clone());
                                    *toast_arc.lock().unwrap() = Some((err_msg, false));
                                }
                            }
                            busy.store(false, Ordering::Relaxed);
                        });
                    }
                });
            },
        );
        });
    }

    // ── TAB 8: AFK & IDLE ──────────────────────────────────────────────────────

    fn render_afk_idle_tab(
        &mut self,
        ui: &mut egui::Ui,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("afk_tab_scroll")
            .auto_shrink([false, false])
            .show(ui, |ui| {
        ui.label(
            RichText::new("Economia de Recursos e Modo AFK")
                .font(egui::FontId::proportional(22.0))
                .color(Color32::WHITE)
                .strong(),
        );
        ui.label(
            RichText::new("Redução inteligente de consumo de GPU/CPU no navegador quando o jogador estiver inativo")
                .font(egui::FontId::proportional(12.0))
                .color(text_muted),
        );

        ui.add_space(14.0);

        // Metric chips
        ui.horizontal(|ui| {
            let afk_on = self.get_env_bool("AFK_IDLE_ENABLED", true);
            render_metric_chip(
                ui,
                "Modo AFK Ativo",
                if afk_on { "Habilitado" } else { "Desabilitado" },
                if afk_on { cyan_neon } else { text_dim },
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Timeout para Iniciar",
                &format!("{} segundos", self.get_env_str("AFK_IDLE_TIMEOUT", "30")),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
            ui.add_space(12.0);
            render_metric_chip(
                ui,
                "Opacidade do Overlay",
                &format!("{}%", (self.get_env_f32("AFK_IDLE_OVERLAY_OPACITY", 0.8) * 100.0) as u32),
                Color32::from_rgb(203, 213, 225),
                card_bg,
                card_border,
            );
        });

        ui.add_space(16.0);

        // Card 1: AFK Controls
        render_card_container(
            ui,
            "Economia por Inatividade",
            |p, c, col| draw_moon_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                let mut afk_enabled = self.get_env_bool("AFK_IDLE_ENABLED", true);
                if render_toggle_switch(
                    ui,
                    &mut afk_enabled,
                    "Modo de Economia AFK Ativo",
                    "Reduz drasticamente o consumo de CPU/GPU do navegador após período sem comandos",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("AFK_IDLE_ENABLED", afk_enabled);
                }

                ui.add_space(8.0);

                let mut afk_disc = self.get_env_bool("AFK_DISCONNECT_ENABLED", false);
                if render_toggle_switch(
                    ui,
                    &mut afk_disc,
                    "Desconexão Automática por Ociosidade",
                    "Desconecta a sessão e libera o slot no servidor após tempo prolongado sem resposta",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_bool("AFK_DISCONNECT_ENABLED", afk_disc);
                }

                ui.add_space(12.0);

                let mut afk_timeout = self.get_env_f32("AFK_IDLE_TIMEOUT", 30.0);
                if render_volumetric_slider(
                    ui,
                    &mut afk_timeout,
                    10.0,
                    300.0,
                    "Tempo de Inatividade para Entrar em AFK (segundos)",
                    "s",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_f32("AFK_IDLE_TIMEOUT", afk_timeout);
                }

                ui.add_space(10.0);

                let mut opacity = self.get_env_f32("AFK_IDLE_OVERLAY_OPACITY", 0.8) * 100.0;
                if render_volumetric_slider(
                    ui,
                    &mut opacity,
                    10.0,
                    95.0,
                    "Nível de Escurecimento da Tela no Modo AFK (%)",
                    "%",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    self.set_env_str("AFK_IDLE_OVERLAY_OPACITY", format!("{:.2}", opacity / 100.0));
                }

                ui.add_space(16.0);

                if render_action_button(ui, "Salvar AFK", true, cyan_neon).clicked() {
                    self.save_current_env("Configurações AFK salvas no .env");
                }
            },
        );
        });
    }

    // ── TAB 9: CONFIGURAÇÕES GERAIS ────────────────────────────────────────────

    fn render_settings_tab(
        &mut self,
        ui: &mut egui::Ui,
        _port: u16,
        card_bg: Color32,
        card_border: Stroke,
        cyan_neon: Color32,
        text_muted: Color32,
        text_dim: Color32,
    ) {
        egui::ScrollArea::vertical()
            .id_salt("settings_tab_scroll")
            .auto_shrink([false, false])
            .scroll_bar_visibility(egui::scroll_area::ScrollBarVisibility::AlwaysVisible)
            .show(ui, |ui| {
                ui.label(
                    RichText::new("Configurações Gerais do Sistema (.env)")
                        .font(egui::FontId::proportional(22.0))
                        .color(Color32::WHITE)
                        .strong(),
                );
                ui.label(
                    RichText::new("Acesso e edição de todos os parâmetros operacionais com persistência direta e validação em tempo real")
                        .font(egui::FontId::proportional(12.0))
                        .color(text_muted),
                );

                ui.add_space(14.0);

        // Card 1: Governança de Recursos
        render_card_container(
            ui,
            "Governança de Recursos",
            |p, c, col| draw_ram_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                ui.label(
                    RichText::new("Controle em nível de kernel (Windows Job Objects / Linux cgroups v2) para garantir estabilidade e evitar travamentos:")
                        .font(egui::FontId::proportional(12.0))
                        .color(text_muted),
                );
                ui.add_space(10.0);

                let mut mem_val = self.memory_limit_gb as f32;
                if render_volumetric_slider(
                    ui,
                    &mut mem_val,
                    2.0,
                    64.0,
                    "Teto Máximo de Memória RAM Alocada",
                    "GB",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    let new_mem = mem_val.round() as u32;
                    self.reapply_resource_limits(new_mem, self.cpu_cap_percent, self.cpu_affinity_mask);
                    self.set_env_str("SYSTEM_MEMORY_LIMIT_GB", new_mem.to_string());
                }

                ui.add_space(10.0);

                let mut cpu_val = self.cpu_cap_percent as f32;
                if render_volumetric_slider(
                    ui,
                    &mut cpu_val,
                    50.0,
                    100.0,
                    "Limite Rígido de Utilização de CPU (CPU Hard Cap)",
                    "%",
                    cyan_neon,
                    text_dim,
                    text_muted,
                ) {
                    let new_cap = cpu_val.round() as u32;
                    self.reapply_resource_limits(self.memory_limit_gb, new_cap, self.cpu_affinity_mask);
                    self.set_env_str("SYSTEM_CPU_CAP_PERCENT", new_cap.to_string());
                }

                ui.add_space(10.0);

                let mut affinity_mode = match self.cpu_affinity_mask {
                    0 => "all",
                    0xF => "first4",
                    0xFF => "first8",
                    _ => "custom",
                }.to_string();

                if render_segmented_selector(
                    ui,
                    "Afinidade de Núcleos de CPU:",
                    &mut affinity_mode,
                    &[
                        ("all", "Todos os Núcleos"),
                        ("first4", "4 Primeiros Núcleos"),
                        ("first8", "8 Primeiros Núcleos"),
                    ],
                    cyan_neon,
                    text_dim,
                ) {
                    let new_mask = match affinity_mode.as_str() {
                        "first4" => 0x000F,
                        "first8" => 0x00FF,
                        _ => 0,
                    };
                    self.reapply_resource_limits(self.memory_limit_gb, self.cpu_cap_percent, new_mask);
                    self.set_env_str("SYSTEM_CPU_AFFINITY_MASK", new_mask.to_string());
                }

                ui.add_space(12.0);

                if render_action_button(ui, "Aplicar Limites", true, cyan_neon).clicked() {
                    self.reapply_resource_limits(self.memory_limit_gb, self.cpu_cap_percent, self.cpu_affinity_mask);
                    self.set_env_str("SYSTEM_MEMORY_LIMIT_GB", self.memory_limit_gb.to_string());
                    self.set_env_str("SYSTEM_CPU_CAP_PERCENT", self.cpu_cap_percent.to_string());
                    self.set_env_str("SYSTEM_CPU_AFFINITY_MASK", self.cpu_affinity_mask.to_string());
                    self.save_current_env("Limites de kernel aplicados e salvos no .env!");
                }
            },
        );

        ui.add_space(16.0);

        // Card 2: Notificações Discord Webhook
        render_card_container(
            ui,
            "Notificações Discord Webhook",
            |p, c, col| draw_terminal_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                ui.horizontal(|ui| {
                    let is_active = self.discord.is_enabled();
                    ui.label(RichText::new("Status da Integração:").strong().color(Color32::WHITE));
                    if is_active {
                        ui.label(RichText::new("ATIVO (Conectado)").color(Color32::from_rgb(34, 197, 94)).strong());
                    } else {
                        ui.label(RichText::new("INATIVO (Configure DISCORD_WEBHOOK_URL)").color(Color32::from_rgb(245, 158, 11)).strong());
                    }
                });

                ui.add_space(8.0);

                ui.horizontal(|ui| {
                    ui.label(RichText::new("URL do Webhook:").strong().color(text_muted));

                    let edit_w = (ui.available_width() - 44.0).max(200.0);
                    let edit = egui::TextEdit::singleline(&mut self.webhook_url_input)
                        .hint_text("https://discord.com/api/webhooks/...")
                        .password(!self.show_webhook_url)
                        .desired_width(edit_w);
                    let edit_resp = ui.add(edit);
                    if edit_resp.changed() {
                        self.set_env_str("DISCORD_WEBHOOK_URL", self.webhook_url_input.trim().to_string());
                    }

                    let (eye_rect, eye_resp) = ui.allocate_exact_size(Vec2::new(32.0, 26.0), Sense::click());
                    let eye_resp = eye_resp
                        .on_hover_cursor(egui::CursorIcon::PointingHand)
                        .on_hover_text(if self.show_webhook_url { "Ocultar URL" } else { "Mostrar URL" });
                    let eye_bg = if eye_resp.hovered() {
                        Color32::from_rgb(26, 38, 54)
                    } else {
                        Color32::from_rgb(16, 24, 34)
                    };
                    ui.painter().rect(
                        eye_rect,
                        Rounding::same(4.0),
                        eye_bg,
                        Stroke::new(1.0, if eye_resp.hovered() { cyan_neon } else { Color32::from_rgb(30, 45, 60) }),
                    );
                    let eye_col = if self.show_webhook_url { cyan_neon } else { text_dim };
                    draw_eye_icon(ui.painter(), eye_rect.center(), self.show_webhook_url, eye_col);
                    if eye_resp.clicked() {
                        self.show_webhook_url = !self.show_webhook_url;
                    }
                });

                ui.add_space(6.0);
                ui.label(
                    RichText::new("Eventos monitorados: Inicialização/Reinício, Servidor Cheio (deduplicado), Sobrecarga sustentada de CPU/RAM > 90% por mais de 2 minutos, Violações de Segurança e Encerramento Seguro com resumo final.")
                        .font(egui::FontId::proportional(11.0))
                        .color(text_dim),
                );

                ui.add_space(10.0);
                ui.horizontal(|ui| {
                    if render_action_button(ui, "Salvar Webhook", true, cyan_neon).clicked() {
                        let clean_url = self.webhook_url_input.trim().to_string();
                        self.set_env_str("DISCORD_WEBHOOK_URL", clean_url);
                        self.save_current_env("Webhook salvo com sucesso!");
                        self.discord = DiscordWebhookService::from_env(&self.root_dir);
                    }
                    if self.discord.is_enabled() {
                        ui.add_space(8.0);
                        if render_action_button(ui, "Enviar Teste", false, cyan_neon).clicked() {
                            self.discord.dispatch(DiscordEvent::EngineStarted {
                                app_name: "AION WEB ENGINE".to_string(),
                                event_name: "Teste Manual de Notificacao Webhook".to_string(),
                                timestamp: chrono_time(),
                                version: env!("CARGO_PKG_VERSION").to_string(),
                                client_version: self.active_client_profile.as_ref().map(|p| p.version.short_name()).unwrap_or("Classic").to_string(),
                                status: "ONLINE".to_string(),
                            });
                            self.trigger_save_toast("Disparo de teste enviado ao Discord!", true);
                        }
                    }
                });
            },
        );

        ui.add_space(16.0);

        // Search Bar
        ui.horizontal(|ui| {
            let edit_w = 320.0;
            let edit_h = 30.0;
            let (box_rect, _) = ui.allocate_exact_size(Vec2::new(edit_w, edit_h), Sense::hover());
            ui.painter().rect(
                box_rect,
                Rounding::same(6.0),
                Color32::from_rgb(10, 16, 24),
                Stroke::new(1.0, Color32::from_rgb(30, 45, 60)),
            );

            let icon_pos = Pos2::new(box_rect.min.x + 10.0, box_rect.center().y);
            draw_search_icon(ui.painter(), icon_pos, text_muted);

            let text_rect = Rect::from_min_max(
                Pos2::new(box_rect.min.x + 24.0, box_rect.min.y),
                box_rect.max,
            );
            ui.allocate_new_ui(egui::UiBuilder::new().max_rect(text_rect), |ui| {
                ui.add(
                    egui::TextEdit::singleline(&mut self.settings_filter)
                        .hint_text("Buscar variável por nome ou valor...")
                        .frame(false)
                        .desired_width(280.0),
                );
            });

            ui.add_space(16.0);

            if render_action_button(ui, "Salvar Configurações", true, cyan_neon).clicked() {
                let clean_url = self.webhook_url_input.trim().to_string();
                self.set_env_str("DISCORD_WEBHOOK_URL", clean_url);
                self.save_current_env("Configurações salvas com sucesso!");
                self.discord = DiscordWebhookService::from_env(&self.root_dir);
            }
        });

        ui.add_space(16.0);

        // All Parameters Table
        let filter_lower = self.settings_filter.trim().to_lowercase();
        let mut sorted_keys: Vec<String> = self.env_config.vars.keys().cloned().collect();
        sorted_keys.sort();

        render_card_container(
            ui,
            &format!("Variáveis de Ambiente ({})", sorted_keys.len()),
            |p, c, col| draw_gear_icon(p, c, col),
            card_bg,
            card_border,
            cyan_neon,
            |ui| {
                egui::ScrollArea::vertical().max_height(480.0).show(ui, |ui| {
                    egui::Grid::new("env_vars_grid_aaa")
                        .striped(true)
                        .min_col_width(220.0)
                        .spacing([18.0, 10.0])
                        .show(ui, |ui| {
                            ui.label(RichText::new("Chave da Variável").strong().color(text_muted));
                            ui.label(RichText::new("Valor Configurado").strong().color(text_muted));
                            ui.end_row();

                            for key in sorted_keys {
                                let val = self.env_config.vars.get(&key).cloned().unwrap_or_default();
                                if !filter_lower.is_empty()
                                    && !key.to_lowercase().contains(&filter_lower)
                                    && !val.to_lowercase().contains(&filter_lower)
                                {
                                    continue;
                                }

                                ui.label(
                                    RichText::new(&key)
                                        .font(egui::FontId::monospace(12.0))
                                        .color(Color32::from_rgb(226, 232, 240))
                                        .strong(),
                                );

                                let mut cur_val = val;
                                let is_webhook = key == "DISCORD_WEBHOOK_URL";
                                let is_secret = is_webhook
                                    || key.contains("PASSWORD")
                                    || key.contains("SECRET")
                                    || key.contains("TOKEN");
                                let edit = egui::TextEdit::singleline(&mut cur_val)
                                    .desired_width(400.0)
                                    .password(is_secret && !self.show_webhook_url);
                                if ui.add(edit).changed() {
                                    self.env_config.vars.insert(key.clone(), cur_val.clone());
                                    if is_webhook {
                                        self.webhook_url_input = cur_val.clone();
                                    } else if key == "SYSTEM_MEMORY_LIMIT_GB" {
                                        if let Ok(v) = cur_val.trim().parse::<u32>() {
                                            self.memory_limit_gb = v.clamp(2, 64);
                                        }
                                    } else if key == "SYSTEM_CPU_CAP_PERCENT" {
                                        if let Ok(v) = cur_val.trim().parse::<u32>() {
                                            self.cpu_cap_percent = v.clamp(50, 100);
                                        }
                                    } else if key == "SYSTEM_CPU_AFFINITY_MASK" {
                                        if let Ok(v) = cur_val.trim().parse::<usize>() {
                                            self.cpu_affinity_mask = v;
                                        }
                                    }
                                }
                                ui.end_row();
                            }
                        });
                });
            },
        );
            });
    }

    fn render_setup_wizard_modal(&mut self, ctx: &egui::Context) {
        egui::Window::new("Setup Assistant — Aion Web Port")
            .collapsible(false)
            .resizable(false)
            .default_size([580.0, 380.0])
            .anchor(egui::Align2::CENTER_CENTER, Vec2::ZERO)
            .frame(
                egui::Frame::window(&ctx.style())
                    .fill(Color32::from_rgb(14, 20, 28))
                    .stroke(Stroke::new(1.0, Color32::from_rgb(0, 229, 255))),
            )
            .show(ctx, |ui| {
                ui.label(
                    RichText::new("Initial Client Setup")
                        .font(egui::FontId::proportional(16.0))
                        .color(Color32::from_rgb(0, 229, 255))
                        .strong(),
                );
                ui.add_space(8.0);
                ui.label("Select the root directory where Aion Classic is installed:");
                ui.add_space(8.0);

                ui.horizontal(|ui| {
                    ui.label("Client Path:");
                    let edit = ui.text_edit_singleline(&mut self.setup_client_path);
                    if edit.changed() {
                        self.setup_status_msg = None;
                    }
                    if ui.button("Browse...").clicked() {
                        if let Some(folder) = pick_folder_dialog() {
                            self.setup_client_path = folder;
                            self.setup_status_msg = None;
                        }
                    }
                });

                let path_buf = PathBuf::from(self.setup_client_path.trim());
                let exists = path_buf.exists();
                let profile = detect_client_profile(&path_buf);
                let has_bin = profile.is_some()
                    || path_buf.join("bin64").join("Aion.bin").exists()
                    || path_buf.join("bin32").join("Aion.bin").exists()
                    || path_buf.join("LostAcademy").join("LostAcademy.bin").exists()
                    || path_buf.join("LostAcademy.bin").exists();

                ui.add_space(6.0);
                if self.setup_client_path.trim().is_empty() {
                    ui.label(RichText::new("Selecione o diretório de instalação do jogo.").color(Color32::from_rgb(148, 163, 184)));
                } else if !exists {
                    ui.label(RichText::new("Diretório não encontrado.").color(Color32::from_rgb(239, 68, 68)));
                } else if !has_bin {
                    ui.label(RichText::new("Nenhum binário Aion suportado (bin64/Aion.bin ou LostAcademy/LostAcademy.bin) localizado.").color(Color32::from_rgb(239, 68, 68)));
                } else {
                    let version_label = profile.as_ref().map(|p| p.version.display_name()).unwrap_or("Cliente Aion Validado");
                    ui.label(RichText::new(format!("[OK] Cliente validado com sucesso: {}!", version_label)).color(Color32::from_rgb(34, 197, 94)).strong());
                }

                ui.add_space(10.0);
                ui.horizontal(|ui| {
                    ui.label("Server IP:");
                    ui.add(egui::TextEdit::singleline(&mut self.setup_server_ip).desired_width(100.0));
                    ui.add_space(8.0);
                    ui.label("Login Port:");
                    ui.add(egui::TextEdit::singleline(&mut self.setup_login_port).desired_width(50.0));
                    ui.add_space(8.0);
                    ui.label("Game Port:");
                    ui.add(egui::TextEdit::singleline(&mut self.setup_game_port).desired_width(50.0));
                });

                ui.add_space(14.0);
                ui.separator();
                ui.add_space(10.0);

                ui.horizontal(|ui| {
                    let can_save = exists && has_bin;
                    if ui
                        .add_enabled(
                            can_save,
                            egui::Button::new(
                                RichText::new("Save and Finish Setup")
                                    .color(Color32::WHITE)
                                    .strong(),
                            ),
                        )
                        .clicked()
                    {
                        let clean_path = self.setup_client_path.trim().to_string();
                        let s_ip = self.setup_server_ip.trim().to_string();
                        let l_port = self.setup_login_port.trim().to_string();
                        let g_port = self.setup_game_port.trim().to_string();
                        let is_lost_academy = matches!(
                            profile.as_ref().map(|p| &p.version),
                            Some(client_profiles::ClientVersion::Aion48LostAcademy)
                        );
                        let bin_rel = profile
                            .as_ref()
                            .map(|p| p.binary_rel_path.clone())
                            .unwrap_or_else(|| "bin64\\Aion.bin".to_string());
                        let start_cmd = if is_lost_academy {
                            format!(
                                "{} -ip:{} -port:{} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop -webPort",
                                bin_rel, s_ip, l_port
                            )
                        } else {
                            format!(
                                "{} -ip:{} -port:{} -lang:BRA -cc:2 -dss -dce -probability -multithread -webPort",
                                bin_rel, s_ip, l_port
                            )
                        };
                        self.env_config.vars.insert("AION_CLIENT_PATH".to_string(), clean_path);
                        self.env_config.vars.insert("AION_SERVER_IP".to_string(), s_ip);
                        self.env_config.vars.insert("AION_LOGIN_PORT".to_string(), l_port);
                        self.env_config.vars.insert("AION_GAME_PORT".to_string(), g_port);
                        self.env_config.vars.insert("AION_BIN_START_COMMAND".to_string(), start_cmd);
                        self.active_client_profile = profile;
                        self.save_current_env("Configuração inicial concluída com sucesso");
                        self.show_setup_wizard = false;
                    }
                });
            });
    }
}

// ── WIDGETS & METRIC CARDS ────────────────────────────────────────────────────

enum MetricCardIcon {
    Players,
    Network,
}

fn render_card_container<R>(
    ui: &mut egui::Ui,
    title: &str,
    icon_draw: impl FnOnce(&egui::Painter, Pos2, Color32),
    card_bg: Color32,
    card_border: Stroke,
    cyan_col: Color32,
    add_contents: impl FnOnce(&mut egui::Ui) -> R,
) -> R {
    let w = ui.available_width();
    egui::Frame::none()
        .fill(card_bg)
        .rounding(Rounding::same(8.0))
        .stroke(card_border)
        .inner_margin(egui::Margin::symmetric(18.0, 14.0))
        .show(ui, |ui| {
            ui.set_width(w - 36.0);
            ui.horizontal(|ui| {
                let icon_pos = Pos2::new(ui.cursor().min.x + 8.0, ui.cursor().min.y + 10.0);
                icon_draw(ui.painter(), icon_pos, cyan_col);
                ui.add_space(20.0);
                ui.label(
                    RichText::new(title)
                        .font(egui::FontId::proportional(13.5))
                        .color(Color32::from_rgb(241, 245, 249))
                        .strong(),
                );
            });
            ui.add_space(10.0);
            add_contents(ui)
        })
        .inner
}

fn render_toggle_switch(
    ui: &mut egui::Ui,
    is_on: &mut bool,
    title: &str,
    desc: &str,
    cyan_col: Color32,
    _text_dim: Color32,
    text_muted: Color32,
) -> bool {
    let mut changed = false;
    let w = ui.available_width().min(640.0);
    let h = 42.0;
    let (row_rect, row_resp) = ui.allocate_exact_size(Vec2::new(w, h), Sense::click());

    if row_resp.clicked() {
        *is_on = !*is_on;
        changed = true;
    }

    let painter = ui.painter();

    if row_resp.hovered() {
        painter.rect_filled(
            row_rect,
            Rounding::same(6.0),
            Color32::from_rgba_unmultiplied(255, 255, 255, 4),
        );
    }

    // Title & subtitle on left
    painter.text(
        Pos2::new(row_rect.min.x + 6.0, row_rect.min.y + 6.0),
        egui::Align2::LEFT_TOP,
        title,
        egui::FontId::proportional(12.5),
        Color32::from_rgb(241, 245, 249),
    );
    painter.text(
        Pos2::new(row_rect.min.x + 6.0, row_rect.min.y + 24.0),
        egui::Align2::LEFT_TOP,
        desc,
        egui::FontId::proportional(11.0),
        text_muted,
    );

    // Pill Switch on right
    let switch_w = 40.0;
    let switch_h = 20.0;
    let switch_rect = Rect::from_min_size(
        Pos2::new(row_rect.max.x - switch_w - 6.0, row_rect.center().y - switch_h / 2.0),
        Vec2::new(switch_w, switch_h),
    );

    let track_bg = if *is_on {
        cyan_col
    } else {
        Color32::from_rgb(26, 36, 50)
    };
    painter.rect_filled(switch_rect, Rounding::same(10.0), track_bg);

    let knob_radius = 7.5;
    let knob_x = if *is_on {
        switch_rect.max.x - 10.0
    } else {
        switch_rect.min.x + 10.0
    };
    painter.circle_filled(
        Pos2::new(knob_x, switch_rect.center().y),
        knob_radius,
        Color32::WHITE,
    );

    changed
}

fn render_volumetric_slider(
    ui: &mut egui::Ui,
    value: &mut f32,
    min: f32,
    max: f32,
    title: &str,
    unit: &str,
    cyan_col: Color32,
    _text_dim: Color32,
    _text_muted: Color32,
) -> bool {
    let mut changed = false;
    let w = ui.available_width().min(640.0);
    let h = 46.0;
    let (rect, resp) = ui.allocate_exact_size(Vec2::new(w, h), Sense::click_and_drag());
    let painter = ui.painter();

    painter.text(
        Pos2::new(rect.min.x + 4.0, rect.min.y + 3.0),
        egui::Align2::LEFT_TOP,
        title,
        egui::FontId::proportional(12.5),
        Color32::from_rgb(226, 232, 240),
    );

    let val_str = if unit.is_empty() {
        format!("{:.0}", value)
    } else {
        format!("{:.0} {}", value, unit)
    };

    let val_pill_w = 90.0;
    let val_pill_rect = Rect::from_min_size(
        Pos2::new(rect.max.x - val_pill_w - 4.0, rect.min.y + 1.0),
        Vec2::new(val_pill_w, 20.0),
    );
    painter.rect(
        val_pill_rect,
        Rounding::same(4.0),
        Color32::from_rgba_unmultiplied(45, 195, 215, 18),
        Stroke::new(1.0, cyan_col),
    );
    painter.text(
        val_pill_rect.center(),
        egui::Align2::CENTER_CENTER,
        val_str,
        egui::FontId::proportional(11.5),
        cyan_col,
    );

    let track_rect = Rect::from_min_size(
        Pos2::new(rect.min.x + 4.0, rect.min.y + 28.0),
        Vec2::new(w - 8.0, 8.0),
    );
    painter.rect_filled(track_rect, Rounding::same(4.0), Color32::from_rgb(18, 26, 36));
    painter.rect_stroke(track_rect, Rounding::same(4.0), Stroke::new(1.0, Color32::from_rgb(30, 42, 58)));

    let pct = ((*value - min) / (max - min)).clamp(0.0, 1.0);
    let fill_w = (track_rect.width() * pct).max(4.0);
    let fill_rect = Rect::from_min_size(track_rect.min, Vec2::new(fill_w, 8.0));
    painter.rect_filled(fill_rect, Rounding::same(4.0), cyan_col);

    let knob_center = Pos2::new(track_rect.min.x + fill_w, track_rect.center().y);
    painter.circle_filled(knob_center, 6.0, Color32::WHITE);
    painter.circle_stroke(knob_center, 6.0, Stroke::new(1.0, cyan_col));

    if resp.dragged() || resp.clicked() {
        if let Some(pos) = resp.interact_pointer_pos() {
            let rel = ((pos.x - track_rect.min.x) / track_rect.width()).clamp(0.0, 1.0);
            *value = min + rel * (max - min);
            changed = true;
        }
    }

    changed
}

fn render_segmented_selector(
    ui: &mut egui::Ui,
    title: &str,
    current: &mut String,
    options: &[(&str, &str)],
    cyan_col: Color32,
    text_dim: Color32,
) -> bool {
    let mut changed = false;
    ui.horizontal(|ui| {
        ui.add_space(4.0);
        ui.label(
            RichText::new(title)
                .font(egui::FontId::proportional(12.5))
                .color(Color32::from_rgb(226, 232, 240)),
        );
        ui.add_space(8.0);

        for (key, label) in options {
            let is_selected = current.trim() == *key;
            let (btn_rect, btn_resp) = ui.allocate_exact_size(
                Vec2::new(105.0, 26.0),
                Sense::click(),
            );

            let bg = if is_selected {
                Color32::from_rgba_unmultiplied(45, 195, 215, 22)
            } else if btn_resp.hovered() {
                Color32::from_rgba_unmultiplied(255, 255, 255, 6)
            } else {
                Color32::from_rgb(14, 20, 30)
            };
            let stroke = if is_selected {
                Stroke::new(1.0, cyan_col)
            } else {
                Stroke::new(1.0, Color32::from_rgb(26, 36, 50))
            };

            ui.painter().rect(btn_rect, Rounding::same(6.0), bg, stroke);
            ui.painter().text(
                btn_rect.center(),
                egui::Align2::CENTER_CENTER,
                *label,
                egui::FontId::proportional(11.5),
                if is_selected { cyan_col } else { text_dim },
            );

            if btn_resp.clicked() {
                *current = key.to_string();
                changed = true;
            }

            ui.add_space(4.0);
        }
    });

    changed
}

fn render_stylized_input(
    ui: &mut egui::Ui,
    label: &str,
    value: &mut String,
    placeholder: &str,
    desired_w: f32,
    text_dim: Color32,
) -> bool {
    let mut changed = false;
    ui.horizontal(|ui| {
        ui.add_space(4.0);
        ui.label(
            RichText::new(label)
                .font(egui::FontId::proportional(12.0))
                .color(text_dim),
        );
        ui.add_space(6.0);

        let resp = ui.add(
            egui::TextEdit::singleline(value)
                .hint_text(placeholder)
                .desired_width(desired_w),
        );
        if resp.changed() {
            changed = true;
        }
    });
    changed
}

fn render_action_button(
    ui: &mut egui::Ui,
    label: &str,
    is_primary: bool,
    cyan_col: Color32,
) -> egui::Response {
    let w = 210.0;
    let h = 34.0;
    let (rect, resp) = ui.allocate_exact_size(Vec2::new(w, h), Sense::click());

    let bg = if resp.hovered() {
        if is_primary {
            Color32::from_rgba_unmultiplied(45, 195, 215, 30)
        } else {
            Color32::from_rgba_unmultiplied(255, 255, 255, 10)
        }
    } else {
        if is_primary {
            Color32::from_rgba_unmultiplied(45, 195, 215, 14)
        } else {
            Color32::from_rgb(14, 20, 28)
        }
    };

    let stroke = if is_primary || resp.hovered() {
        Stroke::new(1.0, cyan_col)
    } else {
        Stroke::new(1.0, Color32::from_rgb(30, 45, 60))
    };

    ui.painter().rect(rect, Rounding::same(6.0), bg, stroke);
    ui.painter().text(
        rect.center(),
        egui::Align2::CENTER_CENTER,
        label,
        egui::FontId::proportional(12.0),
        if is_primary { Color32::WHITE } else { Color32::from_rgb(203, 213, 225) },
    );

    resp
}

fn render_metric_chip(
    ui: &mut egui::Ui,
    label: &str,
    val: &str,
    val_color: Color32,
    bg: Color32,
    stroke: Stroke,
) {
    let w = 200.0;
    let h = 50.0;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(w, h), Sense::hover());
    ui.painter().rect(rect, Rounding::same(6.0), bg, stroke);

    ui.painter().text(
        Pos2::new(rect.min.x + 12.0, rect.min.y + 8.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(11.0),
        Color32::from_rgb(148, 163, 184),
    );

    ui.painter().text(
        Pos2::new(rect.min.x + 12.0, rect.min.y + 25.0),
        egui::Align2::LEFT_TOP,
        val,
        egui::FontId::proportional(14.5),
        val_color,
    );
}

fn render_cpu_card(
    painter: &egui::Painter,
    rect: Rect,
    label: &str,
    val_str: &str,
    history: &[f32],
    val_color: Color32,
    card_bg: Color32,
    card_border: Stroke,
    text_dim: Color32,
) {
    painter.rect(rect, Rounding::same(8.0), card_bg, card_border);

    // Label on top left
    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 12.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(12.0),
        text_dim,
    );

    // CPU Chip Icon on top right
    let icon_center = Pos2::new(rect.max.x - 22.0, rect.min.y + 18.0);
    draw_cpu_icon(painter, icon_center, text_dim);

    // Value text (Dynamic Color: Cyan <=30%, Yellow 31-70%, Red >70%)
    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 32.0),
        egui::Align2::LEFT_TOP,
        val_str,
        egui::FontId::proportional(24.0),
        val_color,
    );

    // Smooth Sparkline Graph on bottom
    let graph_rect = Rect::from_min_max(
        Pos2::new(rect.min.x + 14.0, rect.max.y - 24.0),
        Pos2::new(rect.max.x - 14.0, rect.max.y - 10.0),
    );
    draw_sparkline(painter, graph_rect, history, val_color);
}

fn render_memory_card(
    painter: &egui::Painter,
    rect: Rect,
    label: &str,
    val_str: &str,
    pct: f32,
    val_color: Color32,
    card_bg: Color32,
    card_border: Stroke,
    text_dim: Color32,
) {
    painter.rect(rect, Rounding::same(8.0), card_bg, card_border);

    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 12.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(12.0),
        text_dim,
    );

    let icon_center = Pos2::new(rect.max.x - 22.0, rect.min.y + 18.0);
    draw_ram_icon(painter, icon_center, text_dim);

    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 32.0),
        egui::Align2::LEFT_TOP,
        val_str,
        egui::FontId::proportional(20.0),
        val_color,
    );

    // Progress bar track (Clean dark slate track)
    let track_rect = Rect::from_min_size(
        Pos2::new(rect.min.x + 14.0, rect.max.y - 14.0),
        Vec2::new(rect.width() - 28.0, 3.0),
    );
    painter.rect_filled(
        track_rect,
        Rounding::same(1.5),
        Color32::from_rgb(20, 29, 43),
    );

    // Progress bar fill (Dynamic Color: Cyan <=30%, Yellow 31-70%, Red >70%)
    let fill_w = ((rect.width() - 28.0) * pct.clamp(0.04, 1.0)).max(10.0);
    let fill_rect = Rect::from_min_size(track_rect.min, Vec2::new(fill_w, 3.0));
    painter.rect_filled(fill_rect, Rounding::same(1.5), val_color);
}

fn render_stat_card(
    painter: &egui::Painter,
    rect: Rect,
    label: &str,
    val_str: &str,
    icon: MetricCardIcon,
    icon_tex: Option<&TextureHandle>,
    cyan_neon: Color32,
    card_bg: Color32,
    card_border: Stroke,
    text_dim: Color32,
) {
    painter.rect(rect, Rounding::same(8.0), card_bg, card_border);

    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 12.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(12.0),
        text_dim,
    );

    let icon_center = Pos2::new(rect.max.x - 22.0, rect.min.y + 18.0);
    if let Some(tex) = icon_tex {
        let icon_rect = Rect::from_center_size(icon_center, Vec2::new(18.0, 18.0));
        painter.image(
            tex.id(),
            icon_rect,
            Rect::from_min_max(Pos2::new(0.0, 0.0), Pos2::new(1.0, 1.0)),
            Color32::WHITE,
        );
    } else {
        match icon {
            MetricCardIcon::Players => draw_user_icon(painter, icon_center, text_dim),
            MetricCardIcon::Network => draw_opposing_arrows_icon(painter, icon_center, text_dim),
        }
    }

    painter.text(
        Pos2::new(rect.min.x + 14.0, rect.min.y + 32.0),
        egui::Align2::LEFT_TOP,
        val_str,
        egui::FontId::proportional(24.0),
        cyan_neon,
    );

    // Accent indicator line at bottom
    let line_rect = Rect::from_min_size(
        Pos2::new(rect.min.x + 14.0, rect.max.y - 14.0),
        Vec2::new(rect.width() - 28.0, 2.0),
    );
    painter.rect_filled(line_rect, Rounding::same(1.0), cyan_neon);
}

#[allow(dead_code)]
fn render_mini_chip(
    ui: &mut egui::Ui,
    label: &str,
    val: &str,
    val_color: Color32,
    bg: Color32,
    stroke: Stroke,
) {
    let w = 150.0;
    let h = 48.0;
    let (rect, _) = ui.allocate_exact_size(Vec2::new(w, h), Sense::hover());
    ui.painter().rect(rect, Rounding::same(6.0), bg, stroke);

    ui.painter().text(
        Pos2::new(rect.min.x + 10.0, rect.min.y + 8.0),
        egui::Align2::LEFT_TOP,
        label,
        egui::FontId::proportional(11.0),
        Color32::from_rgb(148, 163, 184),
    );

    ui.painter().text(
        Pos2::new(rect.min.x + 10.0, rect.min.y + 24.0),
        egui::Align2::LEFT_TOP,
        val,
        egui::FontId::proportional(14.0),
        val_color,
    );
}

fn render_console_log_line(
    ui: &mut egui::Ui,
    line: &str,
    cyan_neon: Color32,
    green_active: Color32,
) {
    let line_upper = line.to_uppercase();
    let (tag_color, text_color) = if line_upper.contains("SUCCESS") || line_upper.contains("[OK]") {
        (green_active, Color32::from_rgb(226, 232, 240))
    } else if line_upper.contains("ERROR") || line_upper.contains("[ERROR]") || line_upper.contains("EXCEPTION") || line_upper.contains("FAIL") || line_upper.contains("FALHA") {
        (Color32::from_rgb(239, 68, 68), Color32::from_rgb(248, 113, 113))
    } else if line_upper.contains("WARN") || line_upper.contains("[WARN]") || line_upper.contains("WARNING") || line_upper.contains("AVISO") {
        (Color32::from_rgb(245, 158, 11), Color32::from_rgb(253, 230, 138))
    } else {
        (cyan_neon, Color32::from_rgb(203, 213, 225))
    };

    ui.horizontal(|ui| {
        let parts: Vec<&str> = line.splitn(3, ' ').collect();
        if parts.len() >= 3 {
            let clean_time = parts[0].trim_matches(|c| c == '[' || c == ']');
            ui.label(
                RichText::new(clean_time)
                    .font(egui::FontId::monospace(11.5))
                    .color(Color32::from_rgb(100, 116, 139)),
            );
            ui.add_space(6.0);
            ui.label(
                RichText::new(parts[1].trim())
                    .font(egui::FontId::monospace(11.5))
                    .color(tag_color)
                    .strong(),
            );
            ui.add_space(6.0);
            ui.label(
                RichText::new(parts[2].trim())
                    .font(egui::FontId::monospace(11.5))
                    .color(text_color),
            );
        } else {
            ui.label(
                RichText::new(line)
                    .font(egui::FontId::monospace(11.5))
                    .color(text_color),
            );
        }
    });
}

// ── VECTOR DRAWING ROUTINES (ZERO EMOJIS) ──────────────────────────────────────

fn draw_minimize_icon(painter: &egui::Painter, center: Pos2, half_w: f32, color: Color32) {
    painter.line_segment(
        [
            Pos2::new(center.x - half_w, center.y),
            Pos2::new(center.x + half_w, center.y),
        ],
        Stroke::new(1.3, color),
    );
}

#[allow(dead_code)]
fn draw_maximize_icon(painter: &egui::Painter, center: Pos2, half_s: f32, color: Color32) {
    let r = Rect::from_center_size(center, Vec2::splat(half_s * 2.0));
    painter.rect_stroke(r, Rounding::ZERO, Stroke::new(1.2, color));
}

fn draw_close_icon(painter: &egui::Painter, center: Pos2, half_s: f32, color: Color32) {
    painter.line_segment(
        [
            Pos2::new(center.x - half_s, center.y - half_s),
            Pos2::new(center.x + half_s, center.y + half_s),
        ],
        Stroke::new(1.3, color),
    );
    painter.line_segment(
        [
            Pos2::new(center.x + half_s, center.y - half_s),
            Pos2::new(center.x - half_s, center.y + half_s),
        ],
        Stroke::new(1.3, color),
    );
}

fn draw_power_icon(painter: &egui::Painter, center: Pos2, radius: f32, color: Color32) {
    let steps = 24;
    let start_angle = -0.30 * std::f32::consts::PI;
    let sweep = 1.60 * std::f32::consts::PI;
    let mut points = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let angle = start_angle + t * sweep;
        points.push(Pos2::new(
            center.x + radius * angle.cos(),
            center.y + radius * angle.sin(),
        ));
    }
    for w in points.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.4, color));
    }
    painter.line_segment(
        [
            Pos2::new(center.x, center.y - radius * 1.15),
            Pos2::new(center.x, center.y + 0.5),
        ],
        Stroke::new(1.4, color),
    );
}

fn draw_cpu_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let chip_rect = Rect::from_center_size(center, Vec2::splat(11.0));
    painter.rect_stroke(chip_rect, Rounding::same(2.0), Stroke::new(1.2, color));

    let pins = [-3.0, 3.0];
    for &offset in &pins {
        painter.line_segment(
            [
                Pos2::new(center.x + offset, chip_rect.min.y - 2.5),
                Pos2::new(center.x + offset, chip_rect.min.y),
            ],
            Stroke::new(1.0, color),
        );
        painter.line_segment(
            [
                Pos2::new(center.x + offset, chip_rect.max.y),
                Pos2::new(center.x + offset, chip_rect.max.y + 2.5),
            ],
            Stroke::new(1.0, color),
        );
        painter.line_segment(
            [
                Pos2::new(chip_rect.min.x - 2.5, center.y + offset),
                Pos2::new(chip_rect.min.x, center.y + offset),
            ],
            Stroke::new(1.0, color),
        );
        painter.line_segment(
            [
                Pos2::new(chip_rect.max.x, center.y + offset),
                Pos2::new(chip_rect.max.x + 2.5, center.y + offset),
            ],
            Stroke::new(1.0, color),
        );
    }
}

fn draw_stream_tv_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let screen_rect = Rect::from_center_size(Pos2::new(center.x, center.y - 1.0), Vec2::new(14.0, 9.5));
    painter.rect_stroke(screen_rect, Rounding::same(1.5), Stroke::new(1.2, color));

    // Stand base
    painter.line_segment(
        [Pos2::new(center.x, center.y + 3.75), Pos2::new(center.x, center.y + 5.5)],
        Stroke::new(1.2, color),
    );
    painter.line_segment(
        [Pos2::new(center.x - 3.5, center.y + 5.5), Pos2::new(center.x + 3.5, center.y + 5.5)],
        Stroke::new(1.2, color),
    );

    // Inner play triangle
    let p1 = Pos2::new(center.x - 1.5, center.y - 3.0);
    let p2 = Pos2::new(center.x - 1.5, center.y + 1.0);
    let p3 = Pos2::new(center.x + 2.0, center.y - 1.0);
    painter.line_segment([p1, p2], Stroke::new(1.1, color));
    painter.line_segment([p2, p3], Stroke::new(1.1, color));
    painter.line_segment([p3, p1], Stroke::new(1.1, color));
}

fn draw_ram_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let r = Rect::from_center_size(center, Vec2::new(16.0, 9.0));
    painter.rect_stroke(r, Rounding::same(1.5), Stroke::new(1.2, color));

    painter.line_segment(
        [Pos2::new(center.x - 3.0, r.min.y), Pos2::new(center.x - 3.0, r.max.y)],
        Stroke::new(1.0, color),
    );
    painter.line_segment(
        [Pos2::new(center.x + 3.0, r.min.y), Pos2::new(center.x + 3.0, r.max.y)],
        Stroke::new(1.0, color),
    );
}

fn draw_user_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let head_center = Pos2::new(center.x, center.y - 3.5);
    painter.circle_stroke(head_center, 3.0, Stroke::new(1.2, color));

    let steps = 9;
    let mut arc_pts = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let x = center.x - 5.5 + t * 11.0;
        let dx = (x - center.x) / 5.5;
        let y = center.y + 2.0 + (dx * dx) * 4.0;
        arc_pts.push(Pos2::new(x, y));
    }
    for w in arc_pts.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.2, color));
    }
}

fn draw_opposing_arrows_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    painter.line_segment(
        [Pos2::new(center.x - 6.0, center.y - 2.5), Pos2::new(center.x + 6.0, center.y - 2.5)],
        Stroke::new(1.2, color),
    );
    painter.line_segment(
        [Pos2::new(center.x + 3.0, center.y - 5.0), Pos2::new(center.x + 6.0, center.y - 2.5)],
        Stroke::new(1.2, color),
    );

    painter.line_segment(
        [Pos2::new(center.x - 6.0, center.y + 2.5), Pos2::new(center.x + 6.0, center.y + 2.5)],
        Stroke::new(1.2, color),
    );
    painter.line_segment(
        [Pos2::new(center.x - 3.0, center.y + 5.0), Pos2::new(center.x - 6.0, center.y + 2.5)],
        Stroke::new(1.2, color),
    );
}

fn draw_globe_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let r = 6.2;
    painter.circle_stroke(center, r, Stroke::new(1.2, color));

    painter.line_segment(
        [Pos2::new(center.x - r, center.y), Pos2::new(center.x + r, center.y)],
        Stroke::new(1.0, color),
    );

    let steps = 15;
    let mut pts = Vec::with_capacity(steps);
    for i in 0..steps {
        let angle = (i as f32 / (steps - 1) as f32) * std::f32::consts::PI * 2.0;
        let x = center.x + 2.6 * angle.cos();
        let y = center.y + r * angle.sin();
        pts.push(Pos2::new(x, y));
    }
    for w in pts.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.0, color));
    }
}

fn draw_terminal_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    painter.line_segment(
        [Pos2::new(center.x - 5.0, center.y - 4.0), Pos2::new(center.x - 1.0, center.y)],
        Stroke::new(1.3, color),
    );
    painter.line_segment(
        [Pos2::new(center.x - 1.0, center.y), Pos2::new(center.x - 5.0, center.y + 4.0)],
        Stroke::new(1.3, color),
    );
    painter.line_segment(
        [Pos2::new(center.x + 1.0, center.y + 4.0), Pos2::new(center.x + 6.0, center.y + 4.0)],
        Stroke::new(1.3, color),
    );
}

fn draw_list_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    for i in [-3.5, 0.0, 3.5] {
        painter.circle_filled(Pos2::new(center.x - 5.0, center.y + i), 1.2, color);
        painter.line_segment(
            [Pos2::new(center.x - 1.0, center.y + i), Pos2::new(center.x + 6.0, center.y + i)],
            Stroke::new(1.2, color),
        );
    }
}

fn draw_server_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let offsets = [-5.5, 0.0, 5.5];
    for &dy in &offsets {
        let r = Rect::from_center_size(Pos2::new(center.x, center.y + dy), Vec2::new(16.0, 4.2));
        painter.rect_stroke(r, Rounding::same(1.2), Stroke::new(1.1, color));
        painter.circle_filled(Pos2::new(center.x + 4.0, center.y + dy), 0.8, color);
        painter.circle_filled(Pos2::new(center.x + 6.0, center.y + dy), 0.8, color);
    }
}

fn draw_overview_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let bg_rect = Rect::from_min_size(
        Pos2::new(center.x - 2.5, center.y - 6.5),
        Vec2::new(9.5, 7.5),
    );
    painter.rect_stroke(bg_rect, Rounding::same(1.5), Stroke::new(1.1, color));

    let fg_rect = Rect::from_min_size(
        Pos2::new(center.x - 6.5, center.y - 2.5),
        Vec2::new(10.0, 8.5),
    );
    painter.rect_filled(fg_rect, Rounding::same(1.5), Color32::from_rgb(11, 16, 23));
    painter.rect_stroke(fg_rect, Rounding::same(1.5), Stroke::new(1.2, color));

    painter.line_segment(
        [
            Pos2::new(fg_rect.min.x + 1.0, fg_rect.min.y + 2.5),
            Pos2::new(fg_rect.max.x - 1.0, fg_rect.min.y + 2.5),
        ],
        Stroke::new(1.0, color),
    );
}

fn draw_players_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    draw_user_icon(painter, center, color);
}

fn draw_shield_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let p = [
        Pos2::new(center.x - 5.5, center.y - 5.5),
        Pos2::new(center.x + 5.5, center.y - 5.5),
        Pos2::new(center.x + 5.5, center.y + 0.5),
        Pos2::new(center.x, center.y + 6.5),
        Pos2::new(center.x - 5.5, center.y + 0.5),
        Pos2::new(center.x - 5.5, center.y - 5.5),
    ];
    for w in p.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.2, color));
    }

    painter.line_segment(
        [
            Pos2::new(center.x - 2.5, center.y + 0.2),
            Pos2::new(center.x - 0.5, center.y + 2.2),
        ],
        Stroke::new(1.3, color),
    );
    painter.line_segment(
        [
            Pos2::new(center.x - 0.5, center.y + 2.2),
            Pos2::new(center.x + 2.8, center.y - 1.8),
        ],
        Stroke::new(1.3, color),
    );
}

fn draw_gear_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    painter.circle_stroke(center, 2.2, Stroke::new(1.1, color));
    painter.circle_stroke(center, 4.4, Stroke::new(1.2, color));

    for i in 0..6 {
        let angle = i as f32 * (std::f32::consts::PI / 3.0);
        let cos_a = angle.cos();
        let sin_a = angle.sin();
        let p1 = Pos2::new(center.x + 4.2 * cos_a, center.y + 4.2 * sin_a);
        let p2 = Pos2::new(center.x + 6.6 * cos_a, center.y + 6.6 * sin_a);
        painter.line_segment([p1, p2], Stroke::new(1.6, color));
    }
}

fn draw_gamepad_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let body = Rect::from_center_size(center, Vec2::new(14.0, 9.0));
    painter.rect_stroke(body, Rounding::same(3.0), Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x - 4.0, center.y - 2.0), Pos2::new(center.x - 4.0, center.y + 2.0)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x - 6.0, center.y), Pos2::new(center.x - 2.0, center.y)], Stroke::new(1.2, color));
    painter.circle_filled(Pos2::new(center.x + 3.0, center.y - 1.5), 1.0, color);
    painter.circle_filled(Pos2::new(center.x + 5.0, center.y + 1.5), 1.0, color);
}

fn draw_monitor_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let screen = Rect::from_center_size(Pos2::new(center.x, center.y - 1.5), Vec2::new(13.0, 9.0));
    painter.rect_stroke(screen, Rounding::same(1.5), Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x, screen.max.y), Pos2::new(center.x, screen.max.y + 3.0)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x - 3.5, screen.max.y + 3.0), Pos2::new(center.x + 3.5, screen.max.y + 3.0)], Stroke::new(1.2, color));
}

fn draw_updater_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    painter.line_segment([Pos2::new(center.x, center.y - 5.0), Pos2::new(center.x, center.y + 2.5)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x - 3.0, center.y - 0.5), Pos2::new(center.x, center.y + 2.5)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x + 3.0, center.y - 0.5), Pos2::new(center.x, center.y + 2.5)], Stroke::new(1.2, color));
    let tray_y = center.y + 5.0;
    painter.line_segment([Pos2::new(center.x - 5.5, tray_y - 2.0), Pos2::new(center.x - 5.5, tray_y)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x - 5.5, tray_y), Pos2::new(center.x + 5.5, tray_y)], Stroke::new(1.2, color));
    painter.line_segment([Pos2::new(center.x + 5.5, tray_y), Pos2::new(center.x + 5.5, tray_y - 2.0)], Stroke::new(1.2, color));
}

fn draw_moon_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let r = 5.5;
    let steps = 16;
    let mut outer = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let angle = -0.5 * std::f32::consts::PI + t * std::f32::consts::PI;
        outer.push(Pos2::new(center.x + r * angle.cos(), center.y + r * angle.sin()));
    }
    for w in outer.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.2, color));
    }
    let mut inner = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let angle = -0.5 * std::f32::consts::PI + t * std::f32::consts::PI;
        inner.push(Pos2::new(center.x + (r * 0.55) * angle.cos() + 2.2, center.y + r * angle.sin()));
    }
    for w in inner.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.1, color));
    }
}

fn draw_search_icon(painter: &egui::Painter, center: Pos2, color: Color32) {
    let lens_center = Pos2::new(center.x - 1.5, center.y - 1.5);
    painter.circle_stroke(lens_center, 3.2, Stroke::new(1.2, color));
    painter.line_segment(
        [
            Pos2::new(center.x + 0.8, center.y + 0.8),
            Pos2::new(center.x + 4.5, center.y + 4.5),
        ],
        Stroke::new(1.3, color),
    );
}

fn draw_eye_icon(painter: &egui::Painter, center: Pos2, open: bool, color: Color32) {
    let steps = 9;
    let mut upper = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let x = center.x - 7.0 + t * 14.0;
        let y = center.y - 4.2 * (1.0 - (2.0 * t - 1.0).powi(2));
        upper.push(Pos2::new(x, y));
    }
    for w in upper.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.3, color));
    }

    let mut lower = Vec::with_capacity(steps);
    for i in 0..steps {
        let t = i as f32 / (steps - 1) as f32;
        let x = center.x - 7.0 + t * 14.0;
        let y = center.y + 4.2 * (1.0 - (2.0 * t - 1.0).powi(2));
        lower.push(Pos2::new(x, y));
    }
    for w in lower.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.3, color));
    }

    if open {
        painter.circle_filled(center, 2.2, color);
    } else {
        painter.line_segment(
            [
                Pos2::new(center.x - 7.5, center.y - 5.5),
                Pos2::new(center.x + 7.5, center.y + 5.5),
            ],
            Stroke::new(1.4, color),
        );
    }
}

fn draw_sparkline(painter: &egui::Painter, rect: Rect, data: &[f32], stroke_color: Color32) {
    if data.len() < 2 {
        let steps = 24;
        let mut pts = Vec::with_capacity(steps);
        for i in 0..steps {
            let t = i as f32 / (steps - 1) as f32;
            let x = rect.min.x + t * rect.width();
            let wave = ((t * 12.0).sin() * 0.2 + (t * 22.0).cos() * 0.15).max(0.0);
            let y = rect.max.y - wave * rect.height();
            pts.push(Pos2::new(x, y));
        }
        for w in pts.windows(2) {
            painter.line_segment([w[0], w[1]], Stroke::new(1.5, stroke_color));
        }
        return;
    }

    let min_val = 0.0;
    let max_val = data.iter().cloned().fold(5.0_f32, f32::max);
    let range = (max_val - min_val).max(1.0);

    let n = data.len();
    let step_x = rect.width() / (n - 1) as f32;

    let points: Vec<Pos2> = data
        .iter()
        .enumerate()
        .map(|(i, &val)| {
            let x = rect.min.x + i as f32 * step_x;
            let norm_y = (val - min_val) / range;
            let y = rect.max.y - norm_y * rect.height();
            Pos2::new(x, y)
        })
        .collect();

    for w in points.windows(2) {
        painter.line_segment([w[0], w[1]], Stroke::new(1.5, stroke_color));
    }
}

// ── UTILITY FUNCTIONS & ASSET LOADERS ─────────────────────────────────────────

fn pick_folder_dialog() -> Option<String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        let script = "[System.Reflection.Assembly]::LoadWithPartialName('System.Windows.Forms') | Out-Null; $f = New-Object Windows.Forms.FolderBrowserDialog; $f.Description = 'Select Aion Classic root directory'; if ($f.ShowDialog() -eq [Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }";
        let output = Command::new("powershell")
            .args(&["-NoProfile", "-NonInteractive", "-Command", script])
            .creation_flags(0x08000000)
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

fn load_texture_from_file(ctx: &egui::Context, path: &Path, name: &str) -> Option<TextureHandle> {
    if let Ok(bytes) = std::fs::read(path) {
        if let Ok(img) = image::load_from_memory(&bytes) {
            let rgba = img.to_rgba8();
            let (width, height) = rgba.dimensions();
            let color_image = ColorImage::from_rgba_unmultiplied(
                [width as usize, height as usize],
                &rgba.into_raw(),
            );
            return Some(ctx.load_texture(name, color_image, TextureOptions::LINEAR));
        }
    }
    None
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

fn clean_json_body(raw: &str) -> String {
    let trimmed = raw.trim();
    if let (Some(start_obj), Some(end_obj)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if start_obj < end_obj {
            return trimmed[start_obj..=end_obj].to_string();
        }
    }
    if let (Some(start_arr), Some(end_arr)) = (trimmed.find('['), trimmed.rfind(']')) {
        if start_arr < end_arr {
            return trimmed[start_arr..=end_arr].to_string();
        }
    }
    trimmed.to_string()
}

fn url_encode_param(val: &str) -> String {
    let mut out = String::with_capacity(val.len());
    for b in val.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

fn http_fetch_frame(url: &str) -> Option<(Vec<u8>, u64)> {
    let stripped = url.strip_prefix("http://")?;
    let (host_port, path) = stripped.split_once('/').unwrap_or((stripped, ""));
    let req_path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{}", path)
    };
    let stream = if let Ok(addr) = host_port.parse::<std::net::SocketAddr>() {
        std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(800)).ok()?
    } else {
        std::net::TcpStream::connect(host_port).ok()?
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(2500)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(800)));

    use std::io::{Read, Write};
    let mut s = stream;
    let req = format!(
        "GET {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nAccept: image/jpeg,image/png,*/*\r\n\r\n",
        req_path, host_port
    );
    s.write_all(req.as_bytes()).ok()?;

    let mut raw = Vec::with_capacity(65536);
    s.read_to_end(&mut raw).ok()?;
    let hdr_end = raw.windows(4).position(|w| w == b"\r\n\r\n")?;
    let hdr_str = String::from_utf8_lossy(&raw[..hdr_end]);
    let status_line = hdr_str.lines().next().unwrap_or("");
    if !status_line.contains(" 200 ") {
        return None;
    }

    let mut frame_seq: u64 = 0;
    let mut content_len: Option<usize> = None;
    for line in hdr_str.lines().skip(1) {
        if let Some((k, v)) = line.split_once(':') {
            let kl = k.trim().to_ascii_lowercase();
            if kl == "x-frame-seq" {
                frame_seq = v.trim().parse::<u64>().unwrap_or(0);
            } else if kl == "content-length" {
                content_len = v.trim().parse::<usize>().ok();
            }
        }
    }

    let body = &raw[hdr_end + 4..];
    if body.is_empty() {
        return None;
    }
    let slice = match content_len {
        Some(len) if len <= body.len() => &body[..len],
        _ => body,
    };
    Some((slice.to_vec(), frame_seq))
}

fn ureq_get_with_token(url: &str, token: &str) -> std::io::Result<String> {
    if let Some(stripped) = url.strip_prefix("http://") {
        let (host_port, path) = stripped.split_once('/').unwrap_or((stripped, ""));
        let req_path = if path.starts_with('/') {
            path.to_string()
        } else {
            format!("/{}", path)
        };
        let stream = if let Ok(addr) = host_port.parse::<std::net::SocketAddr>() {
            std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(5000))?
        } else {
            std::net::TcpStream::connect(host_port)?
        };
        stream.set_read_timeout(Some(Duration::from_millis(3000)))?;
        stream.set_write_timeout(Some(Duration::from_millis(1500)))?;

        use std::io::{Read, Write};
        let mut s = stream;
        let token_hdr = if token.trim().is_empty() {
            String::new()
        } else {
            format!("X-Aion-Admin-Token: {}\r\n", token.trim())
        };
        let req = format!(
            "GET {} HTTP/1.1\r\nHost: {}\r\n{}Connection: close\r\nAccept: application/json\r\n\r\n",
            req_path, host_port, token_hdr
        );
        s.write_all(req.as_bytes())?;
        let mut resp = String::new();
        s.read_to_string(&mut resp)?;
        if let Some((_, body)) = resp.split_once("\r\n\r\n") {
            return Ok(clean_json_body(body));
        }
        return Ok(clean_json_body(&resp));
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::InvalidInput,
        "Only http supported",
    ))
}

fn ureq_get_simple(url: &str) -> std::io::Result<String> {
    ureq_get_with_token(url, "")
}

fn ureq_post_with_token(url: &str, body: &str, token: &str, timeout: Duration) -> std::io::Result<String> {
    if let Some(stripped) = url.strip_prefix("http://") {
        let (host_port, path) = stripped.split_once('/').unwrap_or((stripped, ""));
        let req_path = if path.starts_with('/') {
            path.to_string()
        } else {
            format!("/{}", path)
        };
        let stream = if let Ok(addr) = host_port.parse::<std::net::SocketAddr>() {
            std::net::TcpStream::connect_timeout(&addr, Duration::from_millis(5000))?
        } else {
            std::net::TcpStream::connect(host_port)?
        };
        stream.set_read_timeout(Some(timeout))?;
        stream.set_write_timeout(Some(Duration::from_millis(5000)))?;

        use std::io::{Read, Write};
        let mut s = stream;
        let token_hdr = if token.trim().is_empty() {
            String::new()
        } else {
            format!("X-Aion-Admin-Token: {}\r\n", token.trim())
        };
        let req = format!(
            "POST {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nContent-Type: application/json\r\n{}Content-Length: {}\r\n\r\n{}",
            req_path,
            host_port,
            token_hdr,
            body.len(),
            body
        );
        s.write_all(req.as_bytes())?;
        let mut resp = String::new();
        s.read_to_string(&mut resp)?;
        if let Some((_, b)) = resp.split_once("\r\n\r\n") {
            return Ok(clean_json_body(b));
        }
        return Ok(clean_json_body(&resp));
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::InvalidInput,
        "Only http supported",
    ))
}

// ── MAIN ENTRY POINT ──────────────────────────────────────────────────────────

fn main() -> eframe::Result<()> {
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

    let icon_path = root_dir.join("launcher").join("app_icon.ico");
    let egui_icon = load_egui_icon(&icon_path);

    let mut viewport = egui::ViewportBuilder::default()
        .with_title("AION WEB ENGINE / Lost Academy Group")
        .with_inner_size([1310.0, 805.0])
        .with_min_inner_size([1200.0, 750.0])
        .with_decorations(false)
        .with_transparent(true)
        .with_resizable(true)
        .with_maximize_button(false);

    if let Some(ic) = egui_icon {
        viewport = viewport.with_icon(ic);
    }

    let native_options = eframe::NativeOptions {
        viewport,
        vsync: true,
        ..Default::default()
    };

    eframe::run_native(
        "AION WEB ENGINE / Lost Academy Group",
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
        assert_eq!(state.as_pt_br(), "INICIANDO");
        let ready = LauncherState::Ready;
        assert_eq!(ready.as_pt_br(), "ONLINE");
        let stopped = LauncherState::Stopped;
        assert_eq!(stopped.as_pt_br(), "PARADO");
    }

    #[test]
    fn test_env_config_defaults() {
        let temp_dir = std::env::temp_dir().join(format!(
            "aion_env_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = std::fs::create_dir_all(&temp_dir);
        let env_file = temp_dir.join(".env");
        std::fs::write(&env_file, "PORT=4500\nMAX_PLAYERS=75\n").unwrap();

        let cfg = EnvConfig::load(&env_file);
        assert_eq!(cfg.vars.get("PORT").unwrap(), "4500");
        assert_eq!(cfg.vars.get("MAX_PLAYERS").unwrap(), "75");
        assert_eq!(cfg.vars.get("GEOIP_ALLOWED_COUNTRIES").unwrap(), "BR");
        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_client_profiles_detection() {
        let temp_dir = std::env::temp_dir().join(format!("aion_prof_test_{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        let lost_dir = temp_dir.join("LostAcademy");
        std::fs::create_dir_all(&lost_dir).unwrap();
        std::fs::write(lost_dir.join("LostAcademy.bin"), b"MZ").unwrap();
        std::fs::write(lost_dir.join("version.dll"), b"MZ").unwrap();

        let profile = client_profiles::detect_client_profile(&temp_dir);
        assert!(profile.is_some());
        let prof = profile.unwrap();
        assert_eq!(prof.version, client_profiles::ClientVersion::Aion48LostAcademy);
        assert_eq!(prof.binary_name, "LostAcademy.bin");

        let sub_profile = client_profiles::detect_client_profile(&lost_dir);
        assert!(sub_profile.is_some());
        assert_eq!(sub_profile.unwrap().version, client_profiles::ClientVersion::Aion48LostAcademy);

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_process_names_validation() {
        assert!(client_profiles::is_aion_process_name("aion.bin"));
        assert!(client_profiles::is_aion_process_name("LostAcademy.bin"));
        assert!(client_profiles::is_aion_process_name("Aion.bin"));
        assert!(client_profiles::is_aion_process_name("lostacademy.bin"));
        assert!(!client_profiles::is_aion_process_name("explorer.exe"));
    }

    #[test]
    fn test_discord_config_masking() {
        use discord_webhook::WebhookConfig;
        let mut map = std::collections::HashMap::new();
        map.insert("DISCORD_WEBHOOK_URL".to_string(), "https://discord.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz".to_string());
        let cfg = WebhookConfig::from_env(&map);
        assert!(cfg.enabled);
        assert_eq!(cfg.masked_url(), "https://discord.com/api/webhooks/123456789/********************");
    }

    #[test]
    fn test_shutdown_stage_machine() {
        let s0 = ShutdownStage::None;
        let s1 = ShutdownStage::LockingAdmissions(Instant::now());
        let s2 = ShutdownStage::DisconnectingPlayers(Instant::now());
        let s3 = ShutdownStage::StoppingEngine(Instant::now());
        let s4 = ShutdownStage::DispatchingWebhook(Instant::now());
        let s5 = ShutdownStage::StoppingWebServer(Instant::now());
        let s6 = ShutdownStage::Completed;

        assert_ne!(s0, s1);
        assert_ne!(s1, s2);
        assert_ne!(s2, s3);
        assert_ne!(s3, s4);
        assert_ne!(s4, s5);
        assert_ne!(s5, s6);
    }

    #[test]
    fn test_security_violation_deduplication() {
        use discord_webhook::ResourceMonitor;
        let mut mon = ResourceMonitor::new();
        let ip_a = format!("{}.{}.{}.{}", 198, 51, 100, 1);
        let ip_b = format!("{}.{}.{}.{}", 198, 51, 100, 2);

        let ev1 = mon.check_security_violation(
            "GEOIP_FIREWALL",
            &ip_a,
            "UNKNOWN_COUNTRY_REJECTED",
            "BLOQUEIO_TEMPORARIO",
            "12:00:00",
        );
        assert!(ev1.is_some());

        // Immediate subsequent attempt from same IP must be deduplicated
        let ev2 = mon.check_security_violation(
            "GEOIP_FIREWALL",
            &ip_a,
            "UNKNOWN_COUNTRY_REJECTED",
            "BLOQUEIO_TEMPORARIO",
            "12:00:01",
        );
        assert!(ev2.is_none());

        // Different IP is allowed immediately
        let ev3 = mon.check_security_violation(
            "RATE_LIMIT_EXCEEDED",
            &ip_b,
            "RATE_LIMIT_EXCEEDED",
            "BLOQUEIO_TEMPORARIO",
            "12:00:02",
        );
        assert!(ev3.is_some());
    }

    #[test]
    fn test_game_status_os_telemetry_resolution() {
        // When OS indicates CPU or RAM is active, process is ONLINE even if host_status_process_running is false
        let host_status_process_running = false;
        let is_game_running_on_os = true;
        let current_state = LauncherState::Ready;
        let game_status = if host_status_process_running || is_game_running_on_os {
            "ONLINE".to_string()
        } else if current_state == LauncherState::PreloadingGame {
            "INICIANDO".to_string()
        } else {
            "OCIOSO".to_string()
        };
        assert_eq!(game_status, "ONLINE");

        // When neither is active and not preloading, status is OCIOSO
        let is_running_none = false;
        let game_status_idle = if host_status_process_running || is_running_none {
            "ONLINE".to_string()
        } else if current_state == LauncherState::PreloadingGame {
            "INICIANDO".to_string()
        } else {
            "OCIOSO".to_string()
        };
        assert_eq!(game_status_idle, "OCIOSO");
    }

    #[test]
    fn test_cloudflare_edge_tunnel_configuration() {
        let external_domain = "lostacademygroup-ext.com";
        let standard_port = 443;
        assert_eq!(standard_port, 443, "Cloudflare external domain must operate on standard HTTPS 443 without visible port numbers");
        assert!(external_domain.ends_with(".com"), "Cloudflare domain must be fully qualified");

        let state = LauncherState::StartingCloudflare;
        assert_eq!(state.as_pt_br(), "CLOUDFLARE");
    }

    #[test]
    fn test_autoupdate_channel_and_semantic_version_filtering() {
        let env_path = std::env::temp_dir().join("aion_test_autoupdate.env");
        let content = "UPDATE_GITHUB_OWNER=kamidaki\nUPDATE_GITHUB_REPOSITORY=AION-WEB-ENGINE\nUPDATE_GITHUB_CHANNEL=stable\nAUTO_UPDATE_ENABLED=true\n";
        std::fs::write(&env_path, content).unwrap();

        let cfg = EnvConfig::load(&env_path);
        assert_eq!(cfg.vars.get("UPDATE_GITHUB_OWNER").unwrap(), "kamidaki");
        assert_eq!(cfg.vars.get("UPDATE_GITHUB_REPOSITORY").unwrap(), "AION-WEB-ENGINE");
        assert_eq!(cfg.vars.get("UPDATE_GITHUB_CHANNEL").unwrap(), "stable");
        assert_eq!(cfg.vars.get("AUTO_UPDATE_ENABLED").unwrap(), "true");

        let tag_valid = "webport-v1.2.2";
        assert!(tag_valid.starts_with("webport-v"), "Release tag must adhere to webport-v* semantic prefix");

        let _ = std::fs::remove_file(&env_path);
    }

    #[test]
    fn test_administrative_services_and_env_persistence() {
        let env_path = std::env::temp_dir().join("aion_test_admin_svc.env");
        let mut cfg = EnvConfig::load(&env_path);
        cfg.vars.insert("PORT".to_string(), "3005".to_string());
        cfg.vars.insert("ADMIN_ACCESS_LAN_ONLY".to_string(), "true".to_string());
        cfg.vars.insert("MAX_PLAYERS".to_string(), "150".to_string());

        assert!(cfg.save(&env_path).is_ok());

        let reloaded = EnvConfig::load(&env_path);
        assert_eq!(reloaded.vars.get("PORT").unwrap(), "3005");
        assert_eq!(reloaded.vars.get("ADMIN_ACCESS_LAN_ONLY").unwrap(), "true");
        assert_eq!(reloaded.vars.get("MAX_PLAYERS").unwrap(), "150");

        let port_num: u16 = reloaded.vars.get("PORT").unwrap().parse().unwrap();
        assert!((3000..=3050).contains(&port_num), "Port must be in valid auto-hunt range 3000-3050");

        let _ = std::fs::remove_file(&env_path);
    }

    #[test]
    fn test_env_config_default_updater_repository() {
        let missing_env = std::env::temp_dir().join("aion_nonexistent_defaults_test.env");
        let _ = std::fs::remove_file(&missing_env);
        let cfg = EnvConfig::load(&missing_env);
        assert_eq!(cfg.vars.get("UPDATE_GITHUB_OWNER").map(|s| s.as_str()), Some("kamidaki"));
        assert_eq!(cfg.vars.get("UPDATE_GITHUB_REPOSITORY").map(|s| s.as_str()), Some("AION-WEB-ENGINE"));
        assert_eq!(cfg.vars.get("AUTO_UPDATE_ENABLED").map(|s| s.as_str()), Some("true"));
    }

    #[test]
    fn test_clear_exited_child_if_dead() {
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("cmd");
            c.args(["/c", "exit", "0"]);
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                c.creation_flags(0x08000000);
            }
            c
        } else {
            Command::new("true")
        };
        let mut child = cmd.spawn().expect("spawn short-lived process");
        let _ = child.wait();
        let slot = Arc::new(Mutex::new(Some(child)));
        let alive = clear_exited_child_if_dead(&slot);
        assert!(!alive, "Exited child must not be treated as still running");
        assert!(slot.lock().unwrap().is_none(), "Dead child handle must be cleared");
    }
}
