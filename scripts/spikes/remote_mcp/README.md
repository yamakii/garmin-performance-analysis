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
4. **Tunnel** (writes credentials under `~/.cloudflared/`, outside the repo):
   ```bash
   cloudflared tunnel login
   cloudflared tunnel create garmin-remote
   cloudflared tunnel route dns garmin-remote <hostname>
   ```
   Ingress rule: `<hostname>` → `http://127.0.0.1:8766`, then a catch-all `http_status:404`.
5. **Access application**: self-hosted app on `<hostname>`, allow policy = your
   identity only, enable **managed OAuth** for MCP clients (spike question:
   available on the Free plan?). Copy the application's **AUD tag**.
6. **Env**: `cp env.example ~/.config/garmin-remote/env` and fill it in (`chmod 600`).
7. **Run** (two terminals):
   ```bash
   set -a; . ~/.config/garmin-remote/env; set +a
   uv run --directory packages/garmin-mcp-server python ../../scripts/spikes/remote_mcp/dummy_server.py
   cloudflared tunnel run garmin-remote
   ```
8. **claude.ai**: Settings → Connectors → Add custom connector →
   `https://<hostname>/mcp` → sign in through Access → ask Claude to call `ping`.

## Spike checklist (record only pass/fail in the issue)

- [ ] Managed OAuth available on the Zero Trust Free plan
- [ ] claude.ai completes the OAuth handshake and lists `ping`
- [ ] `ping` call succeeds from claude.ai
- [ ] `curl https://<hostname>/mcp` without login → refused at the edge
- [ ] Access forwards `Cf-Access-Jwt-Assertion` to the origin under managed OAuth (origin check passes)
- [ ] Stopping cloudflared makes the connector fail (kill switch)
