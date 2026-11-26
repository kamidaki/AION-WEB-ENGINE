// launcher/src/bridge_main.rs
// Aion Classic Native Rust Bridge
// High-performance Win32 Process Management, Shared-Memory/GDI Frame Capture,
// CoreAudio AFK Session Control & Zero-Latency Input Injection
// Replaces Python runtime bridge with compiled native Rust architecture.

#![cfg(windows)]
#![allow(unused_imports, dead_code, non_upper_case_globals, non_snake_case)]

use std::collections::HashMap;
use std::env;
use std::ffi::c_void;
use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;
use std::ptr::null_mut;
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use serde_json::Value;

// ── WIN32 TYPE DEFINITIONS & FFI ─────────────────────────────────────────────

type HANDLE = *mut c_void;
type HWND = *mut c_void;
type HDC = *mut c_void;
type HBITMAP = *mut c_void;
type HGDIOBJ = *mut c_void;
type HCURSOR = *mut c_void;
type BOOL = i32;
type DWORD = u32;
type WORD = u16;
type LPCWSTR = *const u16;
type LPWSTR = *mut u16;
type LPCSTR = *const i8;
type LPARAM = isize;
type WPARAM = usize;
type LRESULT = isize;
type HRESULT = i32;

#[repr(C)]
#[derive(Clone, Copy)]
struct GUID {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

#[repr(C)]
struct RECT {
    left: i32,
    top: i32,
    right: i32,
    bottom: i32,
}

#[repr(C)]
struct POINT {
    x: i32,
    y: i32,
}

#[repr(C)]
struct CURSORINFO {
    cb_size: DWORD,
    flags: DWORD,
    h_cursor: HCURSOR,
    pt_screen_pos: POINT,
}

#[repr(C)]
struct BITMAPINFOHEADER {
    bi_size: DWORD,
    bi_width: i32,
    bi_height: i32,
    bi_planes: WORD,
    bi_bit_count: WORD,
    bi_compression: DWORD,
    bi_size_image: DWORD,
    bi_x_pels_per_meter: i32,
    bi_y_pels_per_meter: i32,
    bi_clr_used: DWORD,
    bi_clr_important: DWORD,
}

#[repr(C)]
struct STARTUPINFOW {
    cb: DWORD,
    lp_reserved: LPWSTR,
    lp_desktop: LPWSTR,
    lp_title: LPWSTR,
    dw_x: DWORD,
    dw_y: DWORD,
    dw_x_size: DWORD,
    dw_y_size: DWORD,
    dw_x_count_chars: DWORD,
    dw_y_count_chars: DWORD,
    dw_fill_attribute: DWORD,
    dw_flags: DWORD,
    w_show_window: WORD,
    cb_reserved2: WORD,
    lp_reserved2: *mut u8,
    h_std_input: HANDLE,
    h_std_output: HANDLE,
    h_std_error: HANDLE,
}

#[repr(C)]
struct PROCESS_INFORMATION {
    h_process: HANDLE,
    h_thread: HANDLE,
    dw_process_id: DWORD,
    dw_thread_id: DWORD,
}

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
    minimum_working_set_size: usize,
    maximum_working_set_size: usize,
    active_process_limit: DWORD,
    affinity: usize,
    priority_class: DWORD,
    scheduling_class: DWORD,
}

#[repr(C)]
struct JOBOBJECT_EXTENDED_LIMIT_INFORMATION {
    basic_limit_information: JOBOBJECT_BASIC_LIMIT_INFORMATION,
    io_info: IO_COUNTERS,
    process_memory_limit: usize,
    job_memory_limit: usize,
    peak_process_memory_limit: usize,
    peak_job_memory_limit: usize,
}

const STARTF_USESHOWWINDOW: DWORD = 0x00000001;
const SW_HIDE: WORD = 0;
const SW_SHOWNORMAL: WORD = 1;
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: DWORD = 0x00002000;
const CREATE_NEW_PROCESS_GROUP: DWORD = 0x00000200;
const JobObjectExtendedLimitInformation: i32 = 9;
const PAGE_READWRITE: DWORD = 0x0004;
const FILE_MAP_READ: DWORD = 0x0004;
const FILE_MAP_ALL_ACCESS: DWORD = 0x000F001F;

const WM_ACTIVATE: u32 = 0x0006;
const WM_SETFOCUS: u32 = 0x0007;
const WM_KILLFOCUS: u32 = 0x0008;
const WM_ACTIVATEAPP: u32 = 0x001C;
const WM_KEYDOWN: u32 = 0x0100;
const WM_KEYUP: u32 = 0x0101;
const WM_CHAR: u32 = 0x0102;
const WM_MOUSEMOVE: u32 = 0x0200;
const WM_LBUTTONDOWN: u32 = 0x0201;
const WM_LBUTTONUP: u32 = 0x0202;
const WM_RBUTTONDOWN: u32 = 0x0204;
const WM_RBUTTONUP: u32 = 0x0205;
const WM_MBUTTONDOWN: u32 = 0x0207;
const WM_MBUTTONUP: u32 = 0x0208;
const WM_MOUSEWHEEL: u32 = 0x020A;

const MK_LBUTTON: usize = 0x0001;
const MK_RBUTTON: usize = 0x0002;
const MK_SHIFT: usize = 0x0004;
const MK_CONTROL: usize = 0x0008;
const MK_MBUTTON: usize = 0x0010;

const MOUSEEVENTF_MOVE: DWORD = 0x0001;
const MOUSEEVENTF_LEFTDOWN: DWORD = 0x0002;
const MOUSEEVENTF_LEFTUP: DWORD = 0x0004;
const MOUSEEVENTF_RIGHTDOWN: DWORD = 0x0008;
const MOUSEEVENTF_RIGHTUP: DWORD = 0x0010;
const MOUSEEVENTF_MIDDLEDOWN: DWORD = 0x0020;
const MOUSEEVENTF_MIDDLEUP: DWORD = 0x0040;
const MOUSEEVENTF_WHEEL: DWORD = 0x0800;

const SWP_NOSIZE: u32 = 0x0001;
const SWP_NOZORDER: u32 = 0x0004;
const SWP_NOACTIVATE: u32 = 0x0010;
const SWP_HIDEWINDOW: u32 = 0x0080;
const SWP_NOSENDCHANGING: u32 = 0x0400;

const SRCCOPY: DWORD = 0x00CC0020;

#[link(name = "kernel32")]
#[link(name = "user32")]
#[link(name = "gdi32")]
#[link(name = "ole32")]
extern "system" {
    fn CreateProcessW(
        lp_application_name: LPCWSTR,
        lp_command_line: LPWSTR,
        lp_process_attributes: *mut c_void,
        lp_thread_attributes: *mut c_void,
        b_inherit_handles: BOOL,
        dw_creation_flags: DWORD,
        lp_environment: *mut c_void,
        lp_current_directory: LPCWSTR,
        lp_startup_info: *const STARTUPINFOW,
        lp_process_information: *mut PROCESS_INFORMATION,
    ) -> BOOL;

    fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: LPCWSTR) -> HANDLE;
    fn SetInformationJobObject(h_job: HANDLE, job_object_info_class: i32, lp_job_object_info: *const c_void, cb_job_object_info_length: DWORD) -> BOOL;
    fn AssignProcessToJobObject(h_job: HANDLE, h_process: HANDLE) -> BOOL;
    fn CloseHandle(h_object: HANDLE) -> BOOL;
    fn GetLastError() -> DWORD;

    fn CreateFileMappingA(
        h_file: HANDLE,
        lp_file_mapping_attributes: *mut c_void,
        fl_protect: DWORD,
        dw_maximum_size_high: DWORD,
        dw_maximum_size_low: DWORD,
        lp_name: LPCSTR,
    ) -> HANDLE;
    fn OpenFileMappingA(dw_desired_access: DWORD, b_inherit_handle: BOOL, lp_name: LPCSTR) -> HANDLE;
    fn MapViewOfFile(h_file_mapping_object: HANDLE, dw_desired_access: DWORD, dw_file_offset_high: DWORD, dw_file_offset_low: DWORD, dw_number_of_bytes_to_map: usize) -> *mut c_void;
    fn UnmapViewOfFile(lp_base_address: *const c_void) -> BOOL;

    fn FindWindowW(lp_class_name: LPCWSTR, lp_window_name: LPCWSTR) -> HWND;
    fn EnumWindows(lpfn: extern "system" fn(HWND, LPARAM) -> BOOL, l_param: LPARAM) -> BOOL;
    fn EnumDesktopWindows(h_desktop: HANDLE, lpfn: extern "system" fn(HWND, LPARAM) -> BOOL, l_param: LPARAM) -> BOOL;
    fn OpenDesktopW(lpsz_desktop: LPCWSTR, dw_flags: DWORD, f_inherit: BOOL, dw_desired_access: DWORD) -> HANDLE;
    fn CloseDesktop(h_desktop: HANDLE) -> BOOL;
    fn OpenWindowStationW(lpsz_win_sta: LPCWSTR, f_inherit: BOOL, dw_desired_access: DWORD) -> HANDLE;
    fn CloseWindowStation(h_win_sta: HANDLE) -> BOOL;
    fn EnumDesktopsW(h_win_sta: HANDLE, lp_enum_func: extern "system" fn(LPCWSTR, LPARAM) -> BOOL, l_param: LPARAM) -> BOOL;
    fn SetThreadDesktop(h_desktop: HANDLE) -> BOOL;

    fn IsWindow(h_wnd: HWND) -> BOOL;
    fn IsWindowVisible(h_wnd: HWND) -> BOOL;
    fn GetClientRect(h_wnd: HWND, lp_rect: *mut RECT) -> BOOL;
    fn GetWindowRect(h_wnd: HWND, lp_rect: *mut RECT) -> BOOL;
    fn ClientToScreen(h_wnd: HWND, lp_point: *mut POINT) -> BOOL;
    fn PostMessageW(h_wnd: HWND, msg: u32, w_param: WPARAM, l_param: LPARAM) -> BOOL;
    fn SetCursorPos(x: i32, y: i32) -> BOOL;
    fn GetCursorPos(lp_point: *mut POINT) -> BOOL;
    fn GetCursorInfo(pci: *mut CURSORINFO) -> BOOL;
    fn SetWindowPos(h_wnd: HWND, h_wnd_insert_after: HWND, x: i32, y: i32, cx: i32, cy: i32, u_flags: u32) -> BOOL;
    fn mouse_event(dw_flags: DWORD, dx: DWORD, dy: DWORD, dw_data: DWORD, dw_extra_info: usize);
    fn keybd_event(b_vk: u8, b_scan: u8, dw_flags: DWORD, dw_extra_info: usize);
    fn MapVirtualKeyW(u_code: u32, u_map_type: u32) -> u32;
    fn VkKeyScanW(ch: u16) -> i16;
    fn SetForegroundWindow(h_wnd: HWND) -> BOOL;
    fn SetFocus(h_wnd: HWND) -> HWND;
    fn BringWindowToTop(h_wnd: HWND) -> BOOL;
    fn ShowWindow(h_wnd: HWND, n_cmd_show: i32) -> BOOL;
    fn IsIconic(h_wnd: HWND) -> BOOL;
    fn GetForegroundWindow() -> HWND;
    fn GetWindowThreadProcessId(h_wnd: HWND, lpdw_process_id: *mut DWORD) -> DWORD;
    fn OpenProcess(dw_desired_access: DWORD, b_inherit_handle: BOOL, dw_process_id: DWORD) -> HANDLE;
    fn GetExitCodeProcess(h_process: HANDLE, lp_exit_code: *mut DWORD) -> BOOL;
    fn QueryFullProcessImageNameW(h_process: HANDLE, dw_flags: DWORD, lp_exe_name: LPWSTR, lpdw_size: *mut DWORD) -> BOOL;
    fn ReadProcessMemory(
        h_process: HANDLE,
        lp_base_address: *const c_void,
        lp_buffer: *mut c_void,
        n_size: usize,
        lp_number_of_bytes_read: *mut usize,
    ) -> BOOL;
    fn WriteProcessMemory(
        h_process: HANDLE,
        lp_base_address: *mut c_void,
        lp_buffer: *const c_void,
        n_size: usize,
        lp_number_of_bytes_written: *mut usize,
    ) -> BOOL;
    fn K32EnumProcessModulesEx(
        h_process: HANDLE,
        lph_module: *mut HANDLE,
        cb: DWORD,
        lpcb_needed: *mut DWORD,
        dw_filter_flag: DWORD,
    ) -> BOOL;

    fn GetDC(h_wnd: HWND) -> HDC;
    fn ReleaseDC(h_wnd: HWND, h_dc: HDC) -> i32;
    fn PrintWindow(h_wnd: HWND, hdc_blt: HDC, n_flags: u32) -> BOOL;
    fn CreateCompatibleDC(hdc: HDC) -> HDC;
    fn CreateCompatibleBitmap(hdc: HDC, cx: i32, cy: i32) -> HBITMAP;
    fn SelectObject(hdc: HDC, h: HGDIOBJ) -> HGDIOBJ;
    fn BitBlt(hdc: HDC, x: i32, y: i32, cx: i32, cy: i32, hdc_src: HDC, x1: i32, y1: i32, rop: DWORD) -> BOOL;
    fn GetDIBits(hdc: HDC, hbm: HBITMAP, start: u32, c_lines: u32, lpv_bits: *mut c_void, lpbmi: *mut BITMAPINFOHEADER, usage: u32) -> i32;
    fn DeleteObject(ho: HGDIOBJ) -> BOOL;
    fn DeleteDC(hdc: HDC) -> BOOL;

    fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: DWORD) -> HRESULT;
    fn CoCreateInstance(rclsid: *const GUID, p_unk_outer: *mut c_void, dw_cls_context: DWORD, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT;
}

