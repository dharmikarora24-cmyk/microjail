// export.js: export the current state (brief N2). Download only; nothing is
// sent anywhere.

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);

/** Download the current (validated) snapshot as JSON. */
export function downloadJSON(state) {
  if (!state) return false;
  const out = {
    exported_at: new Date().toISOString(),
    host: state.host,
    jails: state.jails.map((j) => ({ id: j.id, command: j.command, hostname: j.hostname, status: j.status, uptime_sec: j.uptime_sec, host_pid: j.host_pid, ip: j.ip, limits: j.limits, usage: j.usage, events: j.events })),
    tests: state.tests,
  };
  download(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }), `microjail-state-${stamp()}.json`);
  return true;
}

/**
 * Screenshot: uses the browser's own screen-capture picker (getDisplayMedia),
 * grabs one frame and saves it as PNG. This captures exactly what is on
 * screen, 3D included, with no extra library. The browser asks for permission.
 */
export async function screenshot() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) throw new Error('This browser cannot take screenshots. Use your system screenshot key instead.');
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true });
  try {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((r) => setTimeout(r, 350)); // let the picker close and a fresh frame arrive
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    download(blob, `microjail-${stamp()}.png`);
  } finally {
    stream.getTracks().forEach((t) => t.stop());
  }
}
