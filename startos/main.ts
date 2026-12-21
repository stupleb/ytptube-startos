import type { manifest as filebrowserManifest } from 'filebrowser-quantum-startos/startos/manifest'
import type { manifest as nextexplorerManifest } from 'nextexplorer-startos/startos/manifest'
import {
  Destination,
  destinations,
  PackageInstalled,
  RetryAfter,
} from './destinations'
import { store, StoreType } from './fileModels/store.json'
import { i18n } from './i18n'
import { sdk } from './sdk'
import {
  authUsername,
  defaultVolumeFolder,
  movePathsCommand,
  prepareFolderCommand,
  sharedVolumePath,
  uiPort,
} from './utils'

// Downloads can go to a folder in another service's `data` volume instead of
// YTPTube's own `downloads` volume (see destinations.ts). Only that folder is
// mounted — a subpath mount, created by the host on first use — so YTPTube
// cannot touch the rest of the other service's files. No idmap is needed:
// StartOS applies the same base id-mapping to every volume mount, so on-disk
// uids are shared 1:1 across services, and YTPTube's `app`, File Browser's
// user and NextExplorer's server all run as uid 1000 — files either side
// writes are natively owned by the other. If an image ever changes its uid, an
// `idmap` on the mount ([{ fromId: <their uid>, toId: <ytptube uid> }]) is the
// remedy.

// How long to wait before retrying a destination whose volume was not there
// yet (see below). Doubles per failed attempt, capped, so a long restore does
// not restart YTPTube every half minute; resets once a mount succeeds.
const firstRetryMs = 30_000
const maxRetryMs = 5 * 60_000
let retryMs = firstRetryMs

// The Download Settings and yt-dlp Settings actions' values, as the YTP_*
// variables YTPTube reads at startup. Unset ones are left out so upstream's
// defaults apply. Stable yt-dlp is upstream's default, so it needs no variable.
// Verbose logging needs two: YTP_YTDLP_DEBUG puts yt-dlp in verbose mode, but
// YTPTube logs those lines at DEBUG level, which its default `info` level drops.
const settingsEnv = (
  s: Pick<
    StoreType,
    | 'maxWorkers'
    | 'maxWorkersPerExtractor'
    | 'retry'
    | 'retryDelay'
    | 'autoClearHistoryDays'
    | 'removeFiles'
    | 'ytdlpVersion'
    | 'ytdlpDebug'
  >,
) => {
  const env: Record<string, string> = {}
  const set = (key: string, value: number | boolean | undefined) => {
    if (value !== undefined) env[key] = String(value)
  }
  set('YTP_MAX_WORKERS', s.maxWorkers)
  set('YTP_MAX_WORKERS_PER_EXTRACTOR', s.maxWorkersPerExtractor)
  set('YTP_RETRY', s.retry)
  set('YTP_RETRY_DELAY', s.retryDelay)
  set('YTP_AUTO_CLEAR_HISTORY_DAYS', s.autoClearHistoryDays)
  set('YTP_REMOVE_FILES', s.removeFiles)
  set('YTP_YTDLP_DEBUG', s.ytdlpDebug)
  if (s.ytdlpDebug) env.YTP_LOG_LEVEL = 'debug'
  if (s.ytdlpVersion && s.ytdlpVersion !== 'stable')
    env.YTP_YTDLP_VERSION = s.ytdlpVersion
  return env
}