// ── HELPERS & WINDOW DISCOVERY ───────────────────────────────────────────────

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

static mut CACHED_HWND: HWND = null_mut();

fn get_process_name_for_pid(pid: DWORD) -> String {
    unsafe {
        if pid == 0 {
            return String::new();
        }
        let h_proc = OpenProcess(0x1000, 0, pid);
        if h_proc.is_null() {
            return String::new();
        }
        let mut buf = vec![0u16; 1024];
        let mut size: DWORD = 1024;
        let mut res = String::new();
        if QueryFullProcessImageNameW(h_proc, 0, buf.as_mut_ptr(), &mut size) != 0 {
            res = String::from_utf16_lossy(&buf[..size as usize]).to_lowercase();
        }
        CloseHandle(h_proc);
        res
    }
}

fn get_process_name_for_hwnd(hwnd: HWND) -> String {
    unsafe {
        if hwnd.is_null() || IsWindow(hwnd) == 0 {
            return String::new();
        }
        let mut pid: DWORD = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        get_process_name_for_pid(pid)
    }
}

fn is_aion_binary_name(proc_name: &str) -> bool {
    if proc_name.is_empty() {
        return false;
    }
    let base = proc_name.replace('\\', "/");
    let last_seg = base.split('/').last().unwrap_or("");
    let ignored = [
        "chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "opera.exe",
        "electron.exe", "code.exe", "node.exe", "powershell.exe", "cmd.exe",
        "python.exe", "explorer.exe", "windowsterminal.exe", "antigravity.exe",
        "cursor.exe"
    ];
    if ignored.contains(&last_seg) {
        return false;
    }
    last_seg == "aion.bin"
        || last_seg == "aion.exe"
        || last_seg == "lostacademy.bin"
        || last_seg == "lostacademy.exe"
        || proc_name.ends_with("\\aion.bin")
        || proc_name.ends_with("\\aion.exe")
        || proc_name.ends_with("\\lostacademy.bin")
}

/// Validates whether `hwnd` is the Aion Classic main game window.
/// Note: In `-webPort` headless mode, `version.dll` hides the window (`SW_HIDE`),
/// so `IsWindowVisible(hwnd)` returns 0. We MUST NOT reject hidden Aion windows.
fn is_aion_game_window(hwnd: HWND) -> bool {
    unsafe {
        if hwnd.is_null() || IsWindow(hwnd) == 0 {
            return false;
        }
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        GetClientRect(hwnd, &mut rect);
        let w = rect.right - rect.left;
        let h = rect.bottom - rect.top;
        if w < 300 || h < 300 {
            return false;
        }

        let proc_name = get_process_name_for_hwnd(hwnd);
        is_aion_binary_name(&proc_name)
    }
}

extern "system" fn enum_wnd_callback(hwnd: HWND, l_param: LPARAM) -> BOOL {
    if is_aion_game_window(hwnd) {
        unsafe {
            *(l_param as *mut HWND) = hwnd;
        }
        return 0; // stop enum
    }
    1
}

extern "system" fn enum_desktop_callback(desk_name: LPCWSTR, l_param: LPARAM) -> BOOL {
    unsafe {
        let h_desk = OpenDesktopW(desk_name, 0, 0, 0x01FF);
        if h_desk.is_null() {
            return 1;
        }
        let mut matched: HWND = null_mut();
        EnumDesktopWindows(h_desk, enum_wnd_callback, &mut matched as *mut HWND as LPARAM);
        if !matched.is_null() {
            SetThreadDesktop(h_desk);
            *(l_param as *mut HWND) = matched;
            return 0;
        }
        CloseDesktop(h_desk);
        1
    }
}

fn ensure_interactive_desktop() {
    unsafe {
        let mut pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut pt) == 0 {
            let wide_default = to_wide("Default");
            let h_desk = OpenDesktopW(wide_default.as_ptr(), 0, 0, 0x01FF);
            if !h_desk.is_null() {
                SetThreadDesktop(h_desk);
            }
        }
    }
}

#[repr(C)]
struct FindPidCtx {
    target_pid: u32,
    matched: HWND,
}

extern "system" fn enum_wnd_pid_callback(hwnd: HWND, l_param: LPARAM) -> BOOL {
    unsafe {
        let ctx = &mut *(l_param as *mut FindPidCtx);
        if ctx.target_pid != 0 {
            let mut wnd_pid: DWORD = 0;
            GetWindowThreadProcessId(hwnd, &mut wnd_pid);
            if wnd_pid != ctx.target_pid {
                return 1;
            }
        }
        if is_aion_game_window(hwnd) {
            ctx.matched = hwnd;
            return 0;
        }
        1
    }
}

extern "system" fn enum_desktop_pid_callback(desk_name: LPCWSTR, l_param: LPARAM) -> BOOL {
    unsafe {
        let h_desk = OpenDesktopW(desk_name, 0, 0, 0x01FF);
        if h_desk.is_null() {
            return 1;
        }
        let ctx = &mut *(l_param as *mut FindPidCtx);
        EnumDesktopWindows(h_desk, enum_wnd_pid_callback, l_param);
        if !ctx.matched.is_null() {
            SetThreadDesktop(h_desk);
            return 0;
        }
        CloseDesktop(h_desk);
        1
    }
}

fn find_aion_window_for_pid(target_pid: u32) -> HWND {
    unsafe {
        ensure_interactive_desktop();

        if target_pid == 0 && !CACHED_HWND.is_null() && is_aion_game_window(CACHED_HWND) {
            return CACHED_HWND;
        }

        let mut ctx = FindPidCtx {
            target_pid,
            matched: null_mut(),
        };

        EnumWindows(enum_wnd_pid_callback, &mut ctx as *mut FindPidCtx as LPARAM);
        if !ctx.matched.is_null() {
            if target_pid == 0 {
                CACHED_HWND = ctx.matched;
            }
            return ctx.matched;
        }

        let wide_winsta = to_wide("WinSta0");
        let h_winsta = OpenWindowStationW(wide_winsta.as_ptr(), 0, 0x037F);
        if !h_winsta.is_null() {
            EnumDesktopsW(h_winsta, enum_desktop_pid_callback, &mut ctx as *mut FindPidCtx as LPARAM);
            CloseWindowStation(h_winsta);
        }

        if !ctx.matched.is_null() {
            if target_pid == 0 {
                CACHED_HWND = ctx.matched;
            }
            return ctx.matched;
        }

        null_mut()
    }
}

fn find_aion_window() -> HWND {
    find_aion_window_for_pid(0)
}

