"""Builds the Daily Focus demo video.

Drives the real popup (dev/video/stage.html) in headless Chrome, captures frames,
mixes the voiceover with a generated music bed, and encodes an MP4.

  python dev/video/build.py <work_dir> <output.mp4>

<work_dir> must contain voice/<scene id>.wav for every scene in scenes.json.
"""
import asyncio, base64, json, os, subprocess, sys, time, urllib.request, wave
import numpy as np
import websockets
import imageio_ffmpeg

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))  # the plugin folder
WORK = os.path.abspath(sys.argv[1])
OUT = os.path.abspath(sys.argv[2])
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
HTTP_PORT, CDP_PORT = 8766, 9333
SR = 44100
SCENES = json.load(open(os.path.join(HERE, "scenes.json"), encoding="utf-8"))


def read_wav(path):
    with wave.open(path) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1 and w.getsampwidth() == 2
        return np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768


VOICE = {s["id"]: read_wav(os.path.join(WORK, "voice", s["id"] + ".wav")) for s in SCENES}


def write_durations():
    dur = {k: round(len(v) / SR, 2) for k, v in VOICE.items()}
    with open(os.path.join(HERE, "durations.js"), "w", encoding="utf-8") as f:
        f.write("window.DUR = " + json.dumps(dur) + ";\n")
    return dur


# ---------------------------------------------------------------- capture
async def capture():
    frames_dir = os.path.join(WORK, "frames")
    os.makedirs(frames_dir, exist_ok=True)
    for f in os.listdir(frames_dir):
        os.remove(os.path.join(frames_dir, f))

    for _ in range(50):
        try:
            tabs = json.load(urllib.request.urlopen(f"http://127.0.0.1:{CDP_PORT}/json"))
            page = next(t for t in tabs if t["type"] == "page")
            break
        except Exception:
            await asyncio.sleep(0.2)
    frames, pending, next_id = [], {}, [0]

    async with websockets.connect(page["webSocketDebuggerUrl"], max_size=None) as ws:
        async def send(method, **params):
            next_id[0] += 1
            fut = asyncio.get_event_loop().create_future()
            pending[next_id[0]] = fut
            await ws.send(json.dumps({"id": next_id[0], "method": method, "params": params}))
            return await fut

        async def reader():
            async for raw in ws:
                msg = json.loads(raw)
                if "id" in msg:
                    pending.pop(msg["id"]).set_result(msg.get("result", msg))
                elif msg.get("method") == "Page.screencastFrame":
                    p = msg["params"]
                    name = os.path.join(frames_dir, f"f{len(frames):05d}.jpg")
                    with open(name, "wb") as f:
                        f.write(base64.b64decode(p["data"]))
                    frames.append((p["metadata"]["timestamp"], name))
                    next_id[0] += 1
                    await ws.send(json.dumps({"id": next_id[0], "method": "Page.screencastFrameAck", "params": {"sessionId": p["sessionId"]}}))
                    pending[next_id[0]] = asyncio.get_event_loop().create_future()

        task = asyncio.create_task(reader())

        async def js(expr):
            r = await send("Runtime.evaluate", expression=expr, awaitPromise=True, returnByValue=True)
            return r["result"].get("value")

        await send("Page.enable")
        await send("Emulation.setDeviceMetricsOverride", width=1280, height=720, deviceScaleFactor=0, mobile=False)
        await send("Emulation.setEmulatedMedia", features=[{"name": "prefers-color-scheme", "value": "dark"}])
        await send("Emulation.setFocusEmulationEnabled", enabled=True)
        await send("Page.navigate", url=f"http://127.0.0.1:{HTTP_PORT}/dev/video/stage.html")
        await asyncio.sleep(1.5)
        await send("Page.startScreencast", format="jpeg", quality=92, maxWidth=1920, maxHeight=1080, everyNthFrame=1)
        await js("startDemo()")
        t_begin = time.time()
        while not await js("window.__done"):
            if time.time() - t_begin > 240:
                raise RuntimeError("demo did not finish")
            await asyncio.sleep(0.25)
        await asyncio.sleep(0.3)
        info = json.loads(await js("JSON.stringify({marks: __marks, t0: __t0wall / 1000, total: __total})"))
        await send("Page.stopScreencast")
        task.cancel()
    return frames, info