export const main = sdk.setupMain(async ({ effects }) => {
  console.info(i18n('Starting YTPTube!'))

  // Reactive reads — a change to any of them restarts the daemon so the mount
  // set and env below are re-evaluated.
  const adminPassword = await store.read((s) => s.adminPassword).const(effects)
  const destination =
    (await store.read((s) => s.downloadDestination).const(effects)) ?? 'local'
  // Download Settings and yt-dlp Settings (see those actions).
  const settings = await store
    .read((s) => ({
      maxWorkers: s.maxWorkers,
      maxWorkersPerExtractor: s.maxWorkersPerExtractor,
      retry: s.retry,
      retryDelay: s.retryDelay,
      autoClearHistoryDays: s.autoClearHistoryDays,
      removeFiles: s.removeFiles,
      ytdlpVersion: s.ytdlpVersion,
      ytdlpDebug: s.ytdlpDebug,
    }))
    .const(effects)

  // A destination whose service is not installed would leave downloads in a
  // volume no installed service shows, so fall back to local storage until it
  // is back; init/watchDestination.ts tells the user. PackageInstalled re-runs
  // this only when that service is installed or uninstalled, not when it
  // merely starts or stops.
  const installed =
    (destination === 'filebrowser' || destination === 'nextexplorer') &&
    (await new PackageInstalled(
      effects,
      destinations[destination].packageId,
    ).const())
  if (destination === 'filebrowser' && !installed)
    console.warn(
      i18n(
        'File Browser is not installed, so downloads are going to Local Storage. Reinstall it, or choose another destination.',
      ),
    )
  if (destination === 'nextexplorer' && !installed)
    console.warn(
      i18n(
        'NextExplorer is not installed, so downloads are going to Local Storage. Reinstall it, or choose another destination.',
      ),
    )

  const localMounts = sdk.Mounts.of()
    .mountVolume({
      volume: sdk.volumes.main,
      subpath: null,
      mountpoint: '/config',
      readonly: false,
    })
    .mountVolume({
      volume: sdk.volumes.downloads,
      subpath: null,
      mountpoint: '/downloads',
      readonly: false,
    })

  const remoteMounts = !installed
    ? null
    : destination === 'filebrowser'
      ? localMounts.mountDependency<typeof filebrowserManifest>({
          dependencyId: 'filebrowser',
          volumeId: 'data',
          subpath: destinations.filebrowser.subpath,
          mountpoint: destinations.filebrowser.mountpoint,
          readonly: false,
        })
      : destination === 'nextexplorer'
        ? localMounts.mountDependency<typeof nextexplorerManifest>({
            dependencyId: 'nextexplorer',
            volumeId: 'data',
            subpath:
              (await store
                .read((s) => s.nextexplorerLocation)
                .const(effects)) || destinations.nextexplorer.defaultLocation,
            mountpoint: destinations.nextexplorer.mountpoint,
            readonly: false,
          })
        : null

  let effective: Destination = 'local'
  let sub: ReturnType<typeof sdk.SubContainer.of> | null = null
  if (remoteMounts) {
    const remote = sdk.SubContainer.of(
      effects,
      { imageId: 'ytptube' },
      remoteMounts,
      'ytptube-sub',
    )
    // Materialize here rather than on the setup oneshot's first run. The
    // service counts as installed from the moment its install or restore
    // begins, before its volume exists, and StartOS refuses to mount a volume
    // that doesn't exist. Here it can fall back to local storage and try again
    // later: nothing else re-runs main when that install finishes.
    try {
      await remote.eager()
      sub = remote
      effective = destination
      retryMs = firstRetryMs
    } catch (e) {
      console.warn(
        i18n(
          'The download destination is not ready yet, so downloads are going to Local Storage for now. YTPTube switches over by itself once it is.',
        ),
        e,
      )
      await new RetryAfter(effects, retryMs).const()
      retryMs = Math.min(retryMs * 2, maxRetryMs)
    }
  }
  sub ??= sdk.SubContainer.of(
    effects,
    { imageId: 'ytptube' },
    localMounts,
    'ytptube-sub',
  )

  // Every granted shared volume is mounted under its name, whatever the
  // destination. Granting, revoking, renaming or changing one re-runs main.
  const grants = await sdk.getSharedVolumes(effects).const()
  const unavailable: typeof grants = []
  for (const volume of grants) {
    const outcome = await sub.tryMountSharedVolume({
      id: volume.id,
      mountpoint: sharedVolumePath(volume.name),
      readonly: volume.readonly,
    })
    if (outcome.kind === 'unavailable') unavailable.push(volume)
  }
  const mounted = grants.filter((v) => !unavailable.includes(v))

  // Without the shared volume chosen for downloads YTPTube has nowhere to
  // save, so it is not started; init/watchDestination.ts prompts the user.
  const volumeTarget =
    destination === 'volume'
      ? await store
          .read((s) => ({
            id: s.sharedVolumeId,
            folder: s.sharedVolumeFolder || defaultVolumeFolder,
          }))
          .const(effects)
      : null
  const grant = grants.find((v) => v.id === volumeTarget?.id)
  if (volumeTarget) {
    const problem = !grant
      ? i18n(
          'YTPTube no longer has access to the shared volume chosen for downloads, so it is not running. Give it access again under Shared Volumes in StartOS, or run Select Download Destination to choose another place.',
        )
      : grant.readonly
        ? i18n(
            'YTPTube has read-only access to ${name}, so it is not running. Change the access to read/write in StartOS, or run Select Download Destination to choose another place.',
            { name: grant.name },
          )
        : unavailable.includes(grant)
          ? i18n(
              '${name} is not available, so YTPTube is not running. It starts once the volume is available again.',
              { name: grant.name },
            )
          : null
    if (problem) {
      console.warn(problem)
      return sdk.Daemons.of(effects).addHealthCheck('download-location', {
        ready: {
          display: i18n('Download Location'),
          gracePeriod: 0,
          trigger: async function* () {
            yield
          },
          fn: () => ({ result: 'failure', message: problem }),
        },
        requires: [],
      })
    }
    effective = 'volume'
  }

  const volumeRoot = grant ? sharedVolumePath(grant.name) : null
  const downloadPath =
    effective === 'local'
      ? '/downloads'
      : effective === 'volume'
        ? `${volumeRoot}/${volumeTarget!.folder}`
        : destinations[effective].mountpoint

  // Setup oneshot (runs as root before the daemon). YTPTube's image runs as the
  // unprivileged `app` user and its entrypoint aborts unless its config and
  // download paths are writable. A destination folder is created root-owned by
  // the host on first mount, so hand it to `app`; the other service's user is
  // the same uid, so both services own it. The chmod also strips the
  // world-writable bit that installs of older versions of this package left on
  // the File Browser folder.
  const setupScript =
    effective === 'local'
      ? 'chown -R app:app /config /downloads'
      : effective === 'volume'
        ? 'chown -R app:app /config'
        : `chown -R app:app /config && chown app:app '${downloadPath}' && chmod 755 '${downloadPath}'`

  return sdk.Daemons.of(effects)
    .addOneshot('setup', {
      subcontainer: sub,
      exec: {
        fn: async (sub) => {
          await sub.execFail(['sh', '-c', setupScript], {
            user: 'root',
            timeout: null,
          })
          if (effective === 'volume')
            await sub.execFail(
              prepareFolderCommand(volumeRoot!, volumeTarget!.folder),
              { user: 'root' },
            )
          const applied = await store.read((s) => s.appliedDownloadPath).once()
          if (applied && applied !== downloadPath) {
            const moved = await sub.execFail(
              movePathsCommand(applied, downloadPath),
              { user: 'app', timeout: null },
            )
            if (String(moved.stdout).trim())
              console.info(String(moved.stdout).trim())
          }
          if (applied !== downloadPath)
            await store.merge(effects, { appliedDownloadPath: downloadPath })
          return null
        },
      },
      requires: [],
    })
    .addDaemon('primary', {
      subcontainer: sub,
      // Image ENTRYPOINT (`tini -g -- /entrypoint.sh`) + default CMD, run as
      // the image's `app` user. The entrypoint hands off to the image's
      // start-services script, which runs YTPTube alongside the bundled bgutil
      // YouTube PO-token server (Deno, :4416) and stops both if either exits.
      // We override the download path (and, for a shared volume, File Browser
      // or NextExplorer, the temp path, so large in-progress files don't fill the ephemeral
      // rootfs), and layer on StartOS-appropriate defaults:
      //   - BROWSER_CONTROL_ENABLED: rename/delete/move/mkdir in the built-in
      //     file manager (off upstream by default).
      //   - CHECK_FOR_UPDATES off: StartOS manages package updates.
      //   - AUTH_*: the password Reset Admin Password stored, which seeds the account on first boot.
      // Note: the in-app terminal (YTP_CONSOLE_ENABLED) is intentionally left
      // off — it executes commands and is a remote-exec surface.
      exec: {
        command: sdk.useEntrypoint(),
        // Launch the entrypoint as the subcontainer's PID 1. That entrypoint is
        // tini, which otherwise warns on every start that it is not PID 1. The
        // setup oneshot is unaffected: it exits before this daemon starts.
        runAsInit: true,
        env: {
          YTP_BROWSER_CONTROL_ENABLED: 'true',
          YTP_CHECK_FOR_UPDATES: 'false',
          YTP_DOWNLOAD_PATH: downloadPath,
          ...(effective !== 'local' ? { YTP_TEMP_PATH: downloadPath } : {}),
          ...(adminPassword
            ? {
                YTP_AUTH_USERNAME: authUsername,
                YTP_AUTH_PASSWORD: adminPassword,
              }
            : {}),
          // User settings; anything unset keeps upstream's default.
          ...settingsEnv(settings ?? {}),
        },
      },
      // Don't report ready until a database-backed endpoint answers. YTPTube
      // opens its HTTP port BEFORE its SQLite connection finishes initializing
      // (the DB connects asynchronously on the STARTED event), so a port-only
      // check goes green too early — the user opens the UI and hits "Failed to
      // load configuration" during that window.
      //
      // `/api/auth/status` is public and counts rows in the users table, so it
      // proves the database is up without sending credentials. That matters
      // since upstream 2.7.0: the account lives in the database and the user
      // can change their own username and password in the app, which would
      // leave any credentialed probe of ours authenticating with stale details
      // and reporting a healthy service as broken.
      ready: {
        display: i18n('Web Interface'),
        gracePeriod: 60_000,
        fn: async () => {
          const ok = {
            result: 'success',
            message: i18n('The web interface is ready'),
          } as const
          const notOk = {
            result: 'failure',
            message: i18n('The web interface is not ready'),
          } as const
          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 5_000)
          try {
            const res = await fetch(
              `http://localhost:${uiPort}/api/auth/status`,
              { signal: controller.signal },
            )
            return res.ok ? ok : notOk
          } catch {
            return notOk
          } finally {
            clearTimeout(timer)
          }
        },
      },
      requires: ['setup'],
    })
    .addHealthCheck('shared-volumes', () =>
      grants.length
        ? {
            ready: {
              display: i18n('Shared Volumes'),
              gracePeriod: 0,
              trigger: async function* () {
                yield
              },
              fn: () =>
                unavailable.length
                  ? {
                      result: 'failure' as const,
                      message: i18n('Not available: ${names}', {
                        names: unavailable.map((v) => v.name).join(', '),
                      }),
                    }
                  : {
                      result: 'success' as const,
                      message: i18n('Available under /mnt/volumes: ${names}', {
                        names: mounted.map((v) => v.name).join(', '),
                      }),
                    },
            },
            requires: [],
          }
        : null,
    )
})