fn make_lparam(x: i32, y: i32) -> LPARAM {
    (((y & 0xFFFF) << 16) | (x & 0xFFFF)) as LPARAM
}

fn resolve_key_code(event: &Value) -> u32 {
    if let Some(kc) = event.get("keyCode").and_then(|v| v.as_u64()) {
        if kc > 0 {
            return kc as u32;
        }
    }
    if let Some(key_str) = event.get("key").and_then(|v| v.as_str()) {
        if key_str.chars().count() == 1 {
            let ch = key_str.encode_utf16().next().unwrap_or(0);
            let v = unsafe { VkKeyScanW(ch) } & 0xFF;
            if v > 0 && v != 0xFF {
                return v as u32;
            }
        }
    }
    if let Some(code_str) = event.get("code").and_then(|v| v.as_str()) {
        if code_str.starts_with("Key") && code_str.len() == 4 {
            return code_str.as_bytes()[3].to_ascii_uppercase() as u32;
        }
        if code_str.starts_with("Digit") && code_str.len() == 6 {
            return code_str.as_bytes()[5] as u32;
        }
        match code_str {
            "Space" => return 0x20,
            "Enter" | "NumpadEnter" => return 0x0D,
            "Escape" => return 0x1B,
            "Tab" => return 0x09,
            "Backspace" => return 0x08,
            "Delete" => return 0x2E,
            "Insert" => return 0x2D,
            "Home" => return 0x24,
            "End" => return 0x23,
            "PageUp" => return 0x21,
            "PageDown" => return 0x22,
            "ArrowLeft" => return 0x25,
            "ArrowUp" => return 0x26,
            "ArrowRight" => return 0x27,
            "ArrowDown" => return 0x28,
            "ShiftLeft" | "ShiftRight" => return 0x10,
            "ControlLeft" | "ControlRight" => return 0x11,
            "AltLeft" | "AltRight" => return 0x12,
            _ => {}
        }
        if code_str.starts_with('F') && (code_str.len() == 2 || code_str.len() == 3) {
            if let Ok(num) = code_str[1..].parse::<u32>() {
                if (1..=12).contains(&num) {
                    return 0x70 + (num - 1);
                }
            }
        }
    }
    0
}

#[repr(C)]
struct AionWebPortInputState {
    magic: u32,
    version: u32,
    virtual_x: i32,
    virtual_y: i32,
    client_width: i32,
    client_height: i32,
    mouse_buttons: u32,
    modifiers: u32,
    key_states: [u8; 256],
    active_hcursor: u64,
    cursor_visible: i32,
    cursor_shape_id: u32,
    intercepted_exit_count: u32,
    last_exit_reason: u32,
    return_to_login_requested: u32,
    focus_isolated: u32,
    last_input_timestamp_ms: u64,
    active_session_id: [u8; 64],
    reserved: [u8; 632],
}

fn is_process_alive(pid: DWORD) -> bool {
    if pid == 0 {
        return true;
    }
    unsafe {
        let h_proc = OpenProcess(0x1000, 0, pid);
        if h_proc.is_null() {
            return false;
        }
        let mut exit_code: DWORD = 0;
        let ok = GetExitCodeProcess(h_proc, &mut exit_code);
        CloseHandle(h_proc);
        ok != 0 && exit_code == 259
    }
}

static SHARED_INPUT_BY_PID: OnceLock<Mutex<HashMap<DWORD, usize>>> = OnceLock::new();

unsafe fn get_shared_input_state_for_pid(target_pid: DWORD, create_if_missing: bool) -> *mut AionWebPortInputState {
    let map_mutex = SHARED_INPUT_BY_PID.get_or_init(|| Mutex::new(HashMap::new()));
    let mut map = match map_mutex.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    if let Some(&addr) = map.get(&target_pid) {
        if addr != 0 {
            return addr as *mut AionWebPortInputState;
        }
    }
    let map_name = if target_pid != 0 {
        format!("Local\\AionWebPortInputState_{}\0", target_pid)
    } else {
        "Local\\AionWebPortInputState\0".to_string()
    };
    let mut h_map = OpenFileMappingA(FILE_MAP_ALL_ACCESS, 0, map_name.as_ptr() as *const i8);
    if h_map.is_null() && create_if_missing {
        h_map = CreateFileMappingA(
            usize::MAX as HANDLE,
            null_mut(),
            PAGE_READWRITE,
            0,
            std::mem::size_of::<AionWebPortInputState>() as DWORD,
            map_name.as_ptr() as *const i8,
        );
    }
    if !h_map.is_null() {
        let p_view = MapViewOfFile(
            h_map,
            FILE_MAP_ALL_ACCESS,
            0,
            0,
            std::mem::size_of::<AionWebPortInputState>(),
        ) as *mut AionWebPortInputState;
        if !p_view.is_null() {
            if (*p_view).magic != 0x41494E50 {
                std::ptr::write_bytes(p_view as *mut u8, 0, std::mem::size_of::<AionWebPortInputState>());
                (*p_view).magic = 0x41494E50;
                (*p_view).version = 1;
                (*p_view).virtual_x = 960;
                (*p_view).virtual_y = 540;
                (*p_view).client_width = 1920;
                (*p_view).client_height = 1080;
                (*p_view).cursor_visible = 1;
                (*p_view).cursor_shape_id = 1;
                (*p_view).focus_isolated = 1;
            }
            map.insert(target_pid, p_view as usize);
            return p_view;
        }
        CloseHandle(h_map);
    }
    null_mut()
}

unsafe fn get_shared_input_state() -> *mut AionWebPortInputState {
    get_shared_input_state_for_pid(0, true)
}

static mut CACHED_RFULLSCREEN_PID: DWORD = 0;
static mut CACHED_RFULLSCREEN_VAL_PTR: usize = 0;
static mut CACHED_RFULLSCREEN_CHECK_COUNTER: u32 = 0;

unsafe fn read_proc_u64(h_proc: HANDLE, addr: usize) -> usize {
    if addr <= 0x10000 {
        return 0;
    }
    let mut val: u64 = 0;
    let mut read_bytes: usize = 0;
    if ReadProcessMemory(
        h_proc,
        addr as *const c_void,
        &mut val as *mut u64 as *mut c_void,
        8,
        &mut read_bytes,
    ) != 0
        && read_bytes == 8
    {
        val as usize
    } else {
        0
    }
}

/// Disables `r_Fullscreen` (`"r_Fullscreen"` CVar in `CXConsole`) inside `Aion.bin` so that
/// `Game.dll+0xb249c0` uses the exact `(x, y)` coordinates from `WM_MOUSEMOVE` `lParam`
/// instead of overwriting `g_mouseX`/`g_mouseY` (`Game.dll+0x168cfb0`) with `GetCursorPos(&pt)`.
fn disable_r_fullscreen_cvar(hwnd: HWND) {
    unsafe {
        if hwnd.is_null() {
            return;
        }
        let mut pid: DWORD = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == 0 {
            return;
        }

        if CACHED_RFULLSCREEN_PID == pid && CACHED_RFULLSCREEN_VAL_PTR > 0x10000 {
            CACHED_RFULLSCREEN_CHECK_COUNTER = CACHED_RFULLSCREEN_CHECK_COUNTER.wrapping_add(1);
            if (CACHED_RFULLSCREEN_CHECK_COUNTER & 0xFF) != 0 {
                return;
            }
        }

        // PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION
        let h_proc = OpenProcess(0x0438, 0, pid);
        if h_proc.is_null() {
            return;
        }

        if CACHED_RFULLSCREEN_PID == pid && CACHED_RFULLSCREEN_VAL_PTR > 0x10000 {
            let mut cur_val: i32 = 0;
            let mut read_bytes: usize = 0;
            if ReadProcessMemory(
                h_proc,
                CACHED_RFULLSCREEN_VAL_PTR as *const c_void,
                &mut cur_val as *mut i32 as *mut c_void,
                4,
                &mut read_bytes,
            ) != 0
                && read_bytes == 4
            {
                if cur_val != 0 {
                    let zero: i32 = 0;
                    let mut written: usize = 0;
                    WriteProcessMemory(
                        h_proc,
                        CACHED_RFULLSCREEN_VAL_PTR as *mut c_void,
                        &zero as *const i32 as *const c_void,
                        4,
                        &mut written,
                    );
                }
                CloseHandle(h_proc);
                return;
            }
            CACHED_RFULLSCREEN_VAL_PTR = 0;
        }

        let mut h_mod: HANDLE = null_mut();
        let mut needed: DWORD = 0;
        let aion_base = if K32EnumProcessModulesEx(
            h_proc,
            &mut h_mod,
            std::mem::size_of::<HANDLE>() as DWORD,
            &mut needed,
            0x03,
        ) != 0
            && !h_mod.is_null()
        {
            h_mod as usize
        } else {
            0x140000000usize
        };

        let g_p_isystem = read_proc_u64(h_proc, aion_base + 0x1279d0);
        if g_p_isystem <= 0x10000 {
            CloseHandle(h_proc);
            return;
        }

        let p_console = read_proc_u64(h_proc, g_p_isystem + 0x26f0);
        if p_console <= 0x10000 {
            CloseHandle(h_proc);
            return;
        }

        let map_head = read_proc_u64(h_proc, p_console + 0x130);
        if map_head <= 0x10000 {
            CloseHandle(h_proc);
            return;
        }

        let root = read_proc_u64(h_proc, map_head + 0x08);
        if root <= 0x10000 || root == map_head {
            CloseHandle(h_proc);
            return;
        }

        let mut stack = Vec::with_capacity(64);
        stack.push(root);
        let mut visited: usize = 0;

        while let Some(node) = stack.pop() {
            if node <= 0x10000 || node == map_head || visited > 4096 {
                continue;
            }
            visited += 1;

            let mut node_buf = [0u8; 0x48];
            let mut read_bytes: usize = 0;
            if ReadProcessMemory(
                h_proc,
                node as *const c_void,
                node_buf.as_mut_ptr() as *mut c_void,
                0x48,
                &mut read_bytes,
            ) == 0
                || read_bytes < 0x48
            {
                continue;
            }

            if node_buf[0x19] != 0 {
                continue; // _Isnil
            }

            let left = u64::from_le_bytes(node_buf[0x00..0x08].try_into().unwrap()) as usize;
            let right = u64::from_le_bytes(node_buf[0x10..0x18].try_into().unwrap()) as usize;
            let str_size = u64::from_le_bytes(node_buf[0x30..0x38].try_into().unwrap()) as usize;
            let str_cap = u64::from_le_bytes(node_buf[0x38..0x40].try_into().unwrap()) as usize;
            let icvar = u64::from_le_bytes(node_buf[0x40..0x48].try_into().unwrap()) as usize;

            if str_size == 12 && icvar > 0x10000 {
                let mut key_bytes = [0u8; 12];
                let mut key_ok = false;
                if str_cap < 16 {
                    key_bytes.copy_from_slice(&node_buf[0x20..0x2C]);
                    key_ok = true;
                } else {
                    let str_ptr = u64::from_le_bytes(node_buf[0x20..0x28].try_into().unwrap()) as usize;
                    if str_ptr > 0x10000 {
                        let mut k_read: usize = 0;
                        if ReadProcessMemory(
                            h_proc,
                            str_ptr as *const c_void,
                            key_bytes.as_mut_ptr() as *mut c_void,
                            12,
                            &mut k_read,
                        ) != 0
                            && k_read == 12
                        {
                            key_ok = true;
                        }
                    }
                }

                if key_ok && key_bytes.eq_ignore_ascii_case(b"r_fullscreen") {
                    let val_ptr = read_proc_u64(h_proc, icvar + 0xa8);
                    if val_ptr > 0x10000 {
                        let zero: i32 = 0;
                        let mut written: usize = 0;
                        WriteProcessMemory(
                            h_proc,
                            val_ptr as *mut c_void,
                            &zero as *const i32 as *const c_void,
                            4,
                            &mut written,
                        );
                        CACHED_RFULLSCREEN_PID = pid;
                        CACHED_RFULLSCREEN_VAL_PTR = val_ptr;
                        break;
                    }
                }
            }

            if right > 0x10000 && right != map_head {
                stack.push(right);
            }
            if left > 0x10000 && left != map_head {
                stack.push(left);
            }
        }

        CloseHandle(h_proc);
    }
}

