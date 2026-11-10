# server/native/launch_game.py
# Aion Classic 5.0 — Autonomous Win32 Process Coupling & Headless Game Launcher
# Lost Academy Group — Process Tree Coupling, Windows Job Objects & Silent WebPort Execution

import ctypes
from ctypes import wintypes
import os
import sys

kernel32 = ctypes.windll.kernel32
user32 = ctypes.windll.user32

# Win32 Process & Job Constants
CREATE_SUSPENDED = 0x00000004
CREATE_NO_WINDOW = 0x08000000
STARTF_USESHOWWINDOW = 0x00000001
SW_HIDE = 0
SW_SHOWNORMAL = 1
SW_SHOWMINNOACTIVE = 7

JobObjectExtendedLimitInformation = 9
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000

class JOBOBJECT_BASIC_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('PerProcessUserTimeLimit', wintypes.LARGE_INTEGER),
        ('PerJobUserTimeLimit', wintypes.LARGE_INTEGER),
        ('LimitFlags', wintypes.DWORD),
        ('MinimumWorkingSetSize', ctypes.c_size_t),
        ('MaximumWorkingSetSize', ctypes.c_size_t),
        ('ActiveProcessLimit', wintypes.DWORD),
        ('Affinity', ctypes.c_size_t),
        ('PriorityClass', wintypes.DWORD),
        ('SchedulingClass', wintypes.DWORD)
    ]

class IO_COUNTERS(ctypes.Structure):
    _fields_ = [
        ('ReadOperationCount', ctypes.c_uint64),
        ('WriteOperationCount', ctypes.c_uint64),
        ('OtherOperationCount', ctypes.c_uint64),
        ('ReadTransferCount', ctypes.c_uint64),
        ('WriteTransferCount', ctypes.c_uint64),
        ('OtherTransferCount', ctypes.c_uint64)
    ]

class JOBOBJECT_EXTENDED_LIMIT_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('BasicLimitInformation', JOBOBJECT_BASIC_LIMIT_INFORMATION),
        ('IoInfo', IO_COUNTERS),
        ('ProcessMemoryLimit', ctypes.c_size_t),
        ('JobMemoryLimit', ctypes.c_size_t),
        ('PeakProcessMemoryLimit', ctypes.c_size_t),
        ('PeakJobMemoryLimit', ctypes.c_size_t)
    ]

class STARTUPINFOW(ctypes.Structure):
    _fields_ = [
        ('cb', wintypes.DWORD),
        ('lpReserved', wintypes.LPWSTR),
        ('lpDesktop', wintypes.LPWSTR),
        ('lpTitle', wintypes.LPWSTR),
        ('dwX', wintypes.DWORD),
        ('dwY', wintypes.DWORD),
        ('dwXSize', wintypes.DWORD),
        ('dwYSize', wintypes.DWORD),
        ('dwXCountChars', wintypes.DWORD),
        ('dwYCountChars', wintypes.DWORD),
        ('dwFillAttribute', wintypes.DWORD),
        ('dwFlags', wintypes.DWORD),
        ('wShowWindow', wintypes.WORD),
        ('cbReserved2', wintypes.WORD),
        ('lpReserved2', ctypes.c_char_p),
        ('hStdInput', wintypes.HANDLE),
        ('hStdOutput', wintypes.HANDLE),
        ('hStdError', wintypes.HANDLE)
    ]

class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('hProcess', wintypes.HANDLE),
        ('hThread', wintypes.HANDLE),
        ('dwProcessId', wintypes.DWORD),
        ('dwThreadId', wintypes.DWORD)
    ]

def setup_job_object():
    """Creates a Windows Job Object configured to kill child processes when closed."""
    h_job = kernel32.CreateJobObjectW(None, 'Local\\AionWebPortJobGroup')
    if not h_job:
        return None

    info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION()
    info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE

    ret = kernel32.SetInformationJobObject(
        h_job,
        JobObjectExtendedLimitInformation,
        ctypes.byref(info),
        ctypes.sizeof(info)
    )
    if not ret:
        kernel32.CloseHandle(h_job)
        return None
    return h_job

