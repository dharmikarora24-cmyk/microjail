// walls.js: the four walls in plain words. Kept free of 3D imports so the
// 2D fallback can show the same explanations.

export const WALLS_INFO = [
  { key: 'sight', name: 'Sight', tech: 'Namespaces', desc: 'Its own PID, mount, hostname, IPC and network view. It sees itself as process 1.' },
  { key: 'files', name: 'Files', tech: 'chroot', desc: 'A small folder becomes its /. Host files are out of reach.' },
  { key: 'resources', name: 'Resources', tech: 'cgroups v2', desc: 'Memory, CPU and process limits, enforced by the kernel.' },
  { key: 'network', name: 'Network', tech: 'veth + NAT', desc: 'One virtual cable to the host, NAT to reach the outside.' },
];