/// Aligns the hidden `-webPort` window in kernel space so that `GetCursorPos` + `ScreenToClient`
/// inside `Aion.bin` resolves to the exact `(x, y)` client coordinates without moving the user's
/// physical desktop mouse cursor or showing the hidden window, while ensuring `r_Fullscreen` is `0`.
fn align_hidden_window_to_cursor(hwnd: HWND, client_x: i32, client_y: i32) {
    unsafe {
        disable_r_fullscreen_cvar(hwnd);

        if IsWindowVisible(hwnd) != 0 {
            return;
        }

        let mut cur_pt = POINT { x: 0, y: 0 };
        if GetCursorPos(&mut cur_pt) == 0 {
            return;
        }
        let mut win_rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        let mut client_zero = POINT { x: 0, y: 0 };
        GetWindowRect(hwnd, &mut win_rect);
        ClientToScreen(hwnd, &mut client_zero);

        let border_x = client_zero.x - win_rect.left;
        let border_y = client_zero.y - win_rect.top;

        let target_win_x = cur_pt.x - client_x - border_x;
        let target_win_y = cur_pt.y - client_y - border_y;

        if (win_rect.left - target_win_x).abs() > 1 || (win_rect.top - target_win_y).abs() > 1 {
            SetWindowPos(
                hwnd,
                1 as HWND, // HWND_BOTTOM
                target_win_x,
                target_win_y,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOSENDCHANGING,
            );
        }
    }
}

fn focus_aion_window(hwnd: HWND, _is_visible: bool) {
    unsafe {
        disable_r_fullscreen_cvar(hwnd);
        PostMessageW(hwnd, WM_ACTIVATEAPP, 1, 0);
        PostMessageW(hwnd, WM_ACTIVATE, 1, 0);
        PostMessageW(hwnd, WM_SETFOCUS, 0, 0);
    }
}

fn type_text_to_hwnd(hwnd: HWND, text: &str) {
    unsafe {
        focus_aion_window(hwnd, false);
        for ch in text.encode_utf16() {
            PostMessageW(hwnd, WM_CHAR, ch as WPARAM, 1);
            thread::sleep(Duration::from_millis(18));
        }
    }
}

fn perform_login(hwnd: HWND, username: &str, password: &str) -> bool {
    if username.is_empty() || password.is_empty() {
        return false;
    }
    unsafe {
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        GetClientRect(hwnd, &mut rect);
        let game_w = (rect.right - rect.left).max(1);
        let game_h = (rect.bottom - rect.top).max(1);

        focus_aion_window(hwnd, false);

        // 1. Click Account input field
        let acc_x = (0.5208 * game_w as f64) as i32;
        let acc_y = (0.4444 * game_h as f64) as i32;
        align_hidden_window_to_cursor(hwnd, acc_x, acc_y);
        let lp_acc = make_lparam(acc_x, acc_y);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_acc);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp_acc);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_acc);
        thread::sleep(Duration::from_millis(60));

        // Move caret to end and clear existing text
        let end_scan = MapVirtualKeyW(0x23, 0);
        PostMessageW(hwnd, WM_KEYDOWN, 0x23, ((end_scan << 16) | 1) as LPARAM);
        PostMessageW(hwnd, WM_KEYUP, 0x23, (0xC0000000u32 | (end_scan << 16) | 1) as isize);
        thread::sleep(Duration::from_millis(15));
        let bs_scan = MapVirtualKeyW(0x08, 0);
        for _ in 0..24 {
            PostMessageW(hwnd, WM_KEYDOWN, 0x08, ((bs_scan << 16) | 1) as LPARAM);
            PostMessageW(hwnd, WM_KEYUP, 0x08, (0xC0000000u32 | (bs_scan << 16) | 1) as isize);
            thread::sleep(Duration::from_millis(5));
        }
        thread::sleep(Duration::from_millis(40));
        type_text_to_hwnd(hwnd, username);
        thread::sleep(Duration::from_millis(60));

        // 2. Click Password input field
        let pwd_x = (0.5208 * game_w as f64) as i32;
        let pwd_y = (0.4676 * game_h as f64) as i32;
        align_hidden_window_to_cursor(hwnd, pwd_x, pwd_y);
        let lp_pwd = make_lparam(pwd_x, pwd_y);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_pwd);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp_pwd);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_pwd);
        thread::sleep(Duration::from_millis(60));

        PostMessageW(hwnd, WM_KEYDOWN, 0x23, ((end_scan << 16) | 1) as LPARAM);
        PostMessageW(hwnd, WM_KEYUP, 0x23, (0xC0000000u32 | (end_scan << 16) | 1) as isize);
        thread::sleep(Duration::from_millis(15));
        for _ in 0..24 {
            PostMessageW(hwnd, WM_KEYDOWN, 0x08, ((bs_scan << 16) | 1) as LPARAM);
            PostMessageW(hwnd, WM_KEYUP, 0x08, (0xC0000000u32 | (bs_scan << 16) | 1) as isize);
            thread::sleep(Duration::from_millis(5));
        }
        thread::sleep(Duration::from_millis(40));
        type_text_to_hwnd(hwnd, password);
        thread::sleep(Duration::from_millis(80));

        // 3. Submit via OK button + Enter
        let ok_x = (0.5000 * game_w as f64) as i32;
        let ok_y = (0.4981 * game_h as f64) as i32;
        align_hidden_window_to_cursor(hwnd, ok_x, ok_y);
        let lp_ok = make_lparam(ok_x, ok_y);
        PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_ok);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp_ok);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_ok);
        thread::sleep(Duration::from_millis(40));

        let enter_scan = MapVirtualKeyW(0x0D, 0);
        PostMessageW(hwnd, WM_KEYDOWN, 0x0D, ((enter_scan << 16) | 1) as LPARAM);
        thread::sleep(Duration::from_millis(30));
        PostMessageW(hwnd, WM_KEYUP, 0x0D, (0xC0000000u32 | (enter_scan << 16) | 1) as isize);
    }
    true
}

// ── CORE AUDIO SESSION MUTE FOR AFK STATE (WASAPI COM) ───────────────────────

const CLSID_MMDeviceEnumerator: GUID = GUID {
    data1: 0xBCDE0395,
    data2: 0xE52F,
    data3: 0x467C,
    data4: [0x8E, 0x3D, 0xC4, 0x57, 0x92, 0x91, 0x69, 0x2E],
};

const IID_IMMDeviceEnumerator: GUID = GUID {
    data1: 0xA95664D2,
    data2: 0x9614,
    data3: 0x4F35,
    data4: [0xA7, 0x46, 0xDE, 0x8D, 0xB6, 0x36, 0x17, 0xE6],
};

const IID_IAudioSessionManager2: GUID = GUID {
    data1: 0x77AA99A0,
    data2: 0x1BD6,
    data3: 0x484F,
    data4: [0x8B, 0xC7, 0x2C, 0x65, 0x4C, 0x9A, 0x9B, 0x6F],
};

const IID_IAudioSessionControl2: GUID = GUID {
    data1: 0xBFB7FF88,
    data2: 0x7239,
    data3: 0x4FC9,
    data4: [0x8F, 0xA2, 0x07, 0xC9, 0x50, 0xBE, 0x9C, 0x6D],
};

const IID_ISimpleAudioVolume: GUID = GUID {
    data1: 0x87CE5498,
    data2: 0x68D6,
    data3: 0x44E5,
    data4: [0x92, 0x15, 0x6D, 0xA4, 0x7E, 0xF8, 0x83, 0xD8],
};

unsafe fn com_release(unk: *mut c_void) {
    if !unk.is_null() {
        let vtbl = *(unk as *const *const usize);
        let release: extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(*vtbl.add(2));
        release(unk);
    }
}

