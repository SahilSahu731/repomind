# Worker deployment (RM-0509)

One Hetzner VPS runs the production worker (`worker`) and, optionally, a worker for the dev
database (`worker-dev`, compose profile `dev`). Images are built by
[`.github/workflows/deploy-worker.yml`](../../.github/workflows/deploy-worker.yml) and pushed to GHCR
tagged with the commit SHA.

## One-time VPS setup (07 T19)

```bash
# As root on a fresh Ubuntu 24.04 box:
adduser --disabled-password deploy && usermod -aG docker deploy
install -d -m 700 -o deploy /home/deploy/.ssh   # add the deploy public key to authorized_keys
sed -i 's/^#\?PasswordAuthentication.*/PasswordAuthentication no/; s/^#\?PermitRootLogin.*/PermitRootLogin prohibit-password/' /etc/ssh/sshd_config && systemctl reload ssh
ufw default deny incoming && ufw allow OpenSSH && ufw enable   # the worker needs no inbound ports
apt-get install -y unattended-upgrades docker.io docker-compose-v2 && dpkg-reconfigure -f noninteractive unattended-upgrades
install -d -m 700 /etc/repomind && install -d -o deploy /opt/repomind
# Copy docker-compose.yml to /opt/repomind/ and fill /etc/repomind/worker.env from worker.env.example (chmod 600).
echo "GHCR_OWNER=<github-org-lowercase>" > /opt/repomind/.env
docker login ghcr.io   # a read:packages token, if the package is private
```

## Deploy, roll back, inspect

```bash
cd /opt/repomind
WORKER_TAG=<sha> docker compose pull worker && WORKER_TAG=<sha> docker compose up -d worker   # deploy
WORKER_TAG=<previous-sha> docker compose up -d worker                                         # roll back
docker compose ps; docker compose logs -f --tail=100 worker
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q worker)"
```

Rolling back from GitHub: run the **Deploy worker** workflow manually with `tag` set to an earlier SHA.
