# Realtime machine status

The Worker accepts events at `POST /api/machine-status` and broadcasts them to WebSocket clients connected through `GET /api/ws`. The POST requires the shared secret in the `x-hotaisle-auth` header.

Use `bm` for bare metal or `vm` for a virtual machine. Both support `reserved` and `deleted`. VM events require a positive integer `gpuCount`.

```json
{ "type": "bm", "status": "deleted" }
```

```json
{ "type": "vm", "gpuCount": 4, "status": "reserved" }
```

## Local probe

Start [development or preview](development.md) and run the probe in another terminal. It defaults to `https://localhost:4174/api/machine-status` and the local secret `dev-secret`.

```bash
bun run machine-status:local
bun run machine-status:local bm reserved
bun run machine-status:local vm reserved 4
```

To override the local secret or endpoint:

```bash
HOTAISLE_WEBSITE_SECRET=your-local-secret \
HOTAISLE_MACHINE_STATUS_URL=https://localhost:4174/api/machine-status \
bun run machine-status:local vm deleted 8
```

## Production probe

**This sends live events to connected visitors.** Use the local probe for development. For a production check, supply `HOTAISLE_WEBSITE_SECRET` through the environment.

The probe opens `wss://hotaisle.xyz/api/ws`, posts to `https://hotaisle.xyz/api/machine-status` and waits for matching broadcasts. With no arguments, it checks both `reserved` and `deleted` for bare metal.

```bash
bun run machine-status:production
```

Send one event or use `all` to check both statuses for a VM:

```bash
bun run machine-status:production bm reserved
bun run machine-status:production vm deleted 8
bun run machine-status:production vm all 8
```

To change the default 10-second timeout:

```bash
HOTAISLE_MACHINE_STATUS_TIMEOUT_MS=15000 bun run machine-status:production
```
