// architecture.js: "How it works" (brief S2). The six stages of a jail's
// life, told by scrolling: one cell builds itself wall by wall. On the 2D
// tier or with reduced motion it becomes a plain numbered list.

import { el } from '../dom.js';
import { reducedMotion, onFrame } from '../motion.js';

const STEPS = [
  { title: 'You run a command', text: 'sudo ./microjail run -- /bin/sh. MicroJail, a Bash script running as root, starts building a jail around that program.' },
  { title: 'cgroup: the Resources wall', text: 'It creates a cgroup and writes the limits into it: 256 MB of memory, 50% of one CPU core, 64 processes. From now on the kernel enforces them.' },
  { title: 'veth + NAT: the Network wall', text: 'It creates a pair of virtual network cards joined like a cable. One end stays on the host, the other goes into the jail. NAT lets the jail reach the outside through the host.' },
  { title: 'Namespaces and chroot: Sight and Files', text: 'The program gets its own PID, mount, hostname, IPC and network namespaces, so it sees only itself. chroot turns a small folder into its /, so host files are out of reach.' },
  { title: 'The program runs', text: 'Inside four walls it believes it is process 1 on its own machine. If it uses too much memory, too much CPU or too many processes, the kernel steps in.' },
  { title: 'Cleanup', text: 'When the program exits or is killed, MicroJail removes the cgroup, the veth pair and the mounts. Nothing is left behind on the host.' },
];

export function mountArchitecture(ctx, main) {
  const isStatic = !ctx.stage || reducedMotion();
  const items = STEPS.map((s) => el('li', { class: 'arch-step' }, el('h3', { text: s.title }), el('p', { text: s.text })));
  const view = el('div', { class: 'view', 'aria-hidden': 'true' });
  const bar = el('i');
  const sticky = el('div', { class: 'arch-sticky wrap' }, el('ol', { class: 'arch-steps' }, items), isStatic ? null : el('div', { class: 'view-box' }, view), isStatic ? null : el('div', { class: 'arch-progress', 'aria-hidden': 'true' }, bar));
  const track = el('div', { class: 'arch-track' }, sticky);
  const intro = el('div', { class: 'wrap arch-intro' },
    el('h1', { text: 'How MicroJail builds a jail' }),
    el('p', { text: isStatic ? 'Six stages, from the command you type to the cleanup at the end.' : 'Scroll to watch the six stages, from the command you type to the cleanup at the end. Each stage adds one of the four walls.' }));
  const root = el('div', { class: `arch${isStatic ? ' static' : ''}` }, intro, track);
  main.append(root);

  let scene = null;
  let stop = null;
  let destroyed = false;
  let lastStep = -1;

  if (!isStatic) {
    import('../three/arch.js').then(({ createArchScene }) => {
      if (destroyed) return;
      scene = createArchScene(ctx.stage, view);
    }).catch((err) => console.warn('[arch] scene failed', err));

    stop = onFrame(() => {
      const r = track.getBoundingClientRect();
      const header = document.querySelector('.header');
      const total = r.height - (window.innerHeight - (header ? header.offsetHeight : 64));
      const p = Math.min(1, Math.max(0, -r.top / Math.max(1, total)));
      if (scene) scene.setProgress(p);
      bar.style.setProperty('width', `${(p * 100).toFixed(2)}%`);
      const step = Math.min(STEPS.length - 1, Math.floor(p * STEPS.length));
      if (step !== lastStep) {
        lastStep = step;
        items.forEach((li, i) => { li.classList.toggle('active', i === step); li.classList.toggle('done', i < step); });
      }
    });
  }

  return {
    title: 'How it works',
    destroy() {
      destroyed = true;
      if (stop) stop();
      if (scene) scene.remove();
    },
  };
}

