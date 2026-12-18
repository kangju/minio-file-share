# MinIO File Share

MinIO File Share is a small web application for uploading, listing, and downloading files on a local network. It uses Node.js and Express for the web application and MinIO for object storage. The browser interface is plain HTML, CSS, and JavaScript, with no build step or external assets.

## Architecture

- The web service accepts multipart uploads through Busboy and streams them to MinIO with the AWS S3 SDK.
- The server assigns each object a UUID key. The original filename is stored as display metadata.
- The web service lists file metadata and streams downloads from MinIO.
- MinIO's API and console ports are not published to the host. The web service is bound to `127.0.0.1:18090`.
- A named Docker volume stores MinIO data. The Compose services use health checks and restart policies.

## Quick start

Requirements: Docker Engine with the Compose plugin, and OpenSSL for generating credentials.

```sh
cp .env.example .env
openssl rand -hex 16
openssl rand -hex 32
```

Use the first output for `MINIO_ACCESS_KEY` and the second for `MINIO_SECRET_KEY` in `.env`. Keep `.env` private and do not commit it. Then start the application:

```sh
docker compose up -d --build
```

The web application listens at `http://127.0.0.1:18090`. To stop it while preserving stored files, run `docker compose down`. The named volume remains until removed explicitly.

## Usage

Open the application through the local reverse proxy or from a machine that can reach the configured web address. Choose a file with the upload area or drag a file onto it. The configured maximum size is displayed on the page. Uploaded files appear in the shared list and can be downloaded with the Download link.

The interface displays filenames, file sizes, and upload dates. The browser client checks file size before upload and shows upload progress. The server also enforces the configured limit.

## API

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/healthz` | Application health check. |
| `GET` | `/api/config` | Returns the public upload limit as `{ "maxUploadMb": number }`. |
| `POST` | `/api/files` | Uploads one multipart file in the `file` field. Requires a matching `Origin` header. |
| `GET` | `/api/files` | Lists up to 100 files, newest first. |
| `GET` | `/api/files/:id/download` | Streams a file by UUID as an attachment. |

There is no delete endpoint. The service sends downloads as `application/octet-stream` with `X-Content-Type-Options: nosniff` and a safe attachment filename.

## Configuration

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `MINIO_ENDPOINT` | Yes for direct web execution | `http://minio:9000` in Compose | S3-compatible MinIO endpoint. Compose sets the internal service address. |
| `MINIO_ACCESS_KEY` | Yes | — | MinIO root access key and application access key. Replace the example value with a random credential. |
| `MINIO_SECRET_KEY` | Yes | — | MinIO root password and application secret key. Replace the example value with a random credential. |
| `MINIO_BUCKET` | Yes | — | Bucket created by the `minio-init` service. |
| `MAX_UPLOAD_MB` | No | `100` | Maximum upload size in mebibytes. Valid range: 1–10240. |
| `WEB_ORIGIN` | No | `http://localhost:18090` | Exact browser origin allowed to upload. Set this to the public origin used by the reverse proxy. |
| `PORT` | No | `3000` | Web service port inside the container. |

## Security model

**NO AUTHENTICATION:** anyone who can reach the web port can upload, list, and download files. Restrict access to the local network and do not configure router port forwarding. The web container binds to `127.0.0.1:18090` so a reverse proxy can provide the network-facing route. Configure the host firewall and reverse proxy to allow only intended LAN clients.

MinIO is not published on host ports; only the web service can access it over the Docker network. There is no delete API by design. File retention, storage capacity, and backups remain the operator's responsibility. Upload names are sanitized for display and download headers. The application does not log filenames or credentials.

## Nginx reverse proxy

`deploy/nginx-file-share.conf` provides the `file-share.home.arpa` virtual host for an `nginx-home` container using host networking. It forwards requests to `127.0.0.1:18090` and includes the shared `proxy-common.inc` configuration. It disables proxy request and response buffering for streamed uploads and downloads.

The configuration sets `client_max_body_size 110m`, which is the default 100 MB application limit plus a margin. Keep this value at or above `MAX_UPLOAD_MB` plus a suitable margin whenever the application upload limit changes. Do not add another `map $connection_upgrade` directive; the existing `home.arpa.conf` defines the shared map.

Install the server block in the Nginx `conf.d` directory and validate the Nginx configuration before reloading the proxy. The service remains available only through the reverse proxy and local host binding.

## Backup and restore

The named volume protects data from container replacement, but it is not a backup. Use `mc mirror` to copy the bucket to independent storage. For example, from the repository directory, with Docker running and `.env` configured:

```sh
mkdir -p backups
docker run --rm --network minio-file-share_default --env-file .env \
  -v "$PWD/backups:/backup" --entrypoint /bin/sh minio/mc:latest -c \
  'mc alias set local http://minio:9000 "$MINIO_ACCESS_KEY" "$MINIO_SECRET_KEY" && mc mirror local/uploads /backup/uploads'
```

Replace `uploads` with the configured bucket name if it differs. Keep backups on a separate device or system. To restore, run the same container command with `mc mirror --overwrite /backup/uploads local/uploads` in place of the backup command. Verify the bucket name and backup contents before restoring.

An alternative is a filesystem-level backup of the named Docker volume while the application is stopped. Restore the volume from that backup before starting the Compose services.

## Tests

Run unit tests from `web`:

```sh
cd web
npm ci
node --test test/unit
```

Run the complete test suite against a temporary MinIO container from the repository root:

```sh
docker compose -f docker-compose.test.yml up --abort-on-container-exit --exit-code-from test
docker compose -f docker-compose.test.yml down -v
```

The test Compose project uses an isolated MinIO service and temporary storage.

## MinIO image

MinIO stopped publishing official Community Edition container images in October 2025, so `minio/minio` can no longer be pulled from Docker Hub. The test Compose file (and therefore CI) uses `cgr.dev/chainguard/minio:latest`, a third-party build of the MinIO source from Chainguard. `docker-compose.yml` still references `minio/minio:latest`, which only works on hosts that already have the image cached. Replace it with a maintained image before recreating the production stack.
