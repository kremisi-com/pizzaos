"""Windows adapters for pc_power. No credentials, window titles or forced shutdown."""

import ctypes as c
import json
import math
import os
import re
import subprocess
import time
import winreg
from ctypes import wintypes as wt
from pathlib import Path

import codex_idle
import runner

k = c.WinDLL("kernel32", use_last_error=True)


def bind(fn, rt, *args):
    fn.restype = rt
    fn.argtypes = args
    return fn


create = bind(k.CreateWaitableTimerW, wt.HANDLE, c.c_void_p, wt.BOOL, wt.LPCWSTR)
arm = bind(
    k.SetWaitableTimer, wt.BOOL, wt.HANDLE, c.POINTER(c.c_longlong), wt.LONG, c.c_void_p, c.c_void_p, wt.BOOL
)
cancel = bind(k.CancelWaitableTimer, wt.BOOL, wt.HANDLE)
close = bind(k.CloseHandle, wt.BOOL, wt.HANDLE)
wait = bind(k.WaitForSingleObject, wt.DWORD, wt.HANDLE, wt.DWORD)


def check():
    b = (c.c_ubyte * 128)()
    if not c.WinDLL("powrprof").GetPwrCapabilities(b) or not (b[6] and b[8] and b[64] >= 5):
        raise RuntimeError("Hibernation or S4 RTC wake unavailable")


wts = c.WinDLL("wtsapi32", use_last_error=True)
fetch = bind(
    wts.WTSQuerySessionInformationW,
    wt.BOOL,
    wt.HANDLE,
    wt.DWORD,
    c.c_int,
    c.POINTER(c.c_void_p),
    c.POINTER(wt.DWORD),
)
free = bind(wts.WTSFreeMemory, None, c.c_void_p)
awake = bind(k.SetThreadExecutionState, wt.DWORD, wt.DWORD)
session = wt.DWORD()
if not k.ProcessIdToSessionId(os.getpid(), c.byref(session)):
    raise RuntimeError("session")


def lock():
    raw = c.c_void_p()
    size = wt.DWORD()
    if not fetch(None, session.value, 25, c.byref(raw), c.byref(size)):
        return "unknown"
    try:
        if size.value < 20 or not raw.value:
            return "unknown"
        fields = (wt.DWORD * 5).from_address(raw.value)
        if fields[0] != 1 or fields[2] != session.value or fields[3] != 0:
            return "unknown"
        return {0: "locked", 1: "unlocked"}.get(fields[4], "unknown")
    finally:
        free(raw)


user = c.WinDLL("user32", use_last_error=True)
callback = c.WINFUNCTYPE(wt.BOOL, wt.HWND, wt.LPARAM)
enumerate_windows = bind(user.EnumWindows, wt.BOOL, callback, wt.LPARAM)
visible = bind(user.IsWindowVisible, wt.BOOL, wt.HWND)
lookup = bind(user.GetWindowThreadProcessId, wt.DWORD, wt.HWND, c.POINTER(wt.DWORD))
classname = bind(user.GetClassNameW, c.c_int, wt.HWND, wt.LPWSTR, c.c_int)


def windows():
    rows = []

    @callback
    def visit(hwnd, _):
        if visible(hwnd):
            pid = wt.DWORD()
            name = c.create_unicode_buffer(256)
            if not lookup(hwnd, c.byref(pid)) or not classname(hwnd, name, 256):
                return False
            rows.append((pid.value, name.value))
        return True

    if not enumerate_windows(visit, 0):
        raise RuntimeError("windows")
    return rows


SYSTEM = Path(os.environ["SystemRoot"]) / "System32"
SHELL = {
    "DummyDWMListenerWindow",
    "ApplicationFrameWindow",
    "EdgeUiInputTopWndClass",
    "ThumbnailDeviceHelperWnd",
    "Shell_SecondaryTrayWnd",
    "Shell_TrayWnd",
    "Progman",
    "WorkerW",
}


