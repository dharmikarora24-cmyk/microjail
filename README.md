# MicroJail

I wanted to find out what Docker actually does, so I built a tiny version of it myself. MicroJail is a container engine written in plain Bash. It does not use Docker or any library. It only uses things that already exist inside Linux: `unshare`, `chroot`, cgroups v2 and `ip netns`.
## The idea in one minute

A container is not a magic box. It is just a normal Linux process that the kernel has been told to restrict in four ways. MicroJail does each of those four things by hand:

1. **It hides other processes.** The jail gets its own PID, hostname, IPC and mount namespaces. The first process inside sees itself as PID 1, and `ps` only shows what is running in the jail.
2. **It hides the host's files.** The jail is locked into a small BusyBox folder with `chroot`. It cannot see my `/home` or `/etc/shadow`.
3. **It limits how much the jail can use.** Memory, CPU and number of processes are capped with cgroups v2. If a program goes over its memory limit, the kernel kills it.
4. **It gives the jail its own network.** The jail has its own IP (`10.200.1.2`), connected to the host through a veth pair, and it reaches the internet through NAT.

When the jail finishes, or when you press Ctrl+C, everything that was created gets removed again, so the host is left exactly as it was.

## What you need

- Linux with cgroups v2. You can check with `stat -fc %T /sys/fs/cgroup`, which should print `cgroup2fs`.
- `sudo` access, because namespaces, cgroups and iptables need root.
- `iproute2`, `iptables`, `util-linux` and `busybox-static`.

I built and tested everything on Kali Linux (kernel 6.19) inside a VirtualBox VM.

## Setting it up

```bash
git clone <this-repo-url> microjail
cd microjail
chmod +x microjail tests/run_tests.sh

# one-time: build the small root filesystem the jail will live in
sudo apt install busybox-static
mkdir -p rootfs/{bin,proc,sys,dev,tmp,etc,root}
cp "$(command -v busybox)" rootfs/bin/
sudo rootfs/bin/busybox --install -s rootfs/bin
sudo mknod -m 666 rootfs/dev/null    c 1 3
sudo mknod -m 666 rootfs/dev/zero    c 1 5
sudo mknod -m 666 rootfs/dev/urandom c 1 9
echo 'root:x:0:0:root:/root:/bin/sh' > rootfs/etc/passwd
echo 'nameserver 8.8.8.8'           > rootfs/etc/resolv.conf
```

## Using it

```bash
sudo ./microjail run [--mem 64M] [--cpu 20] [--pids 10] [--hostname NAME] -- COMMAND
sudo ./microjail list                         # which jails are running
sudo ./microjail stats                        # live usage in a table
sudo ./microjail stats --json                 # the same data as JSON
sudo ./microjail stats --watch --out FILE     # keep updating a JSON file
sudo ./microjail clean                        # remove leftovers after a crash
./microjail help
```

The options are simple. `--mem` sets the memory limit (like `64M` or `1G`, default 256 MB). `--cpu` is a percentage from 1 to 100. `--pids` is the maximum number of processes (default 64). `--hostname` is the name the jail sees for itself.

A few things to try:

```bash
# get a shell inside a jail
sudo ./microjail run -- /bin/sh

# eat memory until the kernel steps in (you will see exit code 137)
sudo ./microjail run --mem 64M -- /bin/sh -c 'awk "BEGIN{s=\"x\"; while(1) s=s s}"; echo "exit=$?"'

# try to start 30 processes when only 10 are allowed
sudo ./microjail run --pids 10 -- /bin/sh -c 'for i in $(seq 30); do sleep 3 & done'
```

## What happens when you run it

1. The script checks your input and that you are root, and picks an ID for the jail.
2. It creates a cgroup called `microjail-ID` and writes the limits into it.
3. It builds the network: a namespace, a veth pair, IP addresses, a route, packet forwarding and the NAT rules.
4. It saves a small info file in `/run/microjail/` (command, hostname, start time, IP).
5. The jail process joins the cgroup first and only then starts the real command. I did it in this order so the limits apply from the very first instruction.
6. When the jail ends, the cleanup trap removes everything in reverse order and puts `ip_forward` back how it was. The same cleanup runs on Ctrl+C, on SIGTERM and when an output pipe is closed.

## Testing

I wrote a script that checks every claim above:

```bash
sudo ./tests/run_tests.sh
```

It runs 13 tests and takes about a minute. The network tests need internet. All 13 pass on my machine:

- Bad input (`--cpu 500`) is rejected with a clear message
- The first process in the jail is PID 1
- `ps` shows only the jail's own processes
- The jail's hostname is different from the host's
- `/home` and `/etc/shadow` are not visible from inside
- A program using more than 64 MB is killed (exit code 137)
- The kernel's `oom_kill` counter goes up
- A CPU hog is throttled at 20%
- `fork` is refused once `--pids 10` is reached
- The jail has its own IP (`10.200.1.2`)
- The jail can reach the host (`10.200.1.1`)
- The jail can reach the internet (`8.8.8.8`)
- Nothing is left behind afterwards (namespace, veth, cgroup, iptables rules, `ip_forward`)

The results are also saved to `/run/microjail/tests.json`, so they show up in `stats --json` and in the dashboard. Screenshots are in the [`docs/`](docs/) folder.

## Two bugs the tests caught

Writing the tests was worth it, because they found real problems in my own code:

- **A leak on closed pipes.** If the output was cut off (for example `microjail run ... | head -1`), the script was killed by SIGPIPE before it could clean up and left a cgroup behind. I fixed it by adding a separate trap for SIGPIPE that closes the output first and then runs the normal cleanup.
- **A CPU test that never ended.** My first CPU test used an endless loop that had to be killed from outside, and on my VM it could not be stopped at all. The test now uses a loop that stops by itself after 12 seconds.

## The dashboard

The `ui/` folder has a small web page that shows the running jails, their limits and live usage, and the test results. It only reads the JSON file the engine writes. It never starts or stops jails, so it does not need root.

## What it cannot do (yet)

I would rather be upfront about the limits:

- `chroot` is weaker than `pivot_root`. A process running as root inside a chroot can sometimes break out of it.
- There is no seccomp filter and no dropping of Linux capabilities, so the jail is not safe for running untrusted code.
- There is no image system like Docker's (no Dockerfile, layers or registry). The jail's filesystem is just one BusyBox folder.
- All jails use the same subnet (`10.200.1.0/24`). I have not tested running several networked jails at the same time.
- It needs root on the host.

## What I took away from this

Before this project, a container felt like something special. Now I know it is a normal process with a limited view of the system (namespaces) and a limited budget (cgroups). Docker is a very comfortable wrapper around exactly these pieces.
