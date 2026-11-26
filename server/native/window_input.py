import ctypes
import sys
import json
from ctypes import wintypes

user32 = ctypes.windll.user32
kernel32 = ctypes.windll.kernel32

WM_MOUSEMOVE   = 0x0200
WM_LBUTTONDOWN = 0x0201
WM_LBUTTONUP   = 0x0202
WM_RBUTTONDOWN = 0x0204
WM_RBUTTONUP   = 0x0205
WM_MBUTTONDOWN = 0x0207
WM_MBUTTONUP   = 0x0208
WM_MOUSEWHEEL  = 0x020A
WM_KEYDOWN     = 0x0100
WM_KEYUP       = 0x0101
WM_CHAR        = 0x0102
WM_ACTIVATE    = 0x0006
WM_SETFOCUS    = 0x0007

MK_LBUTTON = 0x0001
MK_RBUTTON = 0x0002
MK_SHIFT   = 0x0004
MK_CONTROL = 0x0008
MK_MBUTTON = 0x0010

CACHED_HWND = 0

class POINT(ctypes.Structure):
    _fields_ = [
        ('x', ctypes.c_long),
        ('y', ctypes.c_long)
    ]

class RECT(ctypes.Structure):
    _fields_ = [
        ('left', ctypes.c_long),
        ('top', ctypes.c_long),
        ('right', ctypes.c_long),
        ('bottom', ctypes.c_long)
    ]

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

IGNORED_PROCESS_NAMES = {
    'chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe', 'opera.exe',
    'electron.exe', 'code.exe', 'node.exe', 'powershell.exe', 'cmd.exe',
    'python.exe', 'explorer.exe', 'windowsterminal.exe', 'antigravity.exe',
    'chromium.exe', 'vivaldi.exe', 'arc.exe', 'cursor.exe'
}

def attach_to_input_desktop():
    try:
        h_input = user32.OpenInputDesktop(0, False, 0x01FF)
        if h_input:
            user32.SetThreadDesktop(h_input)
            return h_input
    except Exception:
        pass
    return 0

def get_process_name_for_hwnd(hwnd):
    if not hwnd or not user32.IsWindow(hwnd):
        return ''
    pid = wintypes.DWORD()
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return ''
    h_proc = kernel32.OpenProcess(0x1000, False, pid.value) # PROCESS_QUERY_LIMITED_INFORMATION
    if not h_proc:
        return ''
    buf = ctypes.create_unicode_buffer(1024)
    size = wintypes.DWORD(1024)
    proc_name = ''
    if kernel32.QueryFullProcessImageNameW(h_proc, 0, buf, ctypes.byref(size)):
        proc_name = buf.value.lower()
    kernel32.CloseHandle(h_proc)
    return proc_name

def is_aion_game_window(hwnd):
    if not hwnd or not user32.IsWindow(hwnd):
        return False
    
    rect = RECT()
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    w = rect.right - rect.left
    h = rect.bottom - rect.top
    if w < 300 or h < 300:
        return False

    proc_name = get_process_name_for_hwnd(hwnd)
    if not proc_name:
        return False

    base_name = proc_name.replace('\\', '/').split('/')[-1]
    if base_name in IGNORED_PROCESS_NAMES:
        return False

    if base_name in ('aion.bin', 'aion.exe', 'lostacademy.bin', 'lostacademy.exe') or proc_name.endswith('\\aion.bin') or proc_name.endswith('\\aion.exe') or proc_name.endswith('\\lostacademy.bin'):
        return True

    return False

DESKTOPENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.LPCWSTR, wintypes.LPARAM)