class Timer:
    def __init__(self):
        self.handle = create(None, True, None)
        if not self.handle:
            raise c.WinError(c.get_last_error())
        self.target = None

    def apply(self, target):
        if not awake(0x80000001 if target else 0x80000000):
            raise RuntimeError("execution state")
        if target is None:
            if self.target and not cancel(self.handle):
                raise RuntimeError("timer cancellation")
        elif target != self.target or wait(self.handle, 0) != 258:
            due = c.c_longlong(int(target * 10_000_000) + 116444736000000000)
            c.set_last_error(0)
            ok = arm(self.handle, c.byref(due), 0, None, None, True)
            if not ok or c.get_last_error() or wait(self.handle, 0) != 258:
                raise RuntimeError("timer")
        self.target = target

    def verified(self, target):
        check()
        output = subprocess.check_output(
            [SYSTEM / "powercfg.exe", "/query", "SCHEME_CURRENT", "SUB_SLEEP", "RTCWAKE"],
            timeout=5,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
        return (
            self.target == target
            and target > time.time() + 60
            and wait(self.handle, 0) == 258
            and re.findall(rb"0x[0-9a-fA-F]+", output) == [b"0x00000001"] * 2
        )

    def close(self):
        cancel(self.handle)
        close(self.handle)
        awake(0x80000000)


def italian_clock():
    with winreg.OpenKey(
        winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\TimeZoneInformation"
    ) as key:
        return (
            winreg.QueryValueEx(key, "TimeZoneKeyName")[0] == "W. Europe Standard Time"
            and not winreg.QueryValueEx(key, "DynamicDaylightTimeDisabled")[0]
        )


def idle_seconds():
    info = (wt.DWORD * 2)(8, 0)
    if not user.GetLastInputInfo(c.byref(info)):
        raise RuntimeError("input")
    elapsed = (k.GetTickCount() - info[1]) & 0xFFFFFFFF
    if elapsed > 0x7FFFFFFF:
        raise RuntimeError("input time")
    return elapsed / 1000


def processes():
    # Only identities, executable paths and process categories leave PowerShell.
    return json.loads(
        runner.windows(r"""
    $root = (Get-AppxPackage OpenAI.Codex).InstallLocation
    $apps = @("$root\app\ChatGPT.exe","$root\app\Codex.exe")
    $session = (Get-Process -Id $PID).SessionId
    $all = Get-CimInstance Win32_Process
    $desktop = @($all | Where-Object { $root -and $_.ExecutablePath -in $apps })
    $workers = @($all | Where-Object { $_.Name -eq 'codex.exe' -and $_.ProcessId -notin $desktop.ProcessId })
    $servers = @($workers | Where-Object {
      $_.ParentProcessId -in $desktop.ProcessId -and $_.ExecutablePath -eq "$root\app\resources\codex.exe" -and
      $_.CommandLine -match '\s(app-server|exec-server)(\s|$)'
    })
    $busy = @($all | Where-Object { $_.Name -in @('TiWorker.exe','SetupHost.exe','TrustedInstaller.exe') })
    @{
      desktop=@($desktop | ForEach-Object { $_.ProcessId })
      boot=(Get-CimInstance Win32_OperatingSystem).LastBootUpTime.ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ss")
      shell=@(($all | Where-Object { $_.ExecutablePath -eq "$env:SystemRoot\explorer.exe" }).ProcessId)
      input=@(($all | Where-Object { $_.ExecutablePath -like "$env:SystemRoot\SystemApps\*\TextInputHost.exe" }).ProcessId)
      foreign=@($all | Where-Object { $_.SessionId -ne 0 -and $_.SessionId -ne $session -and $_.Name -eq 'winlogon.exe' }).Count
      uncertain=($workers.Count -ne $servers.Count -or ($desktop.Count -gt 0 -and $servers.Count -eq 0))
      busy=$busy.Count
    } | ConvertTo-Json -Compress
    """)
    )


def personal_window(info):
    for pid, name in windows():
        if pid == os.getpid() or pid in info["desktop"]:
            continue
        if pid in info["shell"] and name in SHELL:
            continue
        if pid in info["input"] and name == "Windows.UI.Core.CoreWindow":
            continue
        return True
    return False


def blocker(minutes):
    if lock() == "unknown" or not italian_clock():
        return "unknown"
    if idle_seconds() < minutes * 60:
        return "input"
    info = processes()
    if info["foreign"] or info["busy"]:
        return "work"
    if personal_window(info):
        return "windows"
    if info["uncertain"] or (
        info["desktop"]
        and not codex_idle.inactive(Path.home() / ".codex" / "sessions", info["boot"].encode("ascii"))
    ):
        return "codex"
    if any((runner.HOME / ("pending." + ext)).exists() for ext in ("json", "tmp", "invalid")):
        return "work"
    if idle_seconds() < minutes * 60:
        return "input"
    return None


def warning(seconds, cancelled):
    import tkinter as tk

    try:
        countdown(tk, seconds, cancelled)
    except tk.TclError as error:
        raise RuntimeError("warning unavailable") from error


def countdown(tk, seconds, cancelled):
    root = tk.Tk()
    try:
        root.title("PizzaOS")
        root.attributes("-topmost", True)
        root.protocol("WM_DELETE_WINDOW", cancelled.set)
        root.bind("<Escape>", lambda _: cancelled.set())
        label = tk.Label(root, font=("Segoe UI", 14), padx=32, pady=20)
        label.pack()
        tk.Button(root, text="Annulla", command=cancelled.set, font=("Segoe UI", 12), width=18).pack(
            pady=(0, 20)
        )
        end = time.monotonic() + seconds
        while not cancelled.is_set():
            left = end - time.monotonic()
            if left <= 0:
                root.update()
                return
            label.config(text=f"Ibernazione tra {math.ceil(left)} secondi")
            root.update()
            time.sleep(0.1)
    finally:
        root.destroy()


def hibernate():
    subprocess.run([SYSTEM / "shutdown.exe", "/h"], check=True, creationflags=subprocess.CREATE_NO_WINDOW)
