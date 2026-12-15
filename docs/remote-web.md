# Remote web: the site from a phone

Open the garmin-web site from the owner's phone outside home, through the same
Cloudflare Tunnel + Access setup as the [remote MCP](remote-mcp.md), while the data
stays in DuckDB on the home machine. Issue #1685.

This repository is public. The real hostname, Access team, AUD tag and account
identifiers live only in `~/.config/garmin-remote/` on the home machine. Report a
weakness through a **private security advisory**, not a public issue.

## Architecture

```
phone browser
  └─ HTTPS → Cloudflare Access (browser login)  ← owner-only policy, its own application
       └─ Cloudflare Tunnel (the same cloudflared service as the remote MCP)
            └─ 127.0.0.1:8767 → garmin-web-remote (systemd --user)
                 └─ garmin-web app (read-only GET) → home DuckDB

127.0.0.1:8765 → garmin-web (local, no auth) — unchanged, used from the PC
```

- A **separate instance**: the local `garmin-web` keeps working without Cloudflare,
  and the remote one has its own kill switch.
- Its **own Access application** (own hostname, own AUD, own session length): a token
  issued for the remote MCP is refused here, and the other way round.
- **The home machine must be on.** There is no copy of the data in the cloud.

## Fail-closed layers (`garmin_web/remote.py`)

1. Loopback-only bind; a non-loopback bind refuses to start.
2. Every request must carry `Cf-Access-Jwt-Assertion`, verified at the origin
   (`garmin_mcp/access_auth.py`, shared with the remote MCP): Access team signing
   keys, the web application's `aud`, the team issuer, `exp`. No token → 401.
   Cloudflare adds the header for browser sessions too.
3. `Host` must be the web public hostname (DNS-rebinding protection) → otherwise 400.
4. Missing configuration (including `GARMIN_DATA_DIR`) refuses to start.

The app itself serves only read-only `GET` endpoints, so there is no tool scope to
restrict. When the Access session expires, the SPA reloads once into the Access
login (`frontend/src/lib/accessSession.ts`); on loopback hosts it never reloads.

## Setup (home machine)

1. Cloudflare (dashboard; no new domain needed, a subdomain of the zone the remote
   MCP already uses is enough):
   - On the existing tunnel, add a public hostname → `http://127.0.0.1:8767`.
   - Create an Access self-hosted application on that hostname: browser login
     (one-time PIN or an existing IdP), an Allow policy that includes only the
     owner's email, and the session duration you want on the phone. Note its AUD tag.
2. Config, outside git:
   ```bash
   cp deploy/remote/web.env.example ~/.config/garmin-remote/web.env   # fill in, chmod 600
   ```
3. Build the frontend and install the service:
   ```bash
   npm --prefix packages/garmin-web/frontend ci
   npm --prefix packages/garmin-web/frontend run build
   cp deploy/remote/garmin-web-remote.service.example ~/.config/systemd/user/garmin-web-remote.service
   systemctl --user daemon-reload && systemctl --user enable --now garmin-web-remote
   loginctl enable-linger "$USER"
   ```
4. Check: `bash scripts/remote-web.sh status` shows a 401 probe; opening the
   hostname on the phone shows the Access login, then the site.

## Operating

| Command | Effect |
|---|---|
| `bash scripts/remote-web.sh status` | unit, tunnel, loopback probe (expects 401) |
| `bash scripts/remote-web.sh down` | **kill switch**: the public hostname fails; no sudo; local 8765 untouched |
| `bash scripts/remote-web.sh up` | start again |
| `bash scripts/remote-web.sh restart` | **after merging web code** (rebuild the frontend first) |
| `sudo systemctl stop cloudflared` | also take the tunnel down (cuts the remote MCP too) |

The unit runs from the main checkout, so sync main and rebuild the frontend
before `restart`.