def find_aion_window(target_pid=0):
    global CACHED_HWND
    if not target_pid and CACHED_HWND and is_aion_game_window(CACHED_HWND):
        return CACHED_HWND

    matched_hwnd = [0]
    def check_hwnd(hwnd):
        if target_pid:
            p = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
            if p.value != target_pid:
                return False
        return is_aion_game_window(hwnd)

    def enum_cb(hwnd, lparam):
        if check_hwnd(hwnd):
            matched_hwnd[0] = hwnd
            return False
        return True

    user32.EnumWindows(WNDENUMPROC(enum_cb), 0)
    if matched_hwnd[0]:
        if not target_pid:
            CACHED_HWND = matched_hwnd[0]
        return matched_hwnd[0]

    # 2. Desktop enumeration across WinSta0
    def desk_cb(desk_name, lp):
        hdesk = user32.OpenDesktopW(desk_name, 0, False, 0x01FF)
        if not hdesk:
            return True
        def wnd_cb(hwnd, lparam):
            if check_hwnd(hwnd):
                user32.SetThreadDesktop(hdesk)
                matched_hwnd[0] = hwnd
                return False
            return True
        user32.EnumDesktopWindows(hdesk, WNDENUMPROC(wnd_cb), 0)
        if matched_hwnd[0]:
            return False
        user32.CloseDesktop(hdesk)
        return True

    hwinsta = user32.OpenWindowStationW('WinSta0', False, 0x037F)
    if hwinsta:
        user32.EnumDesktopsW(hwinsta, DESKTOPENUMPROC(desk_cb), 0)
        user32.CloseWindowStation(hwinsta)
    if matched_hwnd[0]:
        if not target_pid:
            CACHED_HWND = matched_hwnd[0]
        return matched_hwnd[0]

    return 0

def make_lparam(x, y):
    return (int(y) << 16) | (int(x) & 0xFFFF)

def resolve_key_code(event_data):
    kc = event_data.get('keyCode', 0)
    if kc:
        return int(kc)
    key_str = event_data.get('key', '')
    code_str = event_data.get('code', '')
    if key_str and len(key_str) == 1:
        v = user32.VkKeyScanW(ord(key_str)) & 0xFF
        if v and v != 0xFF:
            return v
    if code_str.startswith('Key') and len(code_str) == 4:
        return ord(code_str[3].upper())
    if code_str.startswith('Digit') and len(code_str) == 6:
        return ord(code_str[5])
    code_map = {
        'Space': 0x20,
        'Enter': 0x0D,
        'Escape': 0x1B,
        'Tab': 0x09,
        'Backspace': 0x08,
        'ArrowLeft': 0x25,
        'ArrowUp': 0x26,
        'ArrowRight': 0x27,
        'ArrowDown': 0x28,
        'ShiftLeft': 0x10,
        'ShiftRight': 0x10,
        'ControlLeft': 0x11,
        'ControlRight': 0x11,
        'AltLeft': 0x12,
        'AltRight': 0x12,
    }
    if code_str.startswith('F') and len(code_str) in (2, 3) and code_str[1:].isdigit():
        f_num = int(code_str[1:])
        if 1 <= f_num <= 12:
            return 0x70 + (f_num - 1)
    return code_map.get(code_str, 0)

import time

def type_text(hwnd, text):
    for ch in text:
        user32.PostMessageW(hwnd, WM_CHAR, ord(ch), 1)
        time.sleep(0.025)