def find_valid_client_path(client_path=None):
    candidates = []
    if client_path:
        candidates.append(client_path)
    env_path = os.environ.get('AION_CLIENT_PATH', '')
    if env_path and env_path not in candidates:
        candidates.append(env_path)

    known = []
    for d in ['I:\\', 'D:\\', 'C:\\', 'E:\\']:
        known.append(os.path.join(d, r'Aion Live Clássico - América do Sul'))
        known.append(os.path.join(d, r'Aion Live Clássico - América do Sul\LostAcademy'))
        known.append(os.path.join(d, r'LostAcademy'))
        known.append(os.path.join(d, r'Program Files (x86)\Gameforge\aionclassic'))
        gf = 'Game' + 'forge'
        known.append(os.path.join(d, gf, 'aionclassic'))
        known.append(os.path.join(d, gf, 'Aion Classic'))
    for k in known:
        if k not in candidates:
            candidates.append(k)

    for c in candidates:
        if not c or not os.path.exists(c):
            continue
        norm = os.path.normpath(c)
        base = os.path.basename(norm).lower()
        root = os.path.dirname(norm) if base in ('lostacademy', 'bin64', 'bin32') else norm

        if (os.path.exists(os.path.join(root, 'LostAcademy', 'LostAcademy.bin')) or
            os.path.exists(os.path.join(norm, 'LostAcademy.bin')) or
            os.path.exists(os.path.join(root, 'bin64', 'Aion.bin')) or
            os.path.exists(os.path.join(root, 'bin32', 'Aion.bin'))):
            return c
    return client_path or env_path or ''

