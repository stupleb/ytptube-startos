<p align="center">
  <img src="icon.png" alt="YTPTube Logo" width="21%">
</p>

# YTPTube on StartOS

> Everything not listed in this document should behave the same as upstream
> YTPTube. If a feature, setting, or behavior is not mentioned here, the
> upstream documentation is accurate and fully applicable — see the
> Documentation section of `instructions.md` for links.

[YTPTube](https://github.com/arabcoders/ytptube) is a self-hosted web interface for yt-dlp: queued and concurrent downloads of video and audio from YouTube and many other sites, with scheduling, presets, and notifications. This package runs the upstream image with Deno set to the system CA store, turns on its login, and can save downloads onto a StartOS shared volume or into File Browser or NextExplorer.

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

The package runs upstream's published image in one subcontainer that hosts two cooperating processes. The root `Dockerfile` is a temporary layer over it: it sets `DENO_TLS_CA_STORE=system` so the PO-token server uses the system CA bundle instead of Deno's built-in roots, which still trust the compromised emSign ECC Root CA - G3 (eMudhra). It comes out once upstream ships an image with a fixed Deno.

| Property      | Value                                                       |
| ------------- | ----------------------------------------------------------- |
| Image         | `ghcr.io/arabcoders/ytptube` + `Dockerfile` (Deno CA store) |
| Architectures | x86_64, aarch64                                             |
| Entrypoint    | Image default                                               |

The image's entrypoint is `tini`, which runs a script that checks `/config` and the download path are writable, then starts **two processes side by side**: YTPTube itself (Python) and the bundled bgutil **YouTube PO-token server** (Deno, listening on port 4416 inside the container). yt-dlp asks that server for the proof-of-origin tokens YouTube requires for many videos. If either process exits, the script stops the other and exits, and StartOS restarts the daemon — so a crashed token server shows up as a brief restart, not as YouTube downloads quietly failing. The token server costs memory: measured at roughly 160 MB resident, somewhat more than YTPTube itself.

The daemon is launched with `runAsInit`, which makes `tini` the subcontainer's PID 1. Without it, `tini` runs under StartOS's own launcher and warns on every start that it is not PID 1.

Subcontainers:

- **`ytptube-sub`** — everything that runs: a `setup` oneshot as root, then the `primary` daemon as the image's `app` user (uid 1000). Attach with `start-cli package attach ytptube -n ytptube-sub -- <cmd>`.
- **`reset-password`** — a temporary subcontainer the Reset Admin Password action creates to run upstream's reset script against the database, then discards.
- **`ytdlp-reset`** — a temporary subcontainer yt-dlp Settings creates to remove the yt-dlp user site's version stamp when the release choice changes.
- **`clear-history-probe`**, **`clear-history`** — temporary subcontainers Clear History creates: the first looks for YTPTube's folder or location in each installed file manager, the second deletes.

---

## Volume and Data Layout

Settings and history live in an embedded SQLite database on the `main` volume; downloads land on the `downloads` volume or, optionally, on a shared volume or in File Browser or NextExplorer.

| Volume      | Mount point  | Contents                                                                                                                                                                                            |
| ----------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startos`   | not mounted  | `store.json` — see [File Models](#file-models)                                                                                                                                                      |
| `main`      | `/config`    | `ytptube.db` (history, Toolbox jobs, presets, scheduled tasks, and the account with its sessions and API keys), the download archive `archive.log`, logs, and the packages yt-dlp self-updates into |
| `downloads` | `/downloads` | Finished downloads, while the destination is Local Storage                                                                                                                                          |

In-progress files and yt-dlp's scratch data go to the container's ephemeral `/tmp`, as does the token server's state. With another service as the destination, only one folder of its `data` volume is mounted, read-write; YTPTube's download and temp paths both point there, so its in-progress downloads and a `thumbnails` folder of the previews it generates appear in that folder too; the local `downloads` volume sits idle, and YTPTube cannot see the rest of that service's files:

| Destination  | Folder in its `data` volume               | Mounted in YTPTube at                |
| ------------ | ----------------------------------------- | ------------------------------------ |
| File Browser | `ytptube-downloads`                       | `/mnt/filebrowser/ytptube-downloads` |
| NextExplorer | the chosen location, `YTPTube` by default | `/mnt/nextexplorer/YTPTube`          |

NextExplorer lists each top-level folder of its volume as a location. YTPTube saves into the one chosen in Select Download Destination, mounted at the same path inside YTPTube whatever it is called, so the paths YTPTube has stored keep working when it is pointed at a location under a new name. YTPTube does not follow a location renamed in NextExplorer: a running YTPTube keeps saving into it, but its next start creates an empty location under the old name and saves there until the new name is entered in Select Download Destination. A location removed in NextExplorer can't be saved into until YTPTube's next start, which creates it again, empty.

While the chosen service is **not installed**, YTPTube saves to the local `downloads` volume instead and raises a prompt (see [Tasks](#tasks)). It never writes into the folder then, because an uninstalled service's volume is shown by nothing. The stored choice is kept, so reinstalling the service switches YTPTube back to it automatically. Starting or stopping that service does not restart YTPTube; only installing or uninstalling it does.

A service counts as installed as soon as its install or restore begins, before its volume exists. If YTPTube finds the volume missing then, it saves locally too and tries the mount again after 30 seconds, doubling the wait each time up to five minutes, until the volume appears. Each attempt restarts YTPTube, and the logs say "not ready yet" while it waits.

**Shared volumes.** Every shared volume granted to YTPTube in StartOS is mounted at `/mnt/volumes/<volume name>`, read-write or read-only as granted, whatever the destination; a grant, revocation, rename or change of access restarts YTPTube. With Shared Volume as the destination, downloads and in-progress files go into the chosen folder on that volume, `ytptube` by default, which the `setup` oneshot creates as root (refusing a symbolic link anywhere below the volume root) and hands to `app`; a network (CIFS) volume refuses the chown and is writable by everyone anyway. The volume is stored by id, so a rename is followed. If YTPTube loses read/write access to the chosen volume, or the volume is unavailable, YTPTube does not start: only a failing **Download Location** health check runs, with the reason (see [Health Checks](#health-checks)).

**Queued downloads follow the download path.** YTPTube records each queued download's absolute download and temp folders and resumes it from them. `store.json` remembers the download path YTPTube last started with; when it changes (a volume rename, a change of destination, or a fallback to local storage) the `setup` oneshot rewrites those two fields of every queued row in `ytptube.db` from the old path to the new one, in one transaction, before YTPTube starts. Finished downloads need nothing: YTPTube finds them under the current download path.

Files are shared between the services without an idmap: StartOS mounts every volume in one shared id space, and YTPTube's `app`, File Browser's user and NextExplorer's server all run as uid 1000, so each natively owns what the other writes. The `setup` oneshot runs before the daemon on every start and chowns `/config` to `app` recursively, along with either `/downloads` (recursively) or the destination folder itself, which it also sets to mode `755`. The host creates a missing folder root-owned when it mounts it: File Browser's on first use, and a NextExplorer location only after it was renamed or removed, since Select Download Destination creates it through NextExplorer. The oneshot is what hands it to `app`; a root-owned folder would be listed by the other service but unwritable there.

---

## File Models

The package keeps one file of its own and configures YTPTube through environment variables; YTPTube's own settings are edited in its UI and stored in its database, which the package writes only through Reset Admin Password and Clear History.

**`store.json`** (JSON, `startos` volume):

- `adminPassword` — generated and rewritten only by Reset Admin Password; absent until it first runs. It is passed to YTPTube as `YTP_AUTH_PASSWORD`, which YTPTube reads **only while it has no account yet** (see below). After the first boot the database owns the password, so this copy goes stale if the user changes the password inside YTPTube. Reset Admin Password brings the two back into step.
- `downloadDestination` — `local`, `volume`, `filebrowser` or `nextexplorer`, written by Select Download Destination; read on every start to pick the mounts and the dependency. It is the user's choice and is never rewritten by the fallback described under [Volume and Data Layout](#volume-and-data-layout).
- `sharedVolumeId`, `sharedVolumeFolder` — the shared volume (its stable id) and the folder on it, written by Select Download Destination when Shared Volume is chosen and kept while another destination is selected. An absent folder means `ytptube`.
- `appliedDownloadPath` — the download path YTPTube last started with, written by the `setup` oneshot; see [Volume and Data Layout](#volume-and-data-layout).
- `nextexplorerLocation` — the NextExplorer location to save into, written by Select Download Destination when NextExplorer is chosen. Absent means `YTPTube`, the location every earlier version used. It is kept while another destination is selected.
- `maxWorkers`, `maxWorkersPerExtractor`, `retry`, `retryDelay`, `autoClearHistoryDays`, `removeFiles` — written by Download Settings. `ytdlpVersion` (`stable`, `nightly`, or a release number) and `ytdlpDebug` — written by yt-dlp Settings. All are absent until their action is first saved, and while absent YTPTube's own defaults apply. They belong to the user; the package only reads them, on every start.

**Environment variables**, re-asserted on every start:

| Variable                      | Value                                  | Why                                                                                                                                |
| ----------------------------- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `YTP_BROWSER_CONTROL_ENABLED` | `true`                                 | Enables rename, delete, move, and new-folder in YTPTube's file manager (off upstream).                                             |
| `YTP_CHECK_FOR_UPDATES`       | `false`                                | StartOS manages updates, so the in-app update check and banner are off.                                                            |
| `YTP_DOWNLOAD_PATH`           | `/downloads` or the destination folder | Follows the destination actually in use.                                                                                           |
| `YTP_TEMP_PATH`               | the destination folder                 | Shared volume, File Browser or NextExplorer destination only, so large in-progress files don't fill the ephemeral root filesystem. |

**Set only once the user has chosen a value** (see [Actions](#actions)):

| Variable                                                                                                                              | Value                                             |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `YTP_MAX_WORKERS`, `YTP_MAX_WORKERS_PER_EXTRACTOR`, `YTP_RETRY`, `YTP_RETRY_DELAY`, `YTP_AUTO_CLEAR_HISTORY_DAYS`, `YTP_REMOVE_FILES` | from Download Settings                            |
| `YTP_YTDLP_VERSION`                                                                                                                   | `nightly` or a release number; not set for stable |
| `YTP_YTDLP_DEBUG`                                                                                                                     | from yt-dlp Settings                              |
| `YTP_LOG_LEVEL`                                                                                                                       | `debug` while verbose yt-dlp logging is on        |

Verbose logging needs both of the last two. `YTP_YTDLP_DEBUG` puts yt-dlp in verbose mode, but YTPTube logs those lines at DEBUG level with their `[debug]` prefix stripped, and its default `info` level drops them. With both set, the service logs show yt-dlp's version, its PO-token providers, and every media request, including the googlevideo URLs, which embed the server's public IP.

`YTP_AUTH_USERNAME` (`admin`) and `YTP_AUTH_PASSWORD` are also passed every start, but YTPTube consumes them **only on a launch that finds its users table empty**, to create the one account it allows. From then on they are ignored: changing them does not change the login, and anything that rotates the password has to act on the database — which is why Reset Admin Password runs upstream's reset script rather than rewriting the variable.

The in-app terminal (`YTP_CONSOLE_ENABLED`) is left off because it executes commands. yt-dlp's self-update stays at the upstream default (on), which is why the service makes an outbound call on each start; yt-dlp Settings chooses what it updates to. Settings that would open a remote-execution surface or remove the login — `YTP_DISABLE_AUTH`, `YTP_CONSOLE_ENABLED`, `YTP_DEBUG`, `YTP_PIP_PACKAGES` — are deliberately not exposed by any action.

---

## Dependencies

YTPTube depends on nothing unless File Browser or NextExplorer is chosen as the download destination, and then only on that one. A shared volume is not a dependency: StartOS grants it, and YTPTube needs no other service for it.

| Dependency   | Required                         | Health checks required                   | Mount                                                                                          |
| ------------ | -------------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------- |
| File Browser | Only while it is the destination | None — it must be installed, not running | `ytptube-downloads` from its `data` volume at `/mnt/filebrowser/ytptube-downloads`, read-write |
| NextExplorer | Only while it is the destination | None — it must be installed, not running | The chosen location from its `data` volume at `/mnt/nextexplorer/YTPTube`, read-write          |

Each is needed only as a place to put files, so it can be stopped while YTPTube runs. Either package that ships under the `filebrowser` id satisfies the File Browser dependency — the original File Browser or its successor, FileBrowser Quantum. All three expose a `data` volume and run as uid 1000, which the shared-ownership scheme above relies on. NextExplorer must be a release that lets another service run its Add Location action.

---

## Network Access and Interfaces

The service exposes one interface: YTPTube's web UI and API.

| Interface | ID   | Type | Port | Protocol | Purpose                   |
| --------- | ---- | ---- | ---- | -------- | ------------------------- |
| Web UI    | `ui` | ui   | 8081 | HTTP     | YTPTube's web app and API |

The token server's port 4416 is used only inside the container and is not an interface.

---

## Installation and First-Run Flow

Upstream ships with no login; this package turns it on before the first boot, so there is no window in which the UI is open.

At install, the package raises a critical task (see [Tasks](#tasks)), so YTPTube cannot start until the user runs Reset Admin Password, which generates the password, stores it in `store.json` and shows it. On first start the `setup` oneshot fixes ownership, and YTPTube creates its single account from the injected credentials — username `admin` — so its first-run setup screen never appears.

---

## Actions

One action recovers access to the account and one chooses where downloads go; two tune YTPTube, and one erases everything it has downloaded.

**Reset Admin Password** — run it to set the password on first install, which the critical task asks for, or to recover access at any time, including after the password or username was changed inside YTPTube. Once a password is stored, it asks for confirmation first.

- _Changes:_ resets the password of YTPTube's single account in `ytptube.db`, finding the account by its current name, which the user may have changed; revokes every active session, so all signed-in browsers are signed out; stores the new password in `store.json`. API keys are left alone. If the database doesn't exist yet (the service has never started), only `store.json` changes, and the account is created with that password on first boot.
- _Cost:_ a few seconds; the change to `store.json` restarts the daemon, interrupting downloads in progress.
- _Repeat safety:_ safe; each run issues a new password and signs everyone out again.
- _Outputs:_ the account's username and the new password.

**Select Download Destination** — choose Local Storage, a shared volume and the folder on it, File Browser, or NextExplorer and the location to save into. Also the way to point YTPTube at its location after it was renamed in NextExplorer, and the target of the prompt raised while the chosen service is not installed.

- _Changes:_ `downloadDestination`, and for a shared volume `sharedVolumeId` and `sharedVolumeFolder`, for NextExplorer `nextexplorerLocation`, in `store.json`, which changes the mounts and which service, if any, is declared as a dependency. For NextExplorer it first runs NextExplorer's Add Location action for the name, after declaring NextExplorer as a dependency for the call. That creates the location owned by uid 1000, or accepts it if it exists; NextExplorer's naming rules apply, and a name it rejects leaves the previous choice in place. It refuses NextExplorer while NextExplorer is not installed or too old to offer that action. The volume list shows every granted volume by its path, `/mnt/volumes/<name>`; read-only ones are listed but disabled, and with no grant the field is disabled and points to StartOS's Shared Volumes controls. The action checks again that the grant is read/write when it runs. Existing downloads are not moved; downloads still queued move to the new destination (see [Volume and Data Layout](#volume-and-data-layout)).
- _Cost:_ the daemon restarts to apply it.
- _Repeat safety:_ idempotent.

**Download Settings** — run it to limit how many downloads run at once (a server short of memory, or YouTube slowing downloads), to retry downloads that fail on a temporary error, to keep the history list short, or to have YTPTube delete files along with their history entries.

- _Changes:_ the six Download Settings keys in `store.json`, passed as the variables listed under [File Models](#file-models). Until first saved, the form shows YTPTube's defaults: 2 per site, 20 in total, no retries, no wait before a retry, history kept forever, files kept. Forgetting finished downloads after N days removes history records only; YTPTube's automatic clean-up never deletes files, whatever the delete-files setting says. With delete-files on, every deletion in YTPTube's UI also removes the file and its same-named sidecars (`<name>.*`), including clearing the whole finished list. See [Limitations](#limitations-and-differences) for how that behaves after a change of destination.
- _Cost:_ the daemon restarts to apply it, interrupting downloads in progress.
- _Repeat safety:_ idempotent.

**yt-dlp Settings** — run it when YouTube downloads start failing and the fix is only in yt-dlp's nightly builds, to stay on one yt-dlp release, or to capture yt-dlp's detailed output for troubleshooting.

- _Changes:_ `ytdlpVersion` and `ytdlpDebug` in `store.json`. YTPTube's upgrader installs the chosen yt-dlp into a user site under `/config` (`python<version>-packages`) on each start: Stable takes the newest release, Nightly follows the newest nightly on every start, and a specific version stays put. When the release choice changes, the action also removes that folder's `.version` stamp, so on the next start the upgrader clears everything it installed and installs the new choice from scratch. Without that, going from a specific version back to Stable keeps the old version, because upstream's check reads the image's bundled copy rather than the installed one. Specific versions must be yt-dlp release numbers (`YYYY.MM.DD`).
- _Cost:_ the daemon restarts. A start that installs a different yt-dlp takes longer while it downloads from PyPI.
- _Repeat safety:_ idempotent. Saving the same release again resets nothing.
- _Outputs:_ none. With verbose logging on, the service logs carry googlevideo URLs, which embed the server's public IP.

**Clear History** — an emergency wipe of everything YTPTube has downloaded and every record of it, to free the space in one step or to remove all traces.

- _Changes:_ deletes everything inside `/downloads`, inside YTPTube's folder in File Browser's `data` volume, inside the chosen NextExplorer location, and inside the chosen folder on the chosen shared volume, whatever else was saved there, for each of those services that is installed and has it and for the volume while YTPTube has read/write access to it and it is available. The action's warning names that location and folder. The volume's folder is cleared only when its path holds no symbolic link. Presence is checked through a read-only mount of the whole volume first, because mounting the folder read-write would create it; only the folder itself is then mounted read-write, so nothing outside it can be touched. Deletes every row of the `history` and `toolbox_jobs` tables (the latter only once YTPTube has created it) and runs `VACUUM`. Deletes `/config/archive.log` (every built-in preset records each download there, which is what skips repeats) and everything in `/config/logs`. Switches off every scheduled task (`tasks.enabled = 0`) rather than deleting it: with the archive gone, a task left on would download everything it covers again on its next run. Kept: the account, sessions, API keys, presets, conditions, notifications, task definitions, Toolbox tools, the yt-dlp user site, and StartOS backups.
- _Cost:_ seconds for a typical library, longer for a large one: the deletions run without a time limit. The service stays stopped afterwards.
- _Repeat safety:_ safe; a second run finds nothing to delete.
- _Outputs:_ the number of history entries and files deleted, the space freed, the places cleared, and the number of scheduled tasks switched off.

---

## Tasks

The package raises at most two tasks. The password task blocks the service from starting until it is cleared; the destination task never does by itself.

| Task                                                                                    | Raised when                                                                    | Severity  | Cleared by                                                                                           |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------- |
| Set your YTPTube admin password                                                         | No password is stored: a fresh install, before Reset Admin Password first runs | critical  | Running Reset Admin Password                                                                         |
| _File Browser / NextExplorer is not installed, so downloads are going to Local Storage_ | The chosen destination's service is not installed                              | important | That service being installed again, or choosing another destination with Select Download Destination |
| _YTPTube cannot write to the shared volume chosen for downloads_                        | The chosen shared volume is no longer granted, or only read-only               | important | Read/write access granted again, or choosing another destination with Select Download Destination    |

The password task does not return once cleared, because a password stays stored from then on. The destination task comes back whenever the chosen service is uninstalled or the chosen volume's access is taken away. An unavailable volume raises no task, only the health check below.

---

## Health Checks

One check gates readiness: whether YTPTube's database is up. Two more report on shared volumes.

**Web Interface** — `GET /api/auth/status` on port 8081, with no credentials; 5-second timeout, 60-second grace period.

The endpoint is public and counts rows in the `users` table, so success means the web server is up **and** the database is queryable. A port check is not enough: YTPTube opens its port before its SQLite connection finishes initializing, and a UI opened in that window reports "Failed to load configuration". The probe sends no credentials on purpose — the user can change the account's username and password inside YTPTube, and a credentialed probe would then fail against a healthy service.

**Download Location** — runs in place of everything else while the chosen shared volume can't be used, and fails with the reason: no access, read-only access, or the volume is unavailable. YTPTube starts by itself once the volume is back; access and destination changes are made in StartOS or with Select Download Destination.

**Shared Volumes** — present while any volume is granted; lists the volumes mounted under `/mnt/volumes`, or fails naming those that are unavailable. YTPTube keeps running when an unavailable volume is not the download destination.

Not ready during the first minute is normal: startup includes yt-dlp's online self-update check, and after a change of yt-dlp release the start also downloads and installs it. A brief drop back to starting after that means the daemon restarted — one of its two processes exited (see [Image and Container Runtime](#image-and-container-runtime)); the logs show which. Staying not ready past the grace period points at the web server or the database; check the service logs.

---

## Backups and Restore

Backups copy the `startos` and `main` volumes wholesale; downloaded media is not included.

Because the password lives in both `store.json` (`startos`) and the account database (`main`), restoring brings them back together, along with all settings, history, presets, and API keys. The `downloads` volume is deliberately excluded to keep backups small. Downloads saved to File Browser or NextExplorer live in that service's own volume and are covered by its backup instead. Shared volumes are not part of any service's backup; StartOS backs them up as items of their own.

A restored instance needs nothing further before use. If its destination service is not installed yet, YTPTube saves locally and raises its prompt until that service is back. A restored shared volume comes back with a new id and no grants, so with Shared Volume as the destination YTPTube does not start, and raises its prompt, until the volume is granted again and chosen in Select Download Destination.

---

## Limitations and Differences

1. **The download destination is either/or.** While a shared volume, File Browser or NextExplorer is selected, it is the only place downloads go; it is not an extra folder alongside local downloads, because YTPTube confines downloads to one base path. Switching leaves already-saved files where they are.
2. **In NextExplorer, only the admin account sees YTPTube's location automatically.** Other NextExplorer accounts see it only once it is granted to them in NextExplorer's user settings.
3. **A location renamed in NextExplorer is not followed.** Select Download Destination has to be given the new name; until then YTPTube saves into a new, empty location under the old name from its next start.
4. **Local downloads are not backed up**, and a service's backup never includes a shared volume — see [Backups and Restore](#backups-and-restore).
5. **One account.** YTPTube allows exactly one; it can be renamed and its password changed from inside the app, but no second account can be created.
6. **A password changed inside YTPTube is not known to StartOS.** Reset Admin Password always restores access.
7. **Settings that upstream reads only from `config.toml` are unavailable**: single sign-on (OIDC and trusted-proxy `Remote-User`) and custom retry rules for failed downloads. The file lives inside the `main` volume, which StartOS provides no way to edit. Download Settings' retries still cover upstream's built-in list of temporary errors.
8. **Most upstream settings that are only read from environment variables can't be changed** — for example filename trimming. The exceptions are the ones in Download Settings and yt-dlp Settings; all the package sets are listed under [File Models](#file-models).
9. **The in-app terminal is disabled.** The account and anyone holding one of its API keys can still run commands inside YTPTube's container, as YTPTube's user and with its environment, through yt-dlp's `--exec` option and custom Toolbox tools, and so reach every shared volume granted to YTPTube as granted. Neither can be switched off.
10. **Deleting files with their history entries only works in the current destination.** YTPTube finds a download's file by its name under the _current_ download folder, not the folder it was saved to. After a change of destination, deleting an earlier download leaves its file where it is, and deletes a different file of the same name in the new destination if one exists. Clear History empties every file manager destination and the folder currently chosen on the shared volume; a folder or volume chosen earlier is left as it is.

---

## Quick Reference for AI Consumers

```yaml
package_id: ytptube
image: ghcr.io/arabcoders/ytptube # Dockerfile: Deno on the system CA store
architectures: [x86_64, aarch64]
subcontainers:
  [ytptube-sub, reset-password, ytdlp-reset, clear-history-probe, clear-history]
volumes:
  startos: (not mounted)
  main: /config
  downloads: /downloads
  filebrowser:data/ytptube-downloads: /mnt/filebrowser/ytptube-downloads # when the destination is File Browser and it is installed; also by Clear History when the folder exists
  nextexplorer:data/<location>: /mnt/nextexplorer/YTPTube # the chosen location (YTPTube by default), when the destination is NextExplorer and it is installed; also by Clear History when the location exists
  shared:<volume>: /mnt/volumes/<volume name> # every granted shared volume, read-write or read-only as granted
shared_volumes: true
file_models:
  - store.json
startos_managed_env_vars:
  - YTP_BROWSER_CONTROL_ENABLED
  - YTP_CHECK_FOR_UPDATES
  - YTP_DOWNLOAD_PATH
  - YTP_TEMP_PATH
  - YTP_AUTH_USERNAME
  - YTP_AUTH_PASSWORD
user_settings_env_vars: # only once set by an action
  - YTP_MAX_WORKERS
  - YTP_MAX_WORKERS_PER_EXTRACTOR
  - YTP_RETRY
  - YTP_RETRY_DELAY
  - YTP_AUTO_CLEAR_HISTORY_DAYS
  - YTP_REMOVE_FILES
  - YTP_YTDLP_VERSION
  - YTP_YTDLP_DEBUG
  - YTP_LOG_LEVEL # debug, with YTP_YTDLP_DEBUG
dependencies: [filebrowser, nextexplorer] # optional; only the chosen destination's
interfaces:
  ui: { type: ui, port: 8081 }
actions:
  - reset-admin-password
  - download-destination
  - download-settings
  - ytdlp-settings
  - clear-history
tasks:
  - { action: reset-admin-password, severity: critical }
  - { action: download-destination, severity: important } # while the chosen service is not installed, or the chosen volume is not writable
health_checks:
  - primary
  - shared-volumes # while any volume is granted
  - download-location # alone, while the chosen volume can't be used
```
