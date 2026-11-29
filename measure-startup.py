"""Cold start: launch -> the window handles its first command (herdr-app do),
with the startup animation on and off. Isolated homes, the same core session."""
import json, os, re, shutil, signal, subprocess, sys, time, datetime, statistics
APP = sys.argv[1]; N = int(sys.argv[2]); OUT = sys.argv[3]
base = dict(os.environ, HC_SESSION="qt-brand-b1", HERDR_APP_NO_SOUND="1")
for k in ("HC_SOCKET", "HC_TERMINAL_ID", "HC_TERMINAL_SOCKET", "HC_SCOPE"): base.pop(k, None)
def ts(line):
    m = re.search(r"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+)Z", line)
    return datetime.datetime.fromisoformat(m.group(1)).replace(tzinfo=datetime.UTC).timestamp() if m else None
rows = []
for i in range(N):
    for mode in ("on", "off"):
        run = f"/tmp/qtb1-m{i}{mode}"
        shutil.rmtree(run, ignore_errors=True); os.makedirs(run + "/home")
        if mode == "off":
            json.dump({"startup_animation": False}, open(run + "/home/settings.json", "w"))
        env = dict(base, HERDR_APP_HOME=run + "/home", XDG_STATE_HOME=run + "/state", XDG_CONFIG_HOME=run + "/config")
        log = open(run + "/app.log", "w")
        t0 = time.time()
        p = subprocess.Popen([APP], env=env, stdout=log, stderr=subprocess.STDOUT)
        accepted = None
        while time.time() - t0 < 30:
            r = subprocess.run([APP, "do", "app.zoom_reset"], env=env, capture_output=True)
            if r.returncode == 0:
                accepted = time.time() - t0; break
            time.sleep(0.005)
        time.sleep(1.2)
        p.send_signal(signal.SIGTERM); p.wait(10); log.close()
        text = re.sub(r"\x1b\[[0-9;]*m", "", open(run + "/app.log").read())
        start = next((ts(l) for l in text.splitlines() if "startup animation: starts" in l), None)
        done = next((ts(l) for l in text.splitlines() if "startup animation: done" in l), None)
        frames = re.search(r"done, (\d+) frames", text)
        row = dict(run=i, mode=mode, accepted_ms=round(accepted * 1000) if accepted else None,
                   anim_start_ms=round((start - t0) * 1000) if start else None, anim_end_ms=round((done - t0) * 1000) if done else None,
                   frames=int(frames.group(1)) if frames else None)
        rows.append(row); print(row, flush=True)
        shutil.rmtree(run, ignore_errors=True)
json.dump(rows, open(OUT, "w"), indent=1)
for mode in ("on", "off"):
    v = [r["accepted_ms"] for r in rows if r["mode"] == mode and r["accepted_ms"]]
    print(mode, "median", statistics.median(v), "mean", round(statistics.mean(v)), "values", v)