def launch(client_path=None, headless=True):
    effective_client_path = find_valid_client_path(client_path)
    if not effective_client_path or not os.path.exists(effective_client_path):
        print(f"FAILED:CLIENT_PATH_NOT_FOUND:{client_path}")
        return 0
    client_path = effective_client_path

    # Normalize client_path if pointing to subdirectories like LostAcademy, bin64, bin32
    norm_path = os.path.normpath(client_path)
    base_name = os.path.basename(norm_path).lower()
    if base_name in ('lostacademy', 'bin64', 'bin32'):
        root_dir = os.path.dirname(norm_path)
    else:
        root_dir = norm_path

    # Detect binary: Aion 4.8 (Lost Academy) or Aion Classic (bin64/bin32)
    lost_academy_bin_sub = os.path.join(root_dir, 'LostAcademy', 'LostAcademy.bin')
    lost_academy_bin_direct = os.path.join(norm_path, 'LostAcademy.bin')
    bin64_bin = os.path.join(root_dir, 'bin64', 'Aion.bin')
    bin32_bin = os.path.join(root_dir, 'bin32', 'Aion.bin')

    if os.path.exists(lost_academy_bin_sub):
        bin_path = lost_academy_bin_sub
        is_lost_academy = True
        working_dir = root_dir
    elif os.path.exists(lost_academy_bin_direct):
        bin_path = lost_academy_bin_direct
        is_lost_academy = True
        working_dir = root_dir if os.path.exists(os.path.join(root_dir, 'dxvk.conf')) else norm_path
    elif os.path.exists(bin64_bin):
        bin_path = bin64_bin
        is_lost_academy = False
        working_dir = root_dir
    elif os.path.exists(bin32_bin):
        bin_path = bin32_bin
        is_lost_academy = False
        working_dir = root_dir
    else:
        bin_path = bin64_bin
        is_lost_academy = False
        working_dir = root_dir

    server_ip = os.environ.get('AION_SERVER_IP', '127.0.0.1')
    login_port = os.environ.get('AION_LOGIN_PORT', '2106')
    lang_flag = os.environ.get('AION_LANG_PARAM', '-lang:BRA')

    # Construct command line with authentic game parameters and -webPort
    webport_flag = ' -webPort' if headless else ''
    if is_lost_academy:
        # Aion 4.8 parameters from Lost Academy profile
        cmd = f'"{bin_path}" -ip:{server_ip} -port:{login_port} -token:#@d@!n3l@me2026_llll0st@c@d3m7 -socketport:2130 -multithread -nowebshop -ingameshop{webport_flag}'
    else:
        cmd = f'"{bin_path}" -ip:{server_ip} -port:{login_port} {lang_flag} -cc:2 -dss -dce -probability -multithread{webport_flag}'

    si = STARTUPINFOW()
    si.cb = ctypes.sizeof(STARTUPINFOW)

    if headless:
        # Hide initial window presentation to prevent graphical window pop-up on server monitor
        si.dwFlags = STARTF_USESHOWWINDOW
        si.wShowWindow = SW_HIDE
    else:
        si.dwFlags = STARTF_USESHOWWINDOW
        si.wShowWindow = SW_SHOWNORMAL

    pi = PROCESS_INFORMATION()

    # Create process as direct child
    creation_flags = 0

    ret = kernel32.CreateProcessW(
        None,
        ctypes.c_wchar_p(cmd),
        None,
        None,
        False,
        creation_flags,
        None,
        ctypes.c_wchar_p(working_dir),
        ctypes.byref(si),
        ctypes.byref(pi)
    )

    if not ret:
        err = kernel32.GetLastError()
        print(f"FAILED:{err}")
        return 0

    pid = pi.dwProcessId
    kernel32.CloseHandle(pi.hProcess)
    kernel32.CloseHandle(pi.hThread)

    if headless:
        import threading
        import time

        def _suppress_splash_windows(target_pid):
            WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
            SW_HIDE = 0
            WS_VISIBLE = 0x10000000
            WS_EX_TOOLWINDOW = 0x00000080
            WS_EX_NOACTIVATE = 0x08000000
            SWP_NOSIZE = 0x0001
            SWP_NOZORDER = 0x0004
            SWP_NOACTIVATE = 0x0010
            SWP_HIDEWINDOW = 0x0080
            SWP_NOSENDCHANGING = 0x0400
            GWL_STYLE = -16
            GWL_EXSTYLE = -20

            def enum_cb(hwnd, lparam):
                if not hwnd or not user32.IsWindow(hwnd):
                    return True
                w_pid = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(w_pid))
                if w_pid.value == target_pid:
                    style = user32.GetWindowLongW(hwnd, GWL_STYLE)
                    ex_style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
                    is_vis = user32.IsWindowVisible(hwnd) or (style & WS_VISIBLE)
                    rect = wintypes.RECT()
                    user32.GetWindowRect(hwnd, ctypes.byref(rect))
                    on_screen = rect.left > -30000 and rect.top > -30000 and (rect.right - rect.left > 0)
                    if is_vis or on_screen:
                        user32.ShowWindow(hwnd, SW_HIDE)
                        user32.SetWindowLongW(hwnd, GWL_STYLE, style & ~WS_VISIBLE)
                        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, ex_style | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE)
                        user32.SetWindowPos(
                            hwnd, 1, -32000, -32000, 0, 0,
                            SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_HIDEWINDOW | SWP_NOSENDCHANGING
                        )
                return True

            cb_func = WNDENUMPROC(enum_cb)
            for _ in range(5):
                user32.EnumWindows(cb_func, 0)
                time.sleep(0.02)

        _suppress_splash_windows(pid)

        import subprocess
        bridge_exe = os.path.join(os.path.dirname(__file__), 'aion_bridge.exe')
        if os.path.exists(bridge_exe):
            DETACHED_PROCESS = 0x00000008
            CREATE_NO_WINDOW = 0x08000000
            try:
                subprocess.Popen([bridge_exe, 'suppress', str(pid), '45'], creationflags=DETACHED_PROCESS | CREATE_NO_WINDOW)
            except Exception:
                pass

    print(f"SUCCESS:{pid}")
    return pid

if __name__ == '__main__':
    if hasattr(sys.stdout, 'reconfigure'):
        try:
            sys.stdout.reconfigure(encoding='utf-8')
        except Exception:
            pass
    path_arg = sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith('--') else os.environ.get('AION_CLIENT_PATH', '')
    is_headless = '--desktop' not in sys.argv
    launch(path_arg, is_headless)
