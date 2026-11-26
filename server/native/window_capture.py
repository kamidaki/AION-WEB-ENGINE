import ctypes
import sys
import io
import struct
from ctypes import wintypes
from PIL import Image

user32 = ctypes.windll.user32
gdi32 = ctypes.windll.gdi32
kernel32 = ctypes.windll.kernel32

kernel32.OpenFileMappingA.restype = wintypes.HANDLE
kernel32.OpenFileMappingA.argtypes = [wintypes.DWORD, wintypes.BOOL, ctypes.c_char_p]

kernel32.MapViewOfFile.restype = ctypes.c_void_p
kernel32.MapViewOfFile.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.DWORD, wintypes.DWORD, ctypes.c_size_t]

kernel32.UnmapViewOfFile.restype = wintypes.BOOL
kernel32.UnmapViewOfFile.argtypes = [ctypes.c_void_p]

kernel32.CloseHandle.restype = wintypes.BOOL
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]

user32.OpenDesktopW.restype = wintypes.HANDLE
user32.OpenDesktopW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]

user32.CloseDesktop.restype = wintypes.BOOL
user32.CloseDesktop.argtypes = [wintypes.HANDLE]

user32.OpenWindowStationW.restype = wintypes.HANDLE
user32.OpenWindowStationW.argtypes = [wintypes.LPCWSTR, wintypes.BOOL, wintypes.DWORD]

user32.CloseWindowStation.restype = wintypes.BOOL
user32.CloseWindowStation.argtypes = [wintypes.HANDLE]

FILE_MAP_READ = 0x0004

class RECT(ctypes.Structure):
    _fields_ = [
        ('left', ctypes.c_long),
        ('top', ctypes.c_long),
        ('right', ctypes.c_long),
        ('bottom', ctypes.c_long)
    ]

WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
DESKTOPENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.LPCWSTR, wintypes.LPARAM)

IGNORED_PROCESS_NAMES = {
    'chrome.exe', 'msedge.exe', 'firefox.exe', 'brave.exe', 'opera.exe',
    'electron.exe', 'code.exe', 'node.exe', 'powershell.exe', 'cmd.exe',
    'python.exe', 'explorer.exe', 'windowsterminal.exe', 'antigravity.exe',
    'chromium.exe', 'vivaldi.exe', 'arc.exe', 'cursor.exe'
}

def capture_from_shared_memory(target_pid=0):
    """
    Attempts to read live DirectX/DXVK backbuffer directly from version.dll shared memory.
    Header format:
      uint32 magic (0x41494F4E)
      uint32 width
      uint32 height
      uint32 stride
      uint32 format (1 = BGRA)
      uint32 frameSeq
      uint64 timestamp
      uint32 dataSize
    """
    resolved_pid = target_pid
    if resolved_pid == 0:
        hwnd = find_aion_window(0)
        if hwnd:
            p = wintypes.DWORD()
            user32.GetWindowThreadProcessId(hwnd, ctypes.byref(p))
            resolved_pid = p.value

    h_map = None
    if resolved_pid:
        h_map = kernel32.OpenFileMappingA(FILE_MAP_READ, False, f"Local\\AionFrameBuffer_{resolved_pid}".encode('ascii'))
    if not h_map and target_pid == 0:
        h_map = kernel32.OpenFileMappingA(FILE_MAP_READ, False, b"Local\\AionFrameBuffer")
    if not h_map:
        return None

    try:
        p_view = kernel32.MapViewOfFile(h_map, FILE_MAP_READ, 0, 0, 36)
        if not p_view:
            return None

        try:
            raw_hdr = (ctypes.c_char * 36).from_address(p_view)
            magic, width, height, stride, fmt, frame_seq, timestamp, data_size = struct.unpack('<IIIIIIQI', raw_hdr)

            if magic != 0x41494F4E or width == 0 or height == 0 or data_size == 0:
                return None

            # Map the full buffer
            total_size = 36 + data_size
            kernel32.UnmapViewOfFile(p_view)
            p_view = kernel32.MapViewOfFile(h_map, FILE_MAP_READ, 0, 0, total_size)
            if not p_view:
                return None

            pixel_addr = p_view + 36
            pixel_data = (ctypes.c_char * data_size).from_address(pixel_addr)
            buf = bytearray(pixel_data)

            # Convert BGRA to RGB Image
            img = Image.frombuffer('RGBA', (width, height), buf, 'raw', 'BGRA', stride, 1).convert('RGB')
            out = io.BytesIO()
            img.save(out, format='JPEG', quality=85)
            return out.getvalue()
        finally:
            if p_view:
                kernel32.UnmapViewOfFile(p_view)
    finally:
        kernel32.CloseHandle(h_map)

    return None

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

