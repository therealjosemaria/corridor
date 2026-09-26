# Lime Wheels Pi deployment

The Raspberry Pi owns the Node API and SQLite database. The cloud frontend calls it through a dedicated HTTPS tunnel.

## First setup

From the repository on the Pi:

```bash
npm ci
cp .env.example .env
npm run db:init
./deploy/health-check.sh
```

Set `CORRIDOR_FRONTEND_ORIGIN` and `CORRIDOR_PUBLIC_ORIGIN` in `.env` to the actual frontend origin before exposing the API publicly. Keep `.env` private and do not commit it.

## Run under systemd

```bash
sudo cp deploy/corridor-api.service /etc/systemd/system/corridor-api.service
sudo systemctl daemon-reload
sudo systemctl enable --now corridor-api
sudo systemctl status corridor-api
```

The service restarts the API process after a crash. The application startup path reloads SQLite, records a heartbeat, prompts active rides for rider confirmation, and transitions unanswered recovery prompts to `INTERRUPTED`.

For a same-LAN phone trial, the built frontend can also run as a Pi service:

```bash
sudo cp deploy/corridor-web.service /etc/systemd/system/corridor-web.service
sudo systemctl daemon-reload
sudo systemctl enable --now corridor-web
sudo systemctl status corridor-web
```

Then open `http://192.168.1.50:3000` on both phones connected to the same LAN. This local web service is only a trial convenience; the planned public frontend remains cloud-hosted.

## Tunnel

The existing local launcher points at port `5000` for another local application. Lime Wheels uses the dedicated port `5050` in the current Pi trial configuration. Use a dedicated Lime Wheels Cloudflare Tunnel configuration for real testing; the existing Codex/Tailscale access tunnel is not the Lime Wheels deployment.

For a temporary local trial only:

```bash
cloudflared tunnel --url http://127.0.0.1:5050
```

Prefer a named tunnel with a stable API hostname before inviting outside testers. The cloud frontend's `next.config.ts` forwards its same-origin `/api/*` requests to the tunnel, keeping the tunnel hostname out of browser requests. Set the server-side deployment variable `CORRIDOR_API_PROXY_TARGET` to that HTTPS API hostname; it is intentionally not a `NEXT_PUBLIC_` variable.

## Health check

```bash
CORRIDOR_API_URL=http://127.0.0.1:5050 ./deploy/health-check.sh
```