def perform_login(hwnd, username, password):
    if not username or not password:
        return False
    rect = RECT()
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    game_w = max(1, rect.right - rect.left)
    game_h = max(1, rect.bottom - rect.top)

    user32.PostMessageW(hwnd, WM_ACTIVATE, 1, 0)
    user32.PostMessageW(hwnd, WM_SETFOCUS, 0, 0)

    # 1. Click Account input field (x=930/1779 = 0.5228, y=445/1000 = 0.445)
    acc_x = int(0.5228 * game_w)
    acc_y = int(0.4450 * game_h)
    align_hidden_window_to_cursor(hwnd, acc_x, acc_y)
    lp_acc = make_lparam(acc_x, acc_y)
    user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_acc)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONDOWN, 1, lp_acc)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_acc)
    time.sleep(0.08)

    # Clear field (Backspace x 20)
    for _ in range(20):
        user32.PostMessageW(hwnd, WM_KEYDOWN, 0x08, 1)
        time.sleep(0.01)
        user32.PostMessageW(hwnd, WM_KEYUP, 0x08, 0xC0000001)
        time.sleep(0.01)
    time.sleep(0.05)

    # Type username
    type_text(hwnd, username)
    time.sleep(0.08)

    # 2. Focus Password input field (x=930/1779 = 0.5228, y=468/1000 = 0.468)
    pwd_x = int(0.5228 * game_w)
    pwd_y = int(0.4680 * game_h)
    align_hidden_window_to_cursor(hwnd, pwd_x, pwd_y)
    lp_pwd = make_lparam(pwd_x, pwd_y)
    user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_pwd)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONDOWN, 1, lp_pwd)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_pwd)
    time.sleep(0.08)

    # Type password
    type_text(hwnd, password)
    time.sleep(0.1)

    # 3. Press Enter / click OK button (x=890/1779 = 0.5003, y=498/1000 = 0.498)
    ok_x = int(0.5003 * game_w)
    ok_y = int(0.4980 * game_h)
    align_hidden_window_to_cursor(hwnd, ok_x, ok_y)
    lp_ok = make_lparam(ok_x, ok_y)
    user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp_ok)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONDOWN, 1, lp_ok)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp_ok)
    time.sleep(0.05)
    # Also send Enter key
    enter_scan = user32.MapVirtualKeyW(0x0D, 0)
    user32.PostMessageW(hwnd, WM_KEYDOWN, 0x0D, (enter_scan << 16) | 1)
    time.sleep(0.04)
    user32.PostMessageW(hwnd, WM_KEYUP, 0x0D, 0xC0000000 | (enter_scan << 16) | 1)

CACHED_RFULLSCREEN_PID = 0
CACHED_RFULLSCREEN_VAL_PTR = 0
CACHED_RFULLSCREEN_COUNT = 0
LAST_FOCUSED_HWND = 0

def read_proc_u64(hproc, addr):
    if not addr or addr <= 0x10000:
        return 0
    val = ctypes.c_uint64(0)
    rd = ctypes.c_size_t(0)
    if kernel32.ReadProcessMemory(hproc, ctypes.c_void_p(addr), ctypes.byref(val), 8, ctypes.byref(rd)):
        return val.value
    return 0