unsafe fn com_query_interface(unk: *mut c_void, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT {
    let vtbl = *(unk as *const *const usize);
    let qi: extern "system" fn(*mut c_void, *const GUID, *mut *mut c_void) -> HRESULT =
        std::mem::transmute(*vtbl.add(0));
    qi(unk, riid, ppv)
}

/// Mutes or unmutes the Aion host process audio session in Windows Core Audio (WASAPI)
/// without altering its master volume scalar or causing duplicate playback on resume.
fn set_aion_audio_mute_for_pid(mute: bool, target_pid_opt: DWORD) -> bool {
    let hwnd = find_aion_window_for_pid(target_pid_opt);
    let mut target_pid: DWORD = target_pid_opt;
    unsafe {
        if !hwnd.is_null() {
            if target_pid == 0 {
                GetWindowThreadProcessId(hwnd, &mut target_pid);
            }
            if !mute {
                focus_aion_window(hwnd, false);
            }
        }

        let _ = CoInitializeEx(null_mut(), 0); // COINIT_MULTITHREADED
        let mut p_enum: *mut c_void = null_mut();
        let hr = CoCreateInstance(
            &CLSID_MMDeviceEnumerator,
            null_mut(),
            23, // CLSCTX_ALL
            &IID_IMMDeviceEnumerator,
            &mut p_enum,
        );
        if hr < 0 || p_enum.is_null() {
            return false;
        }

        let mut muted_any = false;
        for role in 0..=2u32 {
            let enum_vtbl = *(p_enum as *const *const usize);
            let get_default_endpoint: extern "system" fn(*mut c_void, u32, u32, *mut *mut c_void) -> HRESULT =
                std::mem::transmute(*enum_vtbl.add(4));

            let mut p_device: *mut c_void = null_mut();
            if get_default_endpoint(p_enum, 0, role, &mut p_device) < 0 || p_device.is_null() {
                continue;
            }

            let dev_vtbl = *(p_device as *const *const usize);
            let activate: extern "system" fn(*mut c_void, *const GUID, DWORD, *mut c_void, *mut *mut c_void) -> HRESULT =
                std::mem::transmute(*dev_vtbl.add(3));

            let mut p_mgr2: *mut c_void = null_mut();
            if activate(p_device, &IID_IAudioSessionManager2, 23, null_mut(), &mut p_mgr2) >= 0 && !p_mgr2.is_null() {
                let mgr_vtbl = *(p_mgr2 as *const *const usize);
                let get_session_enum: extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT =
                    std::mem::transmute(*mgr_vtbl.add(5));

                let mut p_sess_enum: *mut c_void = null_mut();
                if get_session_enum(p_mgr2, &mut p_sess_enum) >= 0 && !p_sess_enum.is_null() {
                    let se_vtbl = *(p_sess_enum as *const *const usize);
                    let get_count: extern "system" fn(*mut c_void, *mut i32) -> HRESULT =
                        std::mem::transmute(*se_vtbl.add(3));
                    let get_session: extern "system" fn(*mut c_void, i32, *mut *mut c_void) -> HRESULT =
                        std::mem::transmute(*se_vtbl.add(4));

                    let mut count: i32 = 0;
                    if get_count(p_sess_enum, &mut count) >= 0 {
                        for i in 0..count {
                            let mut p_ctrl: *mut c_void = null_mut();
                            if get_session(p_sess_enum, i, &mut p_ctrl) >= 0 && !p_ctrl.is_null() {
                                let mut p_ctrl2: *mut c_void = null_mut();
                                if com_query_interface(p_ctrl, &IID_IAudioSessionControl2, &mut p_ctrl2) >= 0
                                    && !p_ctrl2.is_null()
                                {
                                    let c2_vtbl = *(p_ctrl2 as *const *const usize);
                                    let get_pid: extern "system" fn(*mut c_void, *mut DWORD) -> HRESULT =
                                        std::mem::transmute(*c2_vtbl.add(14));
                                    let mut sess_pid: DWORD = 0;
                                    if get_pid(p_ctrl2, &mut sess_pid) >= 0 && sess_pid != 0 {
                                        let proc_name = get_process_name_for_pid(sess_pid);
                                        let matches = if target_pid_opt != 0 {
                                            sess_pid == target_pid_opt
                                        } else {
                                            (target_pid != 0 && sess_pid == target_pid) || is_aion_binary_name(&proc_name)
                                        };
                                        if matches {
                                            let mut p_vol: *mut c_void = null_mut();
                                            if com_query_interface(p_ctrl, &IID_ISimpleAudioVolume, &mut p_vol) >= 0
                                                && !p_vol.is_null()
                                            {
                                                let vol_vtbl = *(p_vol as *const *const usize);
                                                let set_mute: extern "system" fn(*mut c_void, BOOL, *const GUID) -> HRESULT =
                                                    std::mem::transmute(*vol_vtbl.add(5));
                                                if set_mute(p_vol, if mute { 1 } else { 0 }, null_mut()) >= 0 {
                                                    muted_any = true;
                                                }
                                                com_release(p_vol);
                                            }
                                        }
                                    }
                                    com_release(p_ctrl2);
                                }
                                com_release(p_ctrl);
                            }
                        }
                    }
                    com_release(p_sess_enum);
                }
                com_release(p_mgr2);
            }
            com_release(p_device);
        }

        com_release(p_enum);
        muted_any
    }
}

fn set_aion_audio_mute(mute: bool) -> bool {
    set_aion_audio_mute_for_pid(mute, 0)
}

// ── INPUT DISPATCHER ─────────────────────────────────────────────────────────

static mut LAST_FOCUSED_HWND: HWND = null_mut();

fn print_shared_status_for_pid(ack_exit: bool, target_pid: DWORD) {
    unsafe {
        let mut resolved_pid = target_pid;
        if resolved_pid == 0 {
            let hwnd = find_aion_window_for_pid(0);
            if !hwnd.is_null() {
                GetWindowThreadProcessId(hwnd, &mut resolved_pid);
            }
        }
        let p_state = get_shared_input_state_for_pid(resolved_pid, target_pid == 0);
        if p_state.is_null() {
            println!("{{\"active\":false,\"pid\":{}}}", resolved_pid);
            return;
        }
        let cursor_shape_id = (*p_state).cursor_shape_id;
        let active_hcursor = (*p_state).active_hcursor;
        let intercepted_exit_count = (*p_state).intercepted_exit_count;
        let last_exit_reason = (*p_state).last_exit_reason;
        let return_to_login = (*p_state).return_to_login_requested;
        let focus_isolated = (*p_state).focus_isolated;
        let vx = (*p_state).virtual_x;
        let vy = (*p_state).virtual_y;
        if ack_exit {
            (*p_state).return_to_login_requested = 0;
        }
        let sess_arr = (*p_state).active_session_id;
        let mut sess_len = 0;
        while sess_len < 64 && sess_arr[sess_len] != 0 {
            sess_len += 1;
        }
        let sess_str = String::from_utf8_lossy(&sess_arr[..sess_len]);
        println!(
            "{{\"active\":true,\"pid\":{},\"cursorShapeId\":{},\"activeHCursor\":{},\"interceptedExitCount\":{},\"lastExitReason\":{},\"returnToLoginRequested\":{},\"focusIsolated\":{},\"virtualX\":{},\"virtualY\":{},\"activeSessionId\":\"{}\"}}",
            resolved_pid,
            cursor_shape_id,
            active_hcursor,
            intercepted_exit_count,
            last_exit_reason,
            return_to_login != 0,
            focus_isolated != 0,
            vx,
            vy,
            sess_str
        );
    }
}

fn dispatch_event_for_pid(event: &Value, default_pid: DWORD) -> bool {
    let ev_type = match event.get("type").and_then(|v| v.as_str()) {
        Some(t) => t,
        None => return false,
    };

    let target_pid = event.get("pid").and_then(|v| v.as_u64()).map(|v| v as DWORD).unwrap_or(default_pid);

    if ev_type == "status" {
        let ack = event.get("ackExit").and_then(|v| v.as_bool()).unwrap_or(false);
        print_shared_status_for_pid(ack, target_pid);
        return true;
    }

    if ev_type == "audio_mute" {
        let muted = event.get("muted").and_then(|v| v.as_bool()).unwrap_or(false);
        return set_aion_audio_mute_for_pid(muted, target_pid);
    }

    let hwnd = find_aion_window_for_pid(target_pid);
    if hwnd.is_null() {
        return false;
    }

    let mut resolved_pid: DWORD = target_pid;
    if resolved_pid == 0 {
        unsafe { GetWindowThreadProcessId(hwnd, &mut resolved_pid) };
    }

    unsafe {
        let p_state = get_shared_input_state_for_pid(resolved_pid, true);
        if !p_state.is_null() {
            if let Some(sess_id) = event.get("sessionId").and_then(|v| v.as_str()) {
                let bytes = sess_id.as_bytes();
                let copy_len = bytes.len().min(63);
                let mut sess_buf = [0u8; 64];
                sess_buf[..copy_len].copy_from_slice(&bytes[..copy_len]);
                (*p_state).active_session_id = sess_buf;
            }
        }
    }

    if ev_type == "blur" || ev_type == "release_all" {
        unsafe {
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            let mut vx = 960;
            let mut vy = 540;
            if !p_state.is_null() {
                vx = (*p_state).virtual_x;
                vy = (*p_state).virtual_y;
                (*p_state).focus_isolated = 0;
                (*p_state).mouse_buttons = 0;
                (*p_state).modifiers = 0;
                let prev_keys = (*p_state).key_states;
                (*p_state).key_states = [0u8; 256];
                for k in 0..256 {
                    if prev_keys[k] != 0 {
                        let scan = MapVirtualKeyW(k as u32, 0);
                        let lp_k = (1u32 | (scan << 16) | (1u32 << 30) | (1u32 << 31)) as isize;
                        PostMessageW(hwnd, WM_KEYUP, k as WPARAM, lp_k);
                    }
                }
            }
            let lp = make_lparam(vx, vy);
            PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
            PostMessageW(hwnd, WM_RBUTTONUP, 0, lp);
            PostMessageW(hwnd, WM_MBUTTONUP, 0, lp);
            for vk in &[0x10u32, 0x11, 0x12, 0x57, 0x41, 0x53, 0x44, 0x51, 0x45, 0x20] {
                let scan = MapVirtualKeyW(*vk, 0);
                let lp_k = (1u32 | (scan << 16) | (1u32 << 30) | (1u32 << 31)) as isize;
                PostMessageW(hwnd, WM_KEYUP, *vk as WPARAM, lp_k);
            }
        }
        return true;
    }

    if ev_type == "focus" {
        unsafe {
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            if !p_state.is_null() {
                (*p_state).focus_isolated = 1;
            }
            let is_visible = IsWindowVisible(hwnd) != 0;
            focus_aion_window(hwnd, is_visible);
            LAST_FOCUSED_HWND = hwnd;
        }
        return true;
    }

    if ev_type == "login" {
        let u = event.get("username").and_then(|v| v.as_str()).unwrap_or("");
        let p = event.get("password").and_then(|v| v.as_str()).unwrap_or("");
        return perform_login(hwnd, u, p);
    }

    if ev_type == "type_text" {
        if let Some(txt) = event.get("text").and_then(|v| v.as_str()) {
            type_text_to_hwnd(hwnd, txt);
            return true;
        }
        return false;
    }

    if ev_type == "char" {
        if let Some(ch_str) = event.get("char").or_else(|| event.get("key")).and_then(|v| v.as_str()) {
            if let Some(ch) = ch_str.encode_utf16().next() {
                unsafe {
                    if LAST_FOCUSED_HWND != hwnd {
                        focus_aion_window(hwnd, false);
                        LAST_FOCUSED_HWND = hwnd;
                    }
                    PostMessageW(hwnd, WM_CHAR, ch as WPARAM, 1);
                }
                return true;
            }
        }
        return false;
    }

    if ev_type == "logout_player" {
        unsafe {
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            if !p_state.is_null() {
                (*p_state).return_to_login_requested = 1;
                (*p_state).mouse_buttons = 0;
                (*p_state).modifiers = 0;
                (*p_state).key_states = [0u8; 256];
            }
            let esc_scan = MapVirtualKeyW(0x1B, 0);
            if LAST_FOCUSED_HWND != hwnd {
                focus_aion_window(hwnd, false);
                LAST_FOCUSED_HWND = hwnd;
            }
            PostMessageW(hwnd, WM_KEYDOWN, 0x1B, ((esc_scan << 16) | 1) as LPARAM);
            PostMessageW(hwnd, WM_KEYUP, 0x1B, (0xC0000000u32 | (esc_scan << 16) | 1) as isize);
        }
        return true;
    }

    let is_visible = unsafe { IsWindowVisible(hwnd) != 0 };

    let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
    unsafe { GetClientRect(hwnd, &mut rect) };
    let game_w = (rect.right - rect.left).max(1);
    let game_h = (rect.bottom - rect.top).max(1);

    let (x, y) = if let (Some(nx), Some(ny)) = (event.get("normX").and_then(|v| v.as_f64()), event.get("normY").and_then(|v| v.as_f64())) {
        let clamped_x = nx.clamp(0.0, 1.0);
        let clamped_y = ny.clamp(0.0, 1.0);
        (((clamped_x * game_w as f64).round() as i32).clamp(0, game_w - 1),
         ((clamped_y * game_h as f64).round() as i32).clamp(0, game_h - 1))
    } else {
        (
            event.get("x").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
            event.get("y").and_then(|v| v.as_i64()).unwrap_or(0) as i32,
        )
    };

    let lp = make_lparam(x, y);

    unsafe {
        let p_state = get_shared_input_state_for_pid(resolved_pid, true);
        if !p_state.is_null() {
            (*p_state).focus_isolated = 1;
            (*p_state).client_width = game_w;
            (*p_state).client_height = game_h;
            if ev_type == "mousemove" || ev_type == "mousedown" || ev_type == "mouseup" || ev_type == "wheel" || ev_type == "world_click" {
                (*p_state).virtual_x = x;
                (*p_state).virtual_y = y;
            }
            let shift = event.get("shiftKey").and_then(|v| v.as_bool()).unwrap_or(false);
            let ctrl = event.get("ctrlKey").and_then(|v| v.as_bool()).unwrap_or(false);
            let alt = event.get("altKey").and_then(|v| v.as_bool()).unwrap_or(false);
            let mut mods: u32 = 0;
            if shift { mods |= 1; }
            if ctrl { mods |= 2; }
            if alt { mods |= 4; }
            (*p_state).modifiers = mods;
        }
    }

    match ev_type {
        "mousemove" => unsafe {
            if LAST_FOCUSED_HWND != hwnd {
                focus_aion_window(hwnd, is_visible);
                LAST_FOCUSED_HWND = hwnd;
            } else {
                align_hidden_window_to_cursor(hwnd, x, y);
            }
            let buttons = event.get("buttons").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            if !p_state.is_null() {
                (*p_state).mouse_buttons = buttons & 0x07;
            }
            let mut wp: usize = 0;
            if buttons & 1 != 0 { wp |= MK_LBUTTON; }
            if buttons & 2 != 0 { wp |= MK_RBUTTON; }
            if buttons & 4 != 0 { wp |= MK_MBUTTON; }
            PostMessageW(hwnd, WM_MOUSEMOVE, wp, lp);
        },
        "mousedown" => unsafe {
            if LAST_FOCUSED_HWND != hwnd {
                focus_aion_window(hwnd, is_visible);
                LAST_FOCUSED_HWND = hwnd;
            } else {
                align_hidden_window_to_cursor(hwnd, x, y);
            }
            let btn = event.get("button").and_then(|v| v.as_i64()).unwrap_or(0);
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            let mut cur_btns: u32 = if !p_state.is_null() { (*p_state).mouse_buttons } else { 0 };
            if btn == 2 {
                cur_btns |= 2;
            } else if btn == 1 {
                cur_btns |= 4;
            } else {
                cur_btns |= 1;
            }
            if !p_state.is_null() {
                (*p_state).mouse_buttons = cur_btns;
            }

            // Update hover coordinates first so Game.dll's 3D world raycast (0x18016e5d0) and UI
            // hit-test (0x180b16b70) evaluate at the exact virtual cursor position (x, y)
            PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);

            if btn == 2 {
                PostMessageW(hwnd, WM_RBUTTONDOWN, MK_RBUTTON, lp);
            } else if btn == 1 {
                PostMessageW(hwnd, WM_MBUTTONDOWN, MK_MBUTTON, lp);
            } else {
                PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp);
            }
        },
        "mouseup" => unsafe {
            align_hidden_window_to_cursor(hwnd, x, y);
            let btn = event.get("button").and_then(|v| v.as_i64()).unwrap_or(0);
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            let mut cur_btns: u32 = if !p_state.is_null() { (*p_state).mouse_buttons } else { 0 };
            if btn == 2 {
                cur_btns &= !2;
                if !p_state.is_null() { (*p_state).mouse_buttons = cur_btns; }
                PostMessageW(hwnd, WM_RBUTTONUP, 0, lp);
            } else if btn == 1 {
                cur_btns &= !4;
                if !p_state.is_null() { (*p_state).mouse_buttons = cur_btns; }
                PostMessageW(hwnd, WM_MBUTTONUP, 0, lp);
            } else {
                cur_btns &= !1;
                if !p_state.is_null() { (*p_state).mouse_buttons = cur_btns; }
                PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
            }
        },
        "world_click" => unsafe {
            if LAST_FOCUSED_HWND != hwnd {
                focus_aion_window(hwnd, is_visible);
                LAST_FOCUSED_HWND = hwnd;
            } else {
                align_hidden_window_to_cursor(hwnd, x, y);
            }
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            if !p_state.is_null() {
                (*p_state).virtual_x = x;
                (*p_state).virtual_y = y;
                (*p_state).mouse_buttons |= 1;
            }
            PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);
            PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp);
            if !p_state.is_null() {
                (*p_state).mouse_buttons &= !1;
            }
            PostMessageW(hwnd, WM_LBUTTONUP, 0, lp);
        },
        "wheel" => unsafe {
            align_hidden_window_to_cursor(hwnd, x, y);
            PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp);
            let delta = event.get("deltaY").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let wheel_amt = if delta.abs() <= 10.0 { (-delta * 120.0) as i32 } else { -delta as i32 };
            let wp = ((wheel_amt as i16 as u16 as u32) << 16) as usize;
            PostMessageW(hwnd, WM_MOUSEWHEEL, wp, lp);
        },
        "keydown" | "keyup" => unsafe {
            if LAST_FOCUSED_HWND != hwnd {
                focus_aion_window(hwnd, is_visible);
                LAST_FOCUSED_HWND = hwnd;
            }
            let ctrl = event.get("ctrlKey").and_then(|v| v.as_bool()).unwrap_or(false);
            let alt = event.get("altKey").and_then(|v| v.as_bool()).unwrap_or(false);

            let key_code = resolve_key_code(event);
            let p_state = get_shared_input_state_for_pid(resolved_pid, true);
            if !p_state.is_null() && key_code > 0 && key_code < 256 {
                (*p_state).key_states[key_code as usize] = if ev_type == "keydown" { 0x80 } else { 0x00 };
            }

            // The game's message loop runs TranslateMessage, which already turns a posted
            // WM_KEYDOWN into WM_CHAR for unshifted keys (a-z, 0-9, space, Backspace, Enter).
            // Posting WM_CHAR as well typed every such character twice ("e" -> "ee").
            // Only characters TranslateMessage cannot derive (shifted symbols, uppercase,
            // accented/IME text) are delivered as WM_CHAR alone, without the WM_KEYDOWN.
            if ev_type == "keydown" && !ctrl && !alt {
                if let Some(ch_str) = event.get("char").or_else(|| event.get("key")).and_then(|v| v.as_str()) {
                    if ch_str.chars().count() == 1 {
                        let ch = ch_str.chars().next().unwrap();
                        let is_unshifted = ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == ' ';
                        if !ch.is_control() && !is_unshifted {
                            if let Some(u16_ch) = ch_str.encode_utf16().next() {
                                PostMessageW(hwnd, WM_CHAR, u16_ch as WPARAM, 1);
                            }
                            return true;
                        }
                    }
                }
            }

            if key_code > 0 {
                let scan = MapVirtualKeyW(key_code, 0);
                if ev_type == "keydown" {
                    let lp_k = (1 | (scan << 16)) as LPARAM;
                    PostMessageW(hwnd, WM_KEYDOWN, key_code as WPARAM, lp_k);
                } else {
                    let lp_k = (1u32 | (scan << 16) | (1u32 << 30) | (1u32 << 31)) as isize;
                    PostMessageW(hwnd, WM_KEYUP, key_code as WPARAM, lp_k);
                }
            }
        },
        _ => return false,
    }

    true
}

