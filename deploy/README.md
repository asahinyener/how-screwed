# Deploy

One Docker container serves the site and the API. No database, accounts or API keys. It has run on a virtual machine with
1 GB of memory; 2 GB is more comfortable.

```bash
sudo ./deploy/vm-bootstrap.sh       # installs Docker on Ubuntu or Debian
cd deploy && cp .env.example .env   # set DOMAIN; its DNS must already point at the server
docker compose --profile proxy up -d --build
curl http://127.0.0.1:8787/api/health
../deploy/prewarm.sh                # optional: load ten cities into the cache
```

Open ports 80 and 443. Caddy fetches the HTTPS certificate. If something else handles HTTPS, leave out `--profile proxy`.
On a very small server, build the image elsewhere and load it with `docker save` and `docker load`.

| File | Job |
|---|---|
| `docker-compose.yml` | The app, its cache volume and the optional Caddy proxy |
| `Caddyfile` | HTTPS and caching headers |
| `vm-bootstrap.sh` | Installs Docker |
| `prewarm.sh` | Fills the cache with demo cities, slowly enough for the free data services |

Settings are listed in [ARCHITECTURE.md](../docs/ARCHITECTURE.md#settings). The free Open-Meteo service is for
non-commercial sites and has daily limits.
