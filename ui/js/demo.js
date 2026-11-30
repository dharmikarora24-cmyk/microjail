// demo.js: demo mode (brief N3). A backup for the live viva if the engine
// fails. It produces raw state.json-shaped objects with the same 45-second
// scenario as tools/fake-engine.sh, and they go through exactly the same
// validation and diff pipeline as live data. The UI always labels it "Demo data".

const MB = 1048576;
const LIMITS = { memory_bytes: 268435456, cpu_percent: 50, pids: 64 };
const iso = (ms) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');
const jit = (n) => Math.floor(Math.random() * n);

function jail(id, command, hostname, status, startMs, uptime, hostPid, ip, mem, peak, cpu, pids, oom, thr, thrUs, pmax) {
  return {
    id, command, hostname, status, started_at: iso(startMs), uptime_sec: uptime, host_pid: hostPid, ip,
    limits: { ...LIMITS },
    usage: { memory_bytes: mem, memory_peak_bytes: peak, cpu_percent: Math.round(cpu * 10) / 10, pids },
    events: { oom_kill: oom, cpu_nr_throttled: thr, cpu_throttled_usec: thrUs, pids_max_hits: pmax },
  };
}

export function createDemo() {
  const t0 = Date.now();
  return {
    next() {
      const now = Date.now();
      const t = Math.floor((now - t0) / 1000);
      const jails = [];

      // memhog: climbs to 256 MB in about 30 s, is OOM-killed, then returns with a new id
      const cycle = Math.floor(t / 45), ct = t % 45;
      const id = 'mj-' + ((0xa1f3 + cycle * 0x13b) & 0xffff).toString(16).padStart(4, '0');
      const start = t0 + cycle * 45000;
      if (ct < 30) {
        const base = 12 * MB + Math.floor((ct * 244 * MB) / 30);
        jails.push(jail(id, '/usr/bin/stress-ng --vm 1 --vm-bytes 400M --vm-keep', 'memhog', 'running', start, ct, 41800 + cycle,
          '10.200.1.2', base + jit(900000), base + 900000, 30 + jit(15), 1, 0, 0, 0, 0));
      } else {
        jails.push(jail(id, '/usr/bin/stress-ng --vm 1 --vm-bytes 400M --vm-keep', 'memhog', 'killed', start, 30, 41800 + cycle,
          '10.200.1.2', 0, LIMITS.memory_bytes, 0, 0, 1, 0, 0, 0));
      }

      // cpuhog: pinned at the CPU limit, throttle counters rising
      jails.push(jail('mj-9c2e', "/usr/bin/python3 -c 'while True: pass'", 'cpuhog', 'running', t0 - 300000, t + 300, 41120,
        '10.200.1.3', 9 * MB + jit(500000), 10 * MB, 47 + jit(30) / 10, 1, 0, 3000 + t * 10, 150000000 + t * 500000 + jit(9000), 0));

      // forkflood: joins at 8 s and fills all 64 PID slots
      if (t >= 8) {
        const ft = t - 8;
        const fp = Math.min(LIMITS.pids, 2 + ft * 6);
        const hits = fp === LIMITS.pids ? Math.max(0, (ft - 10) * 37 + jit(10)) : 0;
        jails.push(jail('mj-b710', '/bin/sh /tests/fork_flood.sh', 'forkflood', 'running', t0 + 8000, ft, 42011, '10.200.1.4',
          Math.floor((fp * 3 * MB) / 2), Math.floor((fp * 3 * MB) / 2) + MB, 48 + jit(20) / 10, fp, 0, ft * 4, ft * 200000, hits));
      }

      // shell: idle, networking off
      jails.push(jail('mj-e5c3', '/bin/sh', 'shell', 'running', t0 - 1800000, t + 1800, 39904, '', 2 * MB + jit(200000),
        3.5 * MB, jit(6) / 10, 1 + jit(2), 0, 0, 0, 0));

      // oneshot: exited; the command contains angle brackets on purpose
      jails.push(jail('mj-71aa', `/bin/sh -c 'echo "<b>hi</b>" > /tmp/out'`, 'oneshot', 'exited', t0 - 60000, 1, 39650,
        '10.200.1.6', 0, 1.2 * MB, 0, 0, 0, 0, 0, 0));

      return {
        schema_version: 1,
        generated_at: iso(now),
        host: { hostname: 'kali', kernel: '6.19.0-kali1-amd64', cgroup: 'v2' },
        jails,
        tests: [
          { name: 'PID namespace: jail sees itself as PID 1', result: 'PASS' },
          { name: 'chroot: host files are not visible', result: 'PASS' },
          { name: 'UTS namespace: jail has its own hostname', result: 'PASS' },
          { name: 'Memory limit: kernel OOM-kills at 256 MB', result: 'PASS' },
          { name: 'CPU limit: throttled at 50% of one core', result: t >= 20 ? 'PASS' : 'PENDING' },
          { name: 'PID limit: new processes blocked at 64', result: t >= 19 ? 'PASS' : 'PENDING' },
          { name: 'Network: veth + NAT reaches the outside', result: 'PENDING' },
          { name: 'Cleanup: cgroup, veth and mounts removed', result: 'PENDING' },
        ],
      };
    },
  };
}