// ── LAUNCH ENGINE ────────────────────────────────────────────────────────────

fn find_valid_client_path(client_path: Option<&str>) -> PathBuf {
    let cp = client_path.unwrap_or("");
    let mut candidates = Vec::new();
    if !cp.is_empty() {
        candidates.push(PathBuf::from(cp));
    }
    if let Ok(env_p) = env::var("AION_CLIENT_PATH") {
        let p = env_p.trim();
        if !p.is_empty() {
            candidates.push(PathBuf::from(p));
        }
    }

    for d in &["I:\\", "D:\\", "C:\\", "E:\\"] {
        let base = PathBuf::from(d);
        candidates.push(base.join("Aion Live Clássico - América do Sul"));
        candidates.push(base.join("Aion Live Clássico - América do Sul").join("LostAcademy"));
        candidates.push(base.join("LostAcademy"));
        candidates.push(base.join("Program Files (x86)").join("Gameforge").join("aionclassic"));
        candidates.push(base.join("Gameforge").join("aionclassic"));
        candidates.push(base.join("Gameforge").join("Aion Classic"));
    }

    for c in &candidates {
        if !c.exists() {
            continue;
        }
        let norm = c.clone();
        let base_name = norm.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
        let root = if base_name == "lostacademy" || base_name == "bin64" || base_name == "bin32" {
            norm.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| norm.clone())
        } else {
            norm.clone()
        };

        if root.join("LostAcademy").join("LostAcademy.bin").exists()
            || norm.join("LostAcademy.bin").exists()
            || root.join("bin64").join("Aion.bin").exists()
            || root.join("bin32").join("Aion.bin").exists()
            || norm.join("Aion.bin").exists()
        {
            return c.clone();
        }
    }

    if !candidates.is_empty() {
        candidates[0].clone()
    } else {
        PathBuf::from("aionclassic")
    }
}

