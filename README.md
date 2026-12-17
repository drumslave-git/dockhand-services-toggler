# Dockhand Services Toggler

A small web UI on top of [Dockhand](https://dockhand.pro) that starts and stops **groups of containers** with one click.

- See every container in every Dockhand environment, grouped by compose project, with its live state.
- Create, edit and delete groups. A group can hold containers from several environments.
- Start or stop all members of a group at once. Members already in the wanted state are skipped; missing ones are reported.
- Running state updates live from Dockhand's event stream (`/api/container-events`), with polling for environments that have no live events and while the stream is down.

Groups store container **names**, not ids, so they keep working after a container is recreated (compose redeploy, image update).

## Run with Docker Compose

```sh
cp .env.example .env   # set DOCKHAND_URL (and DOCKHAND_TOKEN if Dockhand has auth enabled)
docker compose up -d
```

Open http://localhost:3300.

The app has no login of its own: anyone who can open it can stop containers. Keep it on a trusted network or put it behind a reverse proxy that handles authentication.

### Configuration

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `DOCKHAND_URL` | yes | | Base URL of Dockhand as seen from the container, e.g. `http://dockhand:3000` |
| `DOCKHAND_TOKEN` | no | | Dockhand API token (`dh_…`). Needed only when Dockhand has authentication enabled. Create one in Dockhand under Profile > API tokens. |
| `PORT` | no | `3300` | Port the app listens on (compose: host port) |
| `DATA_DIR` | no | `/app/data` in the image, `./data` locally | Where `groups.json` is kept (compose: volume name or host path) |
| `PUID` / `PGID` | no | `1000` / `1000` | User and group id the app runs as inside the container. With a host folder as `DATA_DIR`, set them to the folder's owner (`id <user>` on the host). |
| `IMAGE_TAG` | no | `latest` | Compose only: image tag to run |

If Dockhand runs in Docker on the same host, put both containers on one Docker network and use the Dockhand container name in `DOCKHAND_URL`.

The container starts as root only to hand the data folder to `PUID:PGID`, then runs the app as that user. Files in a host folder therefore belong to that host user, whoever created the folder. If the container is started with `user:` (or `docker run --user`) instead, nothing is changed and the app exits at startup with an explanation when it cannot write to the folder.

### Storage

Everything the app owns is in one file, `groups.json`:

```json
{
  "groups": [
    {
      "id": "…",
      "name": "Media",
      "members": [{ "envId": 1, "name": "jellyfin" }],
      "createdAt": "…",
      "updatedAt": "…"
    }
  ]
}
```

Writes are atomic (temp file + rename). If the file is malformed the app refuses to start rather than overwrite it.

## Development

Requires Node 24.

```sh
npm install
npm run mock:dockhand                                   # fake Dockhand on :3999 with sample containers
DOCKHAND_URL=http://127.0.0.1:3999 npm run dev           # API on :3300, Vite UI on http://localhost:5173
```

`npm run dev` reads `.env` if present. Other scripts: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm start`.

Layout:

- `src/server`: Express API, Dockhand client, live state cache, JSON store
- `src/web`: React UI (Vite)
- `src/shared`: types used by both
- `test`: Vitest tests, including an in-process mock Dockhand

## Releases

The `version` in `package.json` is the release trigger:

```sh
npm run release:patch   # or release:minor / release:major
git commit -am "Release x.y.z"
git push
```

On every push to `main`, the **Release** workflow checks whether tag `v<version>` exists on GitHub (`.github/scripts/release-pending.sh`). If it does, nothing else runs. If it doesn't, the workflow lints, typechecks, tests and builds, pushes a multi-arch image (`linux/amd64`, `linux/arm64`) to `ghcr.io/drumslave-git/dockhand-services-toggler` as `:x.y.z` and `:latest`, and then tags the commit `vx.y.z`.

The tag, not the previous commit, decides what is released: a push may contain any number of commits, with the bump anywhere among them. A release that failed leaves no tag and is retried by the next push, or by hand (Actions > Release > Run workflow).

The image is pushed with the repository's `GITHUB_TOKEN`; no secrets are needed. After the first release, the GHCR package is private by default: make it public under the package settings on GitHub if hosts should pull it without logging in.

## Dockhand API used

- `GET /api/environments`
- `GET /api/containers?env=<id>&all=true`
- `POST /api/containers/<id>/start?env=<id>` and `/stop`
- `GET /api/container-events` (Server-Sent Events)

All requests are made by the server; the browser never talks to Dockhand and never sees the token.

## License

Copyright (C) 2026 Heorhii Tyslenko

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, version 3.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.

The full text is in [LICENSE](LICENSE).