def run_capture():
    server = subprocess.Popen([sys.executable, "-m", "http.server", str(HTTP_PORT), "--bind", "127.0.0.1"], cwd=ROOT,
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    chrome = subprocess.Popen([CHROME, "--headless=new", f"--remote-debugging-port={CDP_PORT}",
                               "--user-data-dir=" + os.path.join(WORK, "chrome-profile"), "--no-first-run",
                               "--hide-scrollbars", "--window-size=1280,720", "--force-device-scale-factor=1.5", "about:blank"],
                              stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        return asyncio.run(capture())
    finally:
        chrome.terminate()
        server.terminate()


# ---------------------------------------------------------------- music
def music(total):
    n = int((total + 0.5) * SR)
    t = np.arange(n) / SR
    bpm = 108
    beat = 60 / bpm
    out = np.zeros((n, 2), dtype=np.float32)
    hz = lambda m: 440 * 2 ** ((m - 69) / 12)
    chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 64]]  # Am7 Fmaj7 Cmaj7 G6
    bar = beat * 4
    drums_from = bar * 2  # pad only at the start, groove enters after

    def add(sig, start, pan=0.5):
        i = int(start * SR)
        if i >= n:
            return
        sig = sig[: n - i]
        out[i:i + len(sig), 0] += sig * (1 - pan)
        out[i:i + len(sig), 1] += sig * pan

    nbars = int(np.ceil((total + 0.5) / bar))
    for b in range(nbars):
        ch = chords[b % 4]
        t0 = b * bar
        # pad
        ln = int((bar + 0.6) * SR)
        tt = np.arange(ln) / SR
        env = np.minimum(1, tt / 0.5) * np.minimum(1, (tt[-1] - tt) / 0.6)
        pad = sum(np.sin(2 * np.pi * hz(m) * tt * d) for m in ch for d in (0.997, 1.003)) / 8
        pad += 0.3 * sum(np.sin(2 * np.pi * hz(m + 12) * tt) for m in ch) / 4
        add(0.20 * pad * env, t0)
        if t0 < drums_from:
            continue
        # bass (8th notes)
        for k in range(8):
            ln = int(beat / 2 * SR)
            tt = np.arange(ln) / SR
            f = hz(ch[0] - 24)
            s = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(2 * np.pi * 2 * f * tt)) * np.exp(-tt * 7)
            add(0.30 * s, t0 + k * beat / 2)
        # arp (16th notes)
        order = [0, 1, 2, 3, 2, 1, 2, 3]
        for k in range(16):
            ln = int(0.35 * SR)
            tt = np.arange(ln) / SR
            f = hz(ch[order[k % 8]] + 12)
            s = (np.sin(2 * np.pi * f * tt) + 0.5 * np.sin(2 * np.pi * 2 * f * tt) + 0.25 * np.sin(2 * np.pi * 3 * f * tt)) * np.exp(-tt * 14)
            add(0.10 * s, t0 + k * beat / 4, pan=0.3 if k % 2 else 0.7)
        # kick + hat
        for k in range(4):
            ln = int(0.28 * SR)
            tt = np.arange(ln) / SR
            ph = 2 * np.pi * (45 * tt + (110 / 28) * (1 - np.exp(-28 * tt)))
            add(0.55 * np.sin(ph) * np.exp(-tt * 13), t0 + k * beat)
            ln = int(0.06 * SR)
            noise = np.random.default_rng(b * 4 + k).standard_normal(ln).astype(np.float32)
            noise = np.diff(noise, prepend=0)  # crude high-pass
            add(0.05 * noise * np.exp(-np.arange(ln) / SR * 70), t0 + k * beat + beat / 2, pan=0.6)

    fade = np.minimum(1, t / 0.8) * np.minimum(1, np.maximum(0, (total + 0.3 - t)) / 2.5)
    return out * fade[:, None]


def smooth(x, win):
    """Moving average (fast, via cumulative sum)."""
    c = np.cumsum(np.concatenate([np.zeros(win // 2 + 1), x, np.zeros(win - win // 2)]).astype(np.float64))
    return ((c[win:win + len(x)] - c[:len(x)]) / win).astype(np.float32)


def mix(info):
    total = info["total"]
    n = int((total + 0.5) * SR)
    voice = np.zeros(n, dtype=np.float32)
    for m in info["marks"]:
        v = VOICE[m["id"]]
        i = int((m["t"] + 0.35) * SR)
        v = v[: max(0, n - i)]
        voice[i:i + len(v)] += v
    voice *= 0.9 / max(1e-6, np.abs(voice).max())
    # duck the music under the voice
    win = int(0.25 * SR)
    env = smooth(np.abs(voice), win)
    duck = 1 - 0.6 * np.clip(env / 0.06, 0, 1)
    duck = smooth(duck, win)
    m = music(total)[:n]
    m *= 0.5 / max(1e-6, np.abs(m).max())
    stereo = m * duck[:, None] + voice[:, None]
    stereo *= 0.95 / max(1.0, np.abs(stereo).max())
    path = os.path.join(WORK, "audio.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((stereo * 32767).astype(np.int16).tobytes())
    return path


# ---------------------------------------------------------------- encode
def encode(frames, info, audio):
    t0, total = info["t0"], info["total"]
    before = [f for f in frames if f[0] <= t0]
    seq = ([before[-1]] if before else []) + [f for f in frames if t0 < f[0] < t0 + total]
    lst = os.path.join(WORK, "frames.txt")
    with open(lst, "w", encoding="utf-8") as f:
        for i, (ts, name) in enumerate(seq):
            start = max(ts, t0)
            end = seq[i + 1][0] if i + 1 < len(seq) else t0 + total
            f.write(f"file '{name.replace(os.sep, '/')}'\nduration {max(0.001, end - start):.4f}\n")
        f.write(f"file '{seq[-1][1].replace(os.sep, '/')}'\n")
    cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-f", "concat", "-safe", "0", "-i", lst, "-i", audio,
           "-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
           "-c:a", "aac", "-b:a", "192k", "-t", f"{total:.2f}", "-movflags", "+faststart", OUT]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        print(r.stderr[-3000:])
        sys.exit(1)
    return len(seq)


if __name__ == "__main__":
    dur = write_durations()
    print("voice seconds:", dur, "sum", round(sum(dur.values()), 1))
    if "--reuse" in sys.argv:  # re-mix and re-encode the last capture
        info = json.load(open(os.path.join(WORK, "info.json")))
        frames = [tuple(f) for f in json.load(open(os.path.join(WORK, "frames.json")))]
    else:
        frames, info = run_capture()
        json.dump(info, open(os.path.join(WORK, "info.json"), "w"), indent=1)
        json.dump(frames, open(os.path.join(WORK, "frames.json"), "w"))
    print("captured frames:", len(frames), "length:", round(info["total"], 1), "s")
    audio = mix(info)
    used = encode(frames, info, audio)
    print("encoded", used, "frames ->", OUT, round(os.path.getsize(OUT) / 1e6, 1), "MB")