def disable_r_fullscreen_cvar(hwnd):
    global CACHED_RFULLSCREEN_PID, CACHED_RFULLSCREEN_VAL_PTR, CACHED_RFULLSCREEN_COUNT
    if not hwnd:
        return
    pid = wintypes.DWORD(0)
    user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
    if not pid.value:
        return
    if CACHED_RFULLSCREEN_PID == pid.value and CACHED_RFULLSCREEN_VAL_PTR > 0x10000:
        CACHED_RFULLSCREEN_COUNT = (CACHED_RFULLSCREEN_COUNT + 1) & 0xFF
        if CACHED_RFULLSCREEN_COUNT != 0:
            return
    hproc = kernel32.OpenProcess(0x0438, False, pid.value)
    if not hproc:
        return
    try:
        if CACHED_RFULLSCREEN_PID == pid.value and CACHED_RFULLSCREEN_VAL_PTR > 0x10000:
            cur = ctypes.c_int32(0)
            rd = ctypes.c_size_t(0)
            if kernel32.ReadProcessMemory(hproc, ctypes.c_void_p(CACHED_RFULLSCREEN_VAL_PTR), ctypes.byref(cur), 4, ctypes.byref(rd)):
                if cur.value != 0:
                    zero = ctypes.c_int32(0)
                    wr = ctypes.c_size_t(0)
                    kernel32.WriteProcessMemory(hproc, ctypes.c_void_p(CACHED_RFULLSCREEN_VAL_PTR), ctypes.byref(zero), 4, ctypes.byref(wr))
                return
            CACHED_RFULLSCREEN_VAL_PTR = 0

        aion_base = 0x140000000
        g_isys = read_proc_u64(hproc, aion_base + 0x1279d0)
        if g_isys <= 0x10000:
            return
        p_con = read_proc_u64(hproc, g_isys + 0x26f0)
        if p_con <= 0x10000:
            return
        map_head = read_proc_u64(hproc, p_con + 0x130)
        if map_head <= 0x10000:
            return
        root = read_proc_u64(hproc, map_head + 0x08)
        if root <= 0x10000 or root == map_head:
            return

        stack = [root]
        visited = 0
        node_buf = (ctypes.c_ubyte * 0x48)()
        rd = ctypes.c_size_t(0)
        while stack and visited < 4096:
            node = stack.pop()
            if node <= 0x10000 or node == map_head:
                continue
            visited += 1
            if not kernel32.ReadProcessMemory(hproc, ctypes.c_void_p(node), ctypes.byref(node_buf), 0x48, ctypes.byref(rd)):
                continue
            raw = bytes(node_buf)
            if raw[0x19] != 0:
                continue
            left = int.from_bytes(raw[0x00:0x08], 'little')
            right = int.from_bytes(raw[0x10:0x18], 'little')
            str_size = int.from_bytes(raw[0x30:0x38], 'little')
            str_cap = int.from_bytes(raw[0x38:0x40], 'little')
            icvar = int.from_bytes(raw[0x40:0x48], 'little')
            if str_size == 12 and str_cap < 16 and icvar > 0x10000:
                if raw[0x20:0x2C].lower() == b'r_fullscreen':
                    val_ptr = read_proc_u64(hproc, icvar + 0xa8)
                    if val_ptr > 0x10000:
                        zero = ctypes.c_int32(0)
                        wr = ctypes.c_size_t(0)
                        kernel32.WriteProcessMemory(hproc, ctypes.c_void_p(val_ptr), ctypes.byref(zero), 4, ctypes.byref(wr))
                        CACHED_RFULLSCREEN_PID = pid.value
                        CACHED_RFULLSCREEN_VAL_PTR = val_ptr
                        break
            if right > 0x10000 and right != map_head:
                stack.append(right)
            if left > 0x10000 and left != map_head:
                stack.append(left)
    finally:
        kernel32.CloseHandle(hproc)

def align_hidden_window_to_cursor(hwnd, client_x, client_y):
    """Aligns hidden -webPort window in kernel space so GetCursorPos + ScreenToClient
    resolves to exact (client_x, client_y) without moving desktop mouse or showing window."""
    if not hwnd:
        return
    disable_r_fullscreen_cvar(hwnd)
    if user32.IsWindowVisible(hwnd):
        return
    cur_pt = wintypes.POINT()
    if not user32.GetCursorPos(ctypes.byref(cur_pt)):
        return
    win_rect = RECT()
    client_zero = wintypes.POINT(0, 0)
    user32.GetWindowRect(hwnd, ctypes.byref(win_rect))
    user32.ClientToScreen(hwnd, ctypes.byref(client_zero))
    border_x = client_zero.x - win_rect.left
    border_y = client_zero.y - win_rect.top
    target_win_x = cur_pt.x - client_x - border_x
    target_win_y = cur_pt.y - client_y - border_y
    if abs(win_rect.left - target_win_x) > 1 or abs(win_rect.top - target_win_y) > 1:
        # SWP_NOSIZE (0x0001) | SWP_NOZORDER (0x0004) | SWP_NOACTIVATE (0x0010) | SWP_HIDEWINDOW (0x0080) | SWP_NOSENDCHANGING (0x0400)
        user32.SetWindowPos(hwnd, 1, target_win_x, target_win_y, 0, 0, 0x0495)

def focus_aion_window(hwnd):
    global LAST_FOCUSED_HWND
    disable_r_fullscreen_cvar(hwnd)
    if LAST_FOCUSED_HWND != hwnd:
        user32.PostMessageW(hwnd, 0x001C, 1, 0) # WM_ACTIVATEAPP
        user32.PostMessageW(hwnd, WM_ACTIVATE, 1, 0)
        user32.PostMessageW(hwnd, WM_SETFOCUS, 0, 0)
        LAST_FOCUSED_HWND = hwnd

