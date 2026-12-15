# Spike #1672: remote MCP for claude.ai

Throwaway proof that claude.ai's custom connector can reach a home-hosted MCP
server through **Cloudflare Tunnel**, with OAuth handled by **Cloudflare Access**.
The server exposes one dummy tool (`ping`) and reads no Garmin data.

> Public repo: never commit the real hostname, team name, AUD tag or any
> credential. They live only in `~/.config/garmin-remote/` (outside git).
> Weaknesses found during the spike go to a private security advisory.

## Layers (fail-closed)

```
claude.ai ──HTTPS──> Cloudflare edge ──(Access: OAuth, 1 allowed identity)──> cloudflared ──> 127.0.0.1:8766
                                                                                   │
                                     origin re-checks Cf-Access-Jwt-Assertion (sig, aud, iss, exp)
                                     origin checks Host == public hostname (DNS rebinding)
```

## Offline check (no Cloudflare needed)

```bash
uv run --directory packages/garmin-mcp-server python ../../scripts/spikes/remote_mcp/smoke_test.py
```

Covers: missing config refuses to start; no / garbage / wrong-aud / wrong-issuer /
wrong-key / expired JWT → 401; valid JWT with wrong Host → 421; valid JWT →
initialize, `tools/list` = `ping` only, `tools/call ping` works; `--dev-local`
refuses a public Host.

## Manual setup (owner)

1. **Domain**: Cloudflare account → Registrar → buy a domain.
2. **Zero Trust**: enable the Free plan (choose a team name). Add a login method
   (GitHub or one-time PIN) and keep the allow policy to your own identity only.
3. **cloudflared** (Ubuntu; cross-check with the official instructions at pkg.cloudflare.com):
   ```bash
   sudo mkdir -p --mode=0755 /usr/share/keyrings
   curl -fsSL https://pkg.cloudflare.com/cloudflare-public-v2.gpg | sudo tee /usr/share/keyrings/cloudflare-public-v2.gpg >/dev/null
   echo 'deb [signed-by=/usr/share/keyrings/cloudflare-public-v2.gpg] https://pkg.cloudflare.com/cloudflared any main' | sudo tee /etc/apt/sources.list.d/cloudflared.list
   sudo apt-get update && sudo apt-get install cloudflared
   ```
4. **Tunnel + DNS** (remotely managed; done through the Cloudflare API / dashboard):
   - Create tunnel `garmin-remote` with `config_src: cloudflare`.
   - Ingress: `<hostname>` → `http://127.0.0.1:8766`, then catch-all `http_status:404`.
   - Proxied CNAME `<hostname>` → `<tunnel-id>.cfargotunnel.com`.
   - Save the tunnel token **without pasting it anywhere else** (dashboard → Zero Trust →
     Networks → Tunnels → `garmin-remote` → Configure shows it):
     ```bash
     read -rs T && printf '%s' "$T" > ~/.config/garmin-remote/tunnel-token && chmod 600 ~/.config/garmin-remote/tunnel-token && unset T
     ```
5. **Access**:
   - Reusable policy: `allow`, include = your email only, session 24h.
   - Self-hosted app on `<hostname>` with that policy and
     `oauth_configuration = { enabled: true, grant: { access_token_lifetime: "1h" },
     dynamic_client_registration: { enabled: true, allowed_uris: ["https://claude.ai/api/mcp/auth_callback"],
     allow_any_on_localhost: false, allow_any_on_loopback: false } }`
     (the two `allow_any_*` flags default to **true**; turn them off).
   - Copy the app's **AUD tag** into the env file.
6. **Env**: `cp env.example ~/.config/garmin-remote/env` and fill it in (`chmod 600`).
7. **Run** (two terminals):
   ```bash
   set -a; . ~/.config/garmin-remote/env; set +a
   uv run --directory packages/garmin-mcp-server python ../../scripts/spikes/remote_mcp/dummy_server.py
   TUNNEL_TOKEN="$(cat ~/.config/garmin-remote/tunnel-token)" cloudflared tunnel --no-autoupdate run
   ```
8. **claude.ai**: Settings → Connectors → Add custom connector →
   `https://<hostname>/mcp`, OAuth client = register automatically (DCR) →
   sign in through Access → ask Claude to call `ping`.

## Spike checklist (record only pass/fail in the issue)

- [x] Managed OAuth available on the Zero Trust Free plan
- [x] claude.ai completes the OAuth handshake (DCR) and lists `ping`
- [x] `ping` call succeeds from claude.ai
- [x] `POST /mcp` without login → 401 at the edge with `WWW-Authenticate` + protected-resource metadata; nothing reaches the origin
- [x] Access forwards `Cf-Access-Jwt-Assertion` to the origin under managed OAuth (all origin checks passed)
- [x] Stopping the cloudflared connector makes the connector fail (kill switch; claude.ai gets 502)

## Notes from the run

- The dashboard's install command (`cloudflared service install <token>`) installs a
  **systemd service** that reads the token from `/etc/cloudflared/token`. A second
  `cloudflared` started by hand just adds a connector to the same tunnel, so stopping it
  does not stop traffic. Kill switch = `sudo systemctl stop cloudflared`.
- Unauthenticated requests are answered by Access at the edge (401), whether or not the
  tunnel is up; only authenticated traffic reveals the tunnel state (502 when down).