fn launch_game(client_path: Option<&str>, headless: bool) -> u32 {
    let path = find_valid_client_path(client_path);

    if !path.exists() {
        println!("FAILED:CLIENT_PATH_NOT_FOUND:{:?}", path);
        return 0;
    }

    let norm = path.clone();
    let base_name = norm.file_name().and_then(|n| n.to_str()).unwrap_or("").to_lowercase();
    let root_dir = if base_name == "lostacademy" || base_name == "bin64" || base_name == "bin32" {
        norm.parent().map(|p| p.to_path_buf()).unwrap_or_else(|| norm.clone())
    } else {
        norm.clone()
    };

    let lost_sub = root_dir.join("LostAcademy").join("LostAcademy.bin");
    let lost_direct = norm.join("LostAcademy.bin");
    let bin64 = root_dir.join("bin64").join("Aion.bin");
    let bin32 = root_dir.join("bin32").join("Aion.bin");
    let direct_aion = norm.join("Aion.bin");

    let (bin_path, is_lost_academy, working_dir) = if lost_sub.exists() {
        (lost_sub, true, root_dir.clone())
    } else if lost_direct.exists() {
        let wd = if root_dir.join("dxvk.conf").exists() { root_dir.clone() } else { norm.clone() };
        (lost_direct, true, wd)
    } else if bin64.exists() {
        (bin64, false, root_dir.clone())
    } else if bin32.exists() {
        (bin32, false, root_dir.clone())
    } else if direct_aion.exists() {
        (direct_aion, false, root_dir.clone())
    } else {
        (bin64, false, root_dir.clone())
    };

    let server_ip = env::var("AION_SERVER_IP").unwrap_or_else(|_| "127.0.0.1".into());
    let login_port = env::var("AION_LOGIN_PORT").unwrap_or_else(|_| "2106".into());
    let lang = env::var("AION_LANG_PARAM").unwrap_or_else(|_| "-lang:BRA".into());
    let webport_flag = if headless { " -webPort" } else { "" };

    let (target_bin, cmd_str) = if let Ok(custom_cmd) = env::var("AION_BIN_START_COMMAND") {
        let trimmed = custom_cmd.trim();
        if !trimmed.is_empty() {
            let (exe_part, rest_args) = if trimmed.starts_with('"') {
                if let Some(end_quote) = trimmed[1..].find('"') {
                    (&trimmed[1..=end_quote], trimmed[end_quote + 2..].trim())
                } else {
                    (trimmed, "")
                }
            } else {
                trimmed.split_once(char::is_whitespace).unwrap_or((trimmed, ""))
            };

            let mut resolved_exe = PathBuf::from(exe_part);
            if !resolved_exe.is_absolute() {
                let candidates = [
                    working_dir.join(exe_part),
                    root_dir.join(exe_part),
                    root_dir.join("bin64").join(exe_part),
                    root_dir.join("bin32").join(exe_part),
                    root_dir.join("LostAcademy").join(exe_part),
                ];
                let mut found = None;
                for cand in &candidates {
                    if cand.exists() {
                        found = Some(cand.clone());
                        break;
                    }
                }
                resolved_exe = found.unwrap_or_else(|| {
                    if bin_path.exists() {
                        bin_path.clone()
                    } else {
                        working_dir.join(exe_part)
                    }
                });
            }

            let mut full = if rest_args.is_empty() {
                format!("\"{}\"", resolved_exe.display())
            } else {
                format!("\"{}\" {}", resolved_exe.display(), rest_args)
            };

            if headless && !full.contains("-webPort") {
                full.push_str(" -webPort");
            }
            (resolved_exe, full)
        } else {
            let default_cmd = if is_lost_academy {
                format!(
                    "\"{}\" -ip:{} -port:{} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop{}",
                    bin_path.display(),
                    server_ip,
                    login_port,
                    webport_flag
                )
            } else {
                format!(
                    "\"{}\" -ip:{} -port:{} {} -cc:2 -dss -dce -probability -multithread{}",
                    bin_path.display(),
                    server_ip,
                    login_port,
                    lang,
                    webport_flag
                )
            };
            (bin_path.clone(), default_cmd)
        }
    } else if is_lost_academy {
        let cmd = format!(
            "\"{}\" -ip:{} -port:{} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop{}",
            bin_path.display(),
            server_ip,
            login_port,
            webport_flag
        );
        (bin_path.clone(), cmd)
    } else {
        let cmd = format!(
            "\"{}\" -ip:{} -port:{} {} -cc:2 -dss -dce -probability -multithread{}",
            bin_path.display(),
            server_ip,
            login_port,
            lang,
            webport_flag
        );
        (bin_path.clone(), cmd)
    };

    let mut si = unsafe { std::mem::zeroed::<STARTUPINFOW>() };
    si.cb = std::mem::size_of::<STARTUPINFOW>() as DWORD;
    si.dw_flags = STARTF_USESHOWWINDOW;
    si.w_show_window = if headless { SW_HIDE } else { SW_SHOWNORMAL };

    let mut pi = unsafe { std::mem::zeroed::<PROCESS_INFORMATION>() };
    let mut cmd_wide = to_wide(&cmd_str);
    let work_dir_wide = to_wide(&working_dir.to_string_lossy());

    let mut ret = unsafe {
        CreateProcessW(
            null_mut(),
            cmd_wide.as_mut_ptr(),
            null_mut(),
            null_mut(),
            0,
            CREATE_NEW_PROCESS_GROUP,
            null_mut(),
            work_dir_wide.as_ptr(),
            &si,
            &mut pi,
        )
    };

    if ret == 0 && target_bin.exists() {
        let app_name_wide = to_wide(&target_bin.to_string_lossy());
        ret = unsafe {
            CreateProcessW(
                app_name_wide.as_ptr(),
                cmd_wide.as_mut_ptr(),
                null_mut(),
                null_mut(),
                0,
                CREATE_NEW_PROCESS_GROUP,
                null_mut(),
                work_dir_wide.as_ptr(),
                &si,
                &mut pi,
            )
        };
    }

    if ret == 0 {
        let err = unsafe { GetLastError() };
        println!("FAILED:{}", err);
        return 0;
    }

    let pid = pi.dw_process_id;
    unsafe {
        CloseHandle(pi.h_process);
        CloseHandle(pi.h_thread);
    }

    println!("SUCCESS:{}", pid);
    pid
}

// ── FRAME CAPTURE (SHARED MEMORY + GDI FALLBACK + DAEMON STREAMING) ──────────

// ── NATIVE WIC HARDWARE-ACCELERATED JPEG ENCODER ─────────────────────────────
extern "C" {
    fn wic_encode_bgra_to_jpeg(
        p_bgra: *const u8,
        width: u32,
        height: u32,
        stride: u32,
        p_out_buf: *mut u8,
        out_buf_capacity: u32,
        quality: f32,
    ) -> i32;
}

static mut LAST_CAPTURED_FRAME_SEQ: u32 = 0;
static mut LAST_ENCODED_JPEG: Option<Vec<u8>> = None;
// True when the last capture produced a frame the engine had not presented before.
static mut LAST_FRAME_IS_NEW: bool = true;