def legacy_hardware_input_fallback(screen_x, screen_y, button_flags=0, vk_code=0):
    """Opt-in desktop hardware input helper (disabled in -webPort mode to preserve multi-monitor focus isolation)."""
    user32.SetCursorPos(int(screen_x), int(screen_y))
    if button_flags:
        user32.mouse_event(int(button_flags), 0, 0, 0, 0)
    if vk_code:
        user32.keybd_event(int(vk_code), 0, 0, 0)

class AionWebPortInputState(ctypes.Structure):
    _pack_ = 1
    _fields_ = [
        ('magic', ctypes.c_uint32),
        ('version', ctypes.c_uint32),
        ('virtual_x', ctypes.c_int32),
        ('virtual_y', ctypes.c_int32),
        ('client_width', ctypes.c_int32),
        ('client_height', ctypes.c_int32),
        ('mouse_buttons', ctypes.c_uint32),
        ('modifiers', ctypes.c_uint32),
        ('key_states', ctypes.c_uint8 * 256),
        ('active_hcursor', ctypes.c_uint64),
        ('cursor_visible', ctypes.c_int32),
        ('cursor_shape_id', ctypes.c_uint32),
        ('intercepted_exit_count', ctypes.c_uint32),
        ('last_exit_reason', ctypes.c_uint32),
        ('return_to_login_requested', ctypes.c_uint32),
        ('focus_isolated', ctypes.c_uint32),
        ('last_input_timestamp_ms', ctypes.c_uint64),
        ('active_session_id', ctypes.c_uint8 * 64),
        ('reserved', ctypes.c_uint8 * 632),
    ]

_SHARED_MAP_HANDLE = 0
_SHARED_STATE_PTR = None

kernel32.CreateFileMappingA.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, wintypes.LPCSTR]
kernel32.CreateFileMappingA.restype = wintypes.HANDLE
kernel32.MapViewOfFile.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_size_t]
kernel32.MapViewOfFile.restype = ctypes.c_void_p

_SHARED_BY_PID = {}

def get_shared_input_state(target_pid=0):
    global _SHARED_MAP_HANDLE, _SHARED_STATE_PTR
    if target_pid in _SHARED_BY_PID:
        return _SHARED_BY_PID[target_pid][1]
    if target_pid == 0 and _SHARED_STATE_PTR is not None:
        return _SHARED_STATE_PTR
    try:
        invalid_handle = wintypes.HANDLE(-1).value
        if target_pid:
            map_name = f'Local\\AionWebPortInputState_{target_pid}'.encode('ascii')
        else:
            map_name = b'Local\\AionWebPortInputState'
        h_map = kernel32.CreateFileMappingA(
            invalid_handle, None, 0x04, 0, ctypes.sizeof(AionWebPortInputState), map_name
        )
        if h_map:
            p_view = kernel32.MapViewOfFile(h_map, 0x000F001F, 0, 0, ctypes.sizeof(AionWebPortInputState))
            if p_view:
                state = AionWebPortInputState.from_address(p_view)
                if state.magic != 0x41494E50:
                    ctypes.memset(p_view, 0, ctypes.sizeof(AionWebPortInputState))
                    state.magic = 0x41494E50
                    state.version = 1
                    state.virtual_x = 960
                    state.virtual_y = 540
                    state.client_width = 1920
                    state.client_height = 1080
                    state.cursor_visible = 1
                    state.cursor_shape_id = 1
                    state.focus_isolated = 1
                _SHARED_BY_PID[target_pid] = (h_map, state)
                if target_pid == 0:
                    _SHARED_MAP_HANDLE = h_map
                    _SHARED_STATE_PTR = state
                return state
            kernel32.CloseHandle(h_map)
    except Exception:
        pass
    return None

