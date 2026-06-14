"""Capture system loopback + microphone via sounddevice."""

from __future__ import annotations

import platform
import queue
import threading
from typing import Callable, Optional, Tuple

import numpy as np
import sounddevice as sd

from desktop.mixer import mix_to_mono, resample_simple

TARGET_RATE = 16000
CHUNK_SECONDS = 2


def _pick_devices() -> Tuple[Optional[int], Optional[int]]:
    """Heuristic device selection per platform."""
    devices = sd.query_devices()
    system_idx: Optional[int] = None
    mic_idx: Optional[int] = None
    system = platform.system().lower()

    for i, d in enumerate(devices):
        name = str(d.get("name", "")).lower()
        max_in = int(d.get("max_input_channels", 0))
        if max_in < 1:
            continue
        if mic_idx is None and ("mic" in name or "input" in name or "built-in" in name):
            mic_idx = i
        if system == "darwin" and system_idx is None and "blackhole" in name:
            system_idx = i
        if system == "windows" and system_idx is None and ("cable" in name or "vb-audio" in name):
            system_idx = i
        if system == "linux" and system_idx is None and ("monitor" in name or "loopback" in name):
            system_idx = i

    if mic_idx is None:
        try:
            mic_idx = sd.default.device[0]
        except Exception:
            mic_idx = None

    return system_idx, mic_idx


class AudioCapture:
    def __init__(self, on_chunk: Callable[[np.ndarray], None]) -> None:
        self.on_chunk = on_chunk
        self._stop = threading.Event()
        self._thread: Optional[threading.Thread] = None
        self.system_idx, self.mic_idx = _pick_devices()

    def start(self) -> None:
        self._stop.clear()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=3)

    def _run(self) -> None:
        sys_q: queue.Queue[np.ndarray] = queue.Queue()
        mic_q: queue.Queue[np.ndarray] = queue.Queue()

        def sys_cb(indata, _frames, _time, status):
            if status:
                pass
            sys_q.put(indata.copy().reshape(-1))

        def mic_cb(indata, _frames, _time, status):
            if status:
                pass
            mic_q.put(indata.copy().reshape(-1))

        streams = []
        try:
            if self.mic_idx is not None:
                mic_stream = sd.InputStream(
                    device=self.mic_idx,
                    channels=1,
                    samplerate=TARGET_RATE,
                    blocksize=TARGET_RATE // 10,
                    callback=mic_cb,
                )
                mic_stream.start()
                streams.append(mic_stream)

            if self.system_idx is not None:
                sys_stream = sd.InputStream(
                    device=self.system_idx,
                    channels=1,
                    samplerate=TARGET_RATE,
                    blocksize=TARGET_RATE // 10,
                    callback=sys_cb,
                )
                sys_stream.start()
                streams.append(sys_stream)

            if not streams:
                print("[agent] No audio devices found. Install BlackHole (macOS) or VB-CABLE (Windows).")
                return

            buffer_sys: list[np.ndarray] = []
            buffer_mic: list[np.ndarray] = []
            samples_needed = TARGET_RATE * CHUNK_SECONDS

            buffer_leftover = np.zeros(0, dtype=np.float32)

            while not self._stop.is_set():
                while not sys_q.empty():
                    buffer_sys.append(sys_q.get())
                while not mic_q.empty():
                    buffer_mic.append(mic_q.get())

                sys_audio = np.concatenate(buffer_sys) if buffer_sys else np.zeros(0, dtype=np.float32)
                mic_audio = np.concatenate(buffer_mic) if buffer_mic else np.zeros(0, dtype=np.float32)
                buffer_sys.clear()
                buffer_mic.clear()

                if self.system_idx is None:
                    mixed = mic_audio
                elif self.mic_idx is None:
                    mixed = sys_audio
                else:
                    mixed = mix_to_mono(sys_audio, mic_audio)

                if len(buffer_leftover):
                    mixed = np.concatenate([buffer_leftover, mixed])
                buffer_leftover = np.zeros(0, dtype=np.float32)

                while len(mixed) >= samples_needed and not self._stop.is_set():
                    chunk = mixed[:samples_needed]
                    mixed = mixed[samples_needed:]
                    try:
                        self.on_chunk(chunk.astype(np.float32))
                    except Exception as exc:
                        print(f"[agent] Audio callback error: {exc}")
                        self._stop.set()
                        break

                if len(mixed):
                    buffer_leftover = mixed
        finally:
            for s in streams:
                try:
                    s.stop()
                    s.close()
                except Exception:
                    pass