def find_aion_window(target_pid=0):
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
        return matched_hwnd[0]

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
        return matched_hwnd[0]

    return 0

def capture_window_gdi(target_pid=0):
    hwnd = find_aion_window(target_pid)
    if not hwnd:
        return None

    rect = RECT()
    user32.GetClientRect(hwnd, ctypes.byref(rect))
    width = rect.right - rect.left
    height = rect.bottom - rect.top

    if width <= 0 or height <= 0:
        return None

    hwnd_dc = user32.GetDC(hwnd)
    mem_dc = gdi32.CreateCompatibleDC(hwnd_dc)
    bitmap = gdi32.CreateCompatibleBitmap(hwnd_dc, width, height)
    old_bmp = gdi32.SelectObject(mem_dc, bitmap)

    printed = user32.PrintWindow(hwnd, mem_dc, 2)
    if not printed:
        printed = user32.PrintWindow(hwnd, mem_dc, 1)
    if not printed:
        gdi32.BitBlt(mem_dc, 0, 0, width, height, hwnd_dc, 0, 0, 0x00CC0020)

    bmi = bytearray(40)
    bmi[0:4] = (40).to_bytes(4, 'little')
    bmi[4:8] = width.to_bytes(4, 'little', signed=True)
    bmi[8:12] = (-height).to_bytes(4, 'little', signed=True)
    bmi[12:14] = (1).to_bytes(2, 'little')
    bmi[14:16] = (32).to_bytes(2, 'little')

    buffer = bytearray(width * height * 4)
    gdi32.GetDIBits(mem_dc, bitmap, 0, height, (ctypes.c_char * len(buffer)).from_buffer(buffer), ctypes.byref(ctypes.c_char.from_buffer(bmi)), 0)

    gdi32.SelectObject(mem_dc, old_bmp)
    gdi32.DeleteObject(bitmap)
    gdi32.DeleteDC(mem_dc)
    user32.ReleaseDC(hwnd, hwnd_dc)

    img = Image.frombuffer('RGBA', (width, height), buffer, 'raw', 'BGRA', 0, 1).convert('RGB')
    extrema = img.getextrema()
    if extrema[0][1] <= 5 and extrema[1][1] <= 5 and extrema[2][1] <= 5:
        return None

    out = io.BytesIO()
    img.save(out, format='JPEG', quality=85)
    return out.getvalue()

def capture_window(target_pid=0):
    # 1. Primary: Direct GPU backbuffer shared memory from version.dll
    frame = capture_from_shared_memory(target_pid)
    if frame:
        return frame

    # 2. Secondary: Robust GDI capture across desktops
    return capture_window_gdi(target_pid)

import time

def stream_frames(fps=120, target_pid=0):
    interval = 1.0 / max(1, fps)
    while True:
        t_start = time.time()
        try:
            data = capture_window(target_pid)
            if data and len(data) > 0:
                header = struct.pack('>I', len(data))
                sys.stdout.buffer.write(header + data)
                sys.stdout.buffer.flush()
        except (BrokenPipeError, IOError):
            break
        except Exception:
            pass
        elapsed = time.time() - t_start
        sleep_time = interval - elapsed
        if sleep_time > 0:
            time.sleep(sleep_time)

if __name__ == '__main__':
    target_fps = 120
    target_pid = 0
    for arg in sys.argv:
        if arg.startswith('--fps='):
            try:
                target_fps = int(arg.split('=')[1])
            except ValueError:
                pass
        elif arg.startswith('--pid='):
            try:
                target_pid = int(arg.split('=')[1])
            except ValueError:
                pass

    if '--daemon' in sys.argv or '--stream' in sys.argv:
        stream_frames(target_fps, target_pid)
    else:
        data = capture_window(target_pid)
        if data:
            sys.stdout.buffer.write(data)
        else:
            sys.exit(1)