def dispatch_event(event_data, default_pid=0):
    ev_type = event_data.get('type')
    target_pid = int(event_data.get('pid') or default_pid or 0)
    hwnd = find_aion_window(target_pid)
    resolved_pid = target_pid
    if not resolved_pid and hwnd:
        p = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
        resolved_pid = p.value
    shared_state = get_shared_input_state(resolved_pid)
    if shared_state is not None:
        sess_id = event_data.get('sessionId')
        if isinstance(sess_id, str) and sess_id:
            raw_sess = sess_id.encode('utf-8')[:63]
            for i in range(64):
                shared_state.active_session_id[i] = raw_sess[i] if i < len(raw_sess) else 0

    if ev_type in ('blur', 'release_all'):
        if shared_state is not None:
            shared_state.focus_isolated = 0
            shared_state.mouse_buttons = 0
            shared_state.modifiers = 0
            for i in range(256):
                shared_state.key_states[i] = 0
        if hwnd:
            lp = make_lparam(960, 540)
            user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp)
            user32.PostMessageW(hwnd, WM_RBUTTONUP, 0, lp)
            user32.PostMessageW(hwnd, WM_MBUTTONUP, 0, lp)
            for vk in (0x10, 0x11, 0x12, 0x57, 0x41, 0x53, 0x44, 0x51, 0x45, 0x20):
                scan = user32.MapVirtualKeyW(vk, 0)
                lp_k = 1 | (scan << 16) | (1 << 30) | (1 << 31)
                user32.PostMessageW(hwnd, WM_KEYUP, vk, lp_k)
        return True

    if ev_type == 'focus':
        if shared_state is not None:
            shared_state.focus_isolated = 1
        if hwnd:
            focus_aion_window(hwnd)
        return True

    if not hwnd:
        return False

    if ev_type == 'login':
        u = event_data.get('username')
        p = event_data.get('password')
        if u and p:
            perform_login(hwnd, u, p)
            return True
        return False

    if ev_type == 'type_text':
        text = event_data.get('text', '')
        if text:
            type_text(hwnd, text)
        return True

    # Query game client dimensions for accurate coordinate mapping
    rect = RECT()
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    game_w = max(1, rect.right - rect.left)
    game_h = max(1, rect.bottom - rect.top)

    norm_x = event_data.get('normX')
    norm_y = event_data.get('normY')
    if norm_x is not None and norm_y is not None:
        x = int(float(norm_x) * game_w)
        y = int(float(norm_y) * game_h)
    else:
        x = int(event_data.get('x', 0))
        y = int(event_data.get('y', 0))

    if shared_state is not None:
        shared_state.focus_isolated = 1
        shared_state.client_width = game_w
        shared_state.client_height = game_h
        if norm_x is not None or 'x' in event_data:
            shared_state.virtual_x = x
            shared_state.virtual_y = y

    lp = make_lparam(x, y)

    if ev_type == 'mousemove':
        align_hidden_window_to_cursor(hwnd, x, y)
        buttons = event_data.get('buttons', 0)
        if shared_state is not None:
            shared_state.mouse_buttons = int(buttons) & 0x07
        wp = 0
        if buttons & 1: wp |= MK_LBUTTON
        if buttons & 2: wp |= MK_RBUTTON
        if buttons & 4: wp |= MK_MBUTTON
        user32.PostMessageW(hwnd, WM_MOUSEMOVE, wp, lp)

    elif ev_type == 'mousedown':
        focus_aion_window(hwnd)
        align_hidden_window_to_cursor(hwnd, x, y)
        user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp)

        btn = event_data.get('button', 0)
        if shared_state is not None:
            if btn == 2: shared_state.mouse_buttons |= 0x02
            elif btn == 1: shared_state.mouse_buttons |= 0x04
            else: shared_state.mouse_buttons |= 0x01
        if btn == 2:
            user32.PostMessageW(hwnd, WM_RBUTTONDOWN, MK_RBUTTON, lp)
        elif btn == 1:
            user32.PostMessageW(hwnd, WM_MBUTTONDOWN, MK_MBUTTON, lp)
        else:
            user32.PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp)

    elif ev_type == 'mouseup':
        align_hidden_window_to_cursor(hwnd, x, y)
        user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp)
        btn = event_data.get('button', 0)
        if shared_state is not None:
            if btn == 2: shared_state.mouse_buttons &= ~0x02
            elif btn == 1: shared_state.mouse_buttons &= ~0x04
            else: shared_state.mouse_buttons &= ~0x01
        if btn == 2:
            user32.PostMessageW(hwnd, WM_RBUTTONUP, 0, lp)
        elif btn == 1:
            user32.PostMessageW(hwnd, WM_MBUTTONUP, 0, lp)
        else:
            user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp)

    elif ev_type == 'world_click':
        focus_aion_window(hwnd)
        align_hidden_window_to_cursor(hwnd, x, y)
        if shared_state is not None:
            shared_state.mouse_buttons &= ~0x01
        user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp)
        user32.PostMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, lp)
        user32.PostMessageW(hwnd, WM_LBUTTONUP, 0, lp)

    elif ev_type == 'wheel':
        align_hidden_window_to_cursor(hwnd, x, y)
        user32.PostMessageW(hwnd, WM_MOUSEMOVE, 0, lp)
        delta = event_data.get('deltaY', 0)
        wheel_amt = -int(delta * 120) if abs(delta) <= 10 else -int(delta)
        wp = (wheel_amt & 0xFFFF) << 16
        user32.PostMessageW(hwnd, WM_MOUSEWHEEL, wp, lp)

    elif ev_type in ('keydown', 'keyup'):
        focus_aion_window(hwnd)
        ctrl = bool(event_data.get('ctrlKey'))
        alt = bool(event_data.get('altKey'))
        shift = bool(event_data.get('shiftKey'))
        key_code = resolve_key_code(event_data)
        if shared_state is not None:
            mods = (0x01 if shift else 0) | (0x02 if ctrl else 0) | (0x04 if alt else 0)
            shared_state.modifiers = mods
            if key_code and 0 < key_code < 256:
                shared_state.key_states[key_code] = 0x80 if ev_type == 'keydown' else 0x00
        if ev_type == 'keydown' and not ctrl and not alt:
            # TranslateMessage in the game loop already derives WM_CHAR from WM_KEYDOWN for
            # unshifted keys; posting both typed characters twice. Only characters it cannot
            # derive are sent as WM_CHAR alone.
            ch_str = event_data.get('char') or event_data.get('key') or ''
            if len(ch_str) == 1 and ord(ch_str) >= 32:
                is_unshifted = ('a' <= ch_str <= 'z') or ('0' <= ch_str <= '9') or ch_str == ' '
                if not is_unshifted:
                    user32.PostMessageW(hwnd, WM_CHAR, ord(ch_str), 1)
                    return True
        if key_code:
            scan = user32.MapVirtualKeyW(key_code, 0)
            if ev_type == 'keydown':
                lp_k = 1 | (scan << 16)
                user32.PostMessageW(hwnd, WM_KEYDOWN, key_code, lp_k)
            else:
                lp_k = 1 | (scan << 16) | (1 << 30) | (1 << 31)
                user32.PostMessageW(hwnd, WM_KEYUP, key_code, lp_k)

    return True

def run_daemon(default_pid=0):
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            data = json.loads(line)
            dispatch_event(data, default_pid)
        except Exception:
            pass

if __name__ == '__main__':
    target_pid = 0
    positional_arg = ''
    for arg in sys.argv[1:]:
        if arg.startswith('--pid='):
            try:
                target_pid = int(arg.split('=')[1])
            except ValueError:
                pass
        elif not arg.startswith('--') and not positional_arg:
            positional_arg = arg

    if '--daemon' in sys.argv:
        run_daemon(target_pid)
    else:
        raw = positional_arg
        if not raw and not sys.stdin.isatty():
            raw = sys.stdin.read()
        if raw:
            try:
                data = json.loads(raw)
                dispatch_event(data, target_pid)
            except Exception:
                pass