fn capture_from_shared_memory(target_pid: u32) -> Option<Vec<u8>> {
    unsafe {
        let mut resolved_pid = target_pid;
        if resolved_pid == 0 {
            let hwnd = find_aion_window_for_pid(0);
            if !hwnd.is_null() {
                GetWindowThreadProcessId(hwnd, &mut resolved_pid);
            }
        }

        let mut h_map: HANDLE = null_mut();
        if resolved_pid != 0 {
            let pid_name = format!("Local\\AionFrameBuffer_{}\0", resolved_pid);
            h_map = OpenFileMappingA(FILE_MAP_READ, 0, pid_name.as_ptr() as *const i8);
        }
        if h_map.is_null() && target_pid == 0 {
            let map_name = b"Local\\AionFrameBuffer\0";
            h_map = OpenFileMappingA(FILE_MAP_READ, 0, map_name.as_ptr() as *const i8);
        }
        if h_map.is_null() {
            return None;
        }

        let p_hdr = MapViewOfFile(h_map, FILE_MAP_READ, 0, 0, 36);
        if p_hdr.is_null() {
            CloseHandle(h_map);
            return None;
        }

        let slice_hdr = std::slice::from_raw_parts(p_hdr as *const u8, 36);
        let magic = u32::from_le_bytes(slice_hdr[0..4].try_into().unwrap());
        let width = u32::from_le_bytes(slice_hdr[4..8].try_into().unwrap());
        let height = u32::from_le_bytes(slice_hdr[8..12].try_into().unwrap());
        let frame_seq = u32::from_le_bytes(slice_hdr[20..24].try_into().unwrap());
        let data_size = u32::from_le_bytes(slice_hdr[32..36].try_into().unwrap());

        if magic != 0x41494F4E || width == 0 || height == 0 || data_size == 0 {
            UnmapViewOfFile(p_hdr);
            CloseHandle(h_map);
            return None;
        }

        if frame_seq != 0 && frame_seq == LAST_CAPTURED_FRAME_SEQ {
            if let Some(cached) = (*std::ptr::addr_of!(LAST_ENCODED_JPEG)).as_ref() {
                LAST_FRAME_IS_NEW = false;
                let cloned = cached.clone();
                UnmapViewOfFile(p_hdr);
                CloseHandle(h_map);
                return Some(cloned);
            }
        }

        let total_size = 36 + data_size as usize;
        UnmapViewOfFile(p_hdr);

        let p_full = MapViewOfFile(h_map, FILE_MAP_READ, 0, 0, total_size);
        if p_full.is_null() {
            CloseHandle(h_map);
            return None;
        }

        let pixel_ptr = (p_full as usize + 36) as *const u8;
        let stride = width * 4;

        // Use native WIC SIMD JPEG encoder (8ms @ 1080p, zero byte copies)
        let mut jpeg_buf = vec![0u8; (width * height).max(2 * 1024 * 1024) as usize];
        let bytes_written = wic_encode_bgra_to_jpeg(
            pixel_ptr,
            width,
            height,
            stride,
            jpeg_buf.as_mut_ptr(),
            jpeg_buf.len() as u32,
            0.80,
        );

        UnmapViewOfFile(p_full);
        CloseHandle(h_map);

        if bytes_written <= 0 {
            return None;
        }

        jpeg_buf.truncate(bytes_written as usize);
        LAST_CAPTURED_FRAME_SEQ = frame_seq;
        LAST_FRAME_IS_NEW = true;
        LAST_ENCODED_JPEG = Some(jpeg_buf.clone());
        Some(jpeg_buf)
    }
}

fn capture_window_gdi(target_pid: u32) -> Option<Vec<u8>> {
    let hwnd = find_aion_window_for_pid(target_pid);
    if hwnd.is_null() {
        return None;
    }

    unsafe {
        let mut rect = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        GetClientRect(hwnd, &mut rect);
        let width = rect.right - rect.left;
        let height = rect.bottom - rect.top;
        if width <= 0 || height <= 0 {
            return None;
        }

        let hwnd_dc = GetDC(hwnd);
        if hwnd_dc.is_null() {
            return None;
        }
        let mem_dc = CreateCompatibleDC(hwnd_dc);
        let bitmap = CreateCompatibleBitmap(hwnd_dc, width, height);
        let old_bmp = SelectObject(mem_dc, bitmap);

        let mut printed = PrintWindow(hwnd, mem_dc, 2);
        if printed == 0 {
            printed = PrintWindow(hwnd, mem_dc, 1);
        }
        if printed == 0 {
            BitBlt(mem_dc, 0, 0, width, height, hwnd_dc, 0, 0, SRCCOPY);
        }

        let mut bmi = BITMAPINFOHEADER {
            bi_size: std::mem::size_of::<BITMAPINFOHEADER>() as DWORD,
            bi_width: width,
            bi_height: -height, // top-down DIB
            bi_planes: 1,
            bi_bit_count: 32,
            bi_compression: 0,
            bi_size_image: 0,
            bi_x_pels_per_meter: 0,
            bi_y_pels_per_meter: 0,
            bi_clr_used: 0,
            bi_clr_important: 0,
        };

        let mut buffer = vec![0u8; (width * height * 4) as usize];
        GetDIBits(
            mem_dc,
            bitmap,
            0,
            height as u32,
            buffer.as_mut_ptr() as *mut c_void,
            &mut bmi,
            0,
        );

        SelectObject(mem_dc, old_bmp);
        DeleteObject(bitmap);
        DeleteDC(mem_dc);
        ReleaseDC(hwnd, hwnd_dc);

        let stride = (width * 4) as u32;
        let mut jpeg_buf = vec![0u8; (width * height).max(2 * 1024 * 1024) as usize];
        let bytes_written = wic_encode_bgra_to_jpeg(
            buffer.as_ptr(),
            width as u32,
            height as u32,
            stride,
            jpeg_buf.as_mut_ptr(),
            jpeg_buf.len() as u32,
            0.80,
        );

        if bytes_written <= 0 {
            return None;
        }

        jpeg_buf.truncate(bytes_written as usize);
        Some(jpeg_buf)
    }
}

fn capture_frame(target_pid: u32) -> Option<Vec<u8>> {
    if let Some(frame) = capture_from_shared_memory(target_pid) {
        return Some(frame);
    }
    unsafe { LAST_FRAME_IS_NEW = true; }
    capture_window_gdi(target_pid)
}

fn stream_frames(fps: u32, target_pid: u32) {
    let target_fps = fps.clamp(1, 240);
    let interval = Duration::from_secs_f64(1.0 / target_fps as f64);
    let mut stdout = io::stdout().lock();
    let mut tick: u32 = 0;

    loop {
        if target_pid != 0 && (tick % 15 == 0) && !is_process_alive(target_pid) {
            break;
        }
        tick = tick.wrapping_add(1);
        let start = Instant::now();
        let mut wrote = false;
        if let Some(data) = capture_frame(target_pid) {
            if !data.is_empty() && unsafe { LAST_FRAME_IS_NEW } {
                let len_be = (data.len() as u32).to_be_bytes();
                if stdout.write_all(&len_be).is_err() || stdout.write_all(&data).is_err() || stdout.flush().is_err() {
                    break;
                }
                wrote = true;
            }
        }
        if wrote {
            let elapsed = start.elapsed();
            if elapsed < interval {
                thread::sleep(interval - elapsed);
            }
        } else {
            thread::sleep(Duration::from_millis(1));
        }
    }
}

fn parse_pid_flag(args: &[String]) -> u32 {
    for arg in args.iter().skip(2) {
        if let Some(pid_str) = arg.strip_prefix("--pid=") {
            if let Ok(pid) = pid_str.parse::<u32>() {
                return pid;
            }
        }
    }
    0
}

// ── MAIN ENTRY POINT ─────────────────────────────────────────────────────────

fn main() {
    ensure_interactive_desktop();
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 || args[1] == "--help" || args[1] == "-h" || args[1] == "help" {
        println!("Aion Native Bridge v{} (Lost Academy Group)", env!("CARGO_PKG_VERSION"));
        println!("Usage: aion_bridge [launch|input|capture|status|audio-mute|version] [options]");
        std::process::exit(0);
    }

    if args[1] == "--version" || args[1] == "-v" || args[1] == "version" {
        println!("aion_bridge {}", env!("CARGO_PKG_VERSION"));
        std::process::exit(0);
    }

    let target_pid = parse_pid_flag(&args);

    match args[1].as_str() {
        "launch" => {
            let client_path = args.iter().skip(2).find(|a| !a.starts_with("--")).map(|s| s.as_str());
            let headless = !args.iter().any(|a| a == "--desktop");
            let pid = launch_game(client_path, headless);
            if pid == 0 {
                std::process::exit(1);
            }
        }
        "status" => {
            let ack = args.iter().any(|a| a == "--ack-exit");
            print_shared_status_for_pid(ack, target_pid);
        }
        "input" => {
            if args.iter().any(|a| a == "--daemon") {
                let stdin = io::stdin();
                for line in stdin.lock().lines() {
                    if let Ok(l) = line {
                        let trimmed = l.trim();
                        if !trimmed.is_empty() {
                            if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                                dispatch_event_for_pid(&val, target_pid);
                            }
                        }
                    }
                }
            } else {
                let payload = args.iter().skip(2).find(|a| !a.starts_with("--")).cloned().unwrap_or_else(|| {
                    let mut s = String::new();
                    let _ = io::stdin().read_to_string(&mut s);
                    s
                });
                if let Ok(val) = serde_json::from_str::<Value>(&payload) {
                    dispatch_event_for_pid(&val, target_pid);
                }
            }
        }
        "capture" => {
            let is_daemon = args.iter().any(|a| a == "--daemon" || a == "--stream");
            let mut target_fps: u32 = 120;
            for arg in &args {
                if let Some(fps_str) = arg.strip_prefix("--fps=") {
                    if let Ok(parsed) = fps_str.parse::<u32>() {
                        target_fps = parsed;
                    }
                }
            }
            if is_daemon {
                stream_frames(target_fps, target_pid);
            } else if let Some(jpeg) = capture_frame(target_pid) {
                let mut stdout = io::stdout().lock();
                let _ = stdout.write_all(&jpeg);
                let _ = stdout.flush();
            } else {
                std::process::exit(1);
            }
        }
        "audio-mute" => {
            let mute = args.iter().skip(2).any(|s| s == "true" || s == "1");
            set_aion_audio_mute_for_pid(mute, target_pid);
        }
        _ => {
            eprintln!("Unknown subcommand: {}", args[1]);
            std::process::exit(1);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_shared_input_struct_size() {
        assert_eq!(std::mem::size_of::<AionWebPortInputState>(), 1024);
    }

    #[test]
    fn test_parse_pid_flag() {
        let args = vec![
            "aion_bridge".to_string(),
            "capture".to_string(),
            "--daemon".to_string(),
            "--pid=4242".to_string(),
        ];
        assert_eq!(parse_pid_flag(&args), 4242);
        let no_pid = vec!["aion_bridge".to_string(), "capture".to_string()];
        assert_eq!(parse_pid_flag(&no_pid), 0);
    }

    #[test]
    fn test_shared_input_state_nonexistent_pid_returns_null() {
        unsafe {
            let ptr = get_shared_input_state_for_pid(999_991, false);
            assert!(ptr.is_null());
        }
    }
}

