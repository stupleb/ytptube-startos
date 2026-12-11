import type { manifest as filebrowserManifest } from 'filebrowser-quantum-startos/startos/manifest'
import type { manifest as nextexplorerManifest } from 'nextexplorer-startos/startos/manifest'
import { destinations, RemoteDestination } from '../destinations'
import { store } from '../fileModels/store.json'
import { i18n } from '../i18n'
import { sdk } from '../sdk'
import { dbFile, defaultVolumeFolder, sharedVolumePath } from '../utils'

const remotes = ['filebrowser', 'nextexplorer'] as const

const locationName = (d: 'local' | 'volume' | RemoteDestination) =>
  d === 'local'
    ? i18n('Local Storage')
    : d === 'volume'
      ? i18n('Shared Volume')
      : d === 'filebrowser'
        ? i18n('File Browser')
        : i18n('NextExplorer')

const formatSize = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
    : bytes >= 1024 ** 2
      ? `${Math.round(bytes / 1024 ** 2)} MB`
      : `${Math.round(bytes / 1024)} KB`

// Emergency wipe: every file YTPTube has downloaded, wherever it went, plus
// everything that records what was downloaded: the history, the download
// archive (every built-in preset passes --download-archive, so it lists each
// video), the Toolbox's jobs and the logs. Scheduled tasks are switched off
// rather than deleted: with the archive gone, a task left on would download
// everything it covers again on its next run. The account, presets, conditions, notifications
// and Toolbox tools are kept.
//
// It runs with YTPTube stopped, so nothing holds the database or writes new
// files while they are removed. It clears every destination, not only the
// current one: YTPTube itself only ever looks for files under the current
// download path, so after a switch of destination the files it saved earlier
// are out of its reach.
export const clearHistory = sdk.Action.withoutInput(
  // id
  'clear-history',

  // metadata
  async ({ effects }) => ({
    name: i18n('Clear History'),
    description: i18n(
      'Erase the download history and every file YTPTube has downloaded',
    ),
    warning: i18n(
      "This permanently deletes everything in YTPTube's own storage, in its folder in File Browser, in the ${location} location in NextExplorer and in the ${folder} folder on the chosen shared volume, along with the download history, the download archive and the logs. Scheduled tasks are switched off, not deleted. Your account, presets and settings are kept, and existing StartOS backups are not touched. This cannot be undone.",
      {
        location:
          (await store.read((s) => s.nextexplorerLocation).const(effects)) ||
          destinations.nextexplorer.defaultLocation,
        folder:
          (await store.read((s) => s.sharedVolumeFolder).const(effects)) ||
          defaultVolumeFolder,
      },
    ),
    allowedStatuses: 'only-stopped',
    group: null,
    visibility: 'enabled',
  }),

  // execution
  async ({ effects }) => {
    // Only file managers that are installed: StartOS refuses to mount the
    // volume of one that isn't.
    const installed = new Set(await effects.getInstalledPackages())
    const candidates = remotes.filter((d) =>
      installed.has(destinations[d].packageId),
    )

    // Which of them hold YTPTube's folder. Look with the whole volume mounted
    // read-only: mounting the folder itself read-write creates it where it is
    // missing, which in NextExplorer would add an empty location.
    const subpaths = {
      filebrowser: destinations.filebrowser.subpath,
      nextexplorer:
        (await store.read((s) => s.nextexplorerLocation).once()) ||
        destinations.nextexplorer.defaultLocation,
    }
    let probeMounts = sdk.Mounts.of()
    if (candidates.includes('filebrowser'))
      probeMounts = probeMounts.mountDependency<typeof filebrowserManifest>({
        dependencyId: 'filebrowser',
        volumeId: 'data',
        subpath: null,
        mountpoint: '/probe/filebrowser',
        readonly: true,
      })
    if (candidates.includes('nextexplorer'))
      probeMounts = probeMounts.mountDependency<typeof nextexplorerManifest>({
        dependencyId: 'nextexplorer',
        volumeId: 'data',
        subpath: null,
        mountpoint: '/probe/nextexplorer',
        readonly: true,
      })
    const present: RemoteDestination[] = !candidates.length
      ? []
      : await sdk.SubContainer.withTemp(
          effects,
          { imageId: 'ytptube' },
          probeMounts,
          'clear-history-probe',
          async (sub) => {
            const found: RemoteDestination[] = []
            for (const d of candidates) {
              const dir = `/probe/${d}/${subpaths[d]}`
              if ((await sub.exec(['test', '-d', dir])).exitCode === 0)
                found.push(d)
            }
            return found
          },
        )

    // YTPTube's own volumes, plus only its folder in each file manager that
    // has one, so the deletions below cannot reach anything else.
    let mounts = sdk.Mounts.of()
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
    if (present.includes('filebrowser'))
      mounts = mounts.mountDependency<typeof filebrowserManifest>({
        dependencyId: 'filebrowser',
        volumeId: 'data',
        subpath: subpaths.filebrowser,
        mountpoint: destinations.filebrowser.mountpoint,
        readonly: false,
      })
    if (present.includes('nextexplorer'))
      mounts = mounts.mountDependency<typeof nextexplorerManifest>({
        dependencyId: 'nextexplorer',
        volumeId: 'data',
        subpath: subpaths.nextexplorer,
        mountpoint: destinations.nextexplorer.mountpoint,
        readonly: false,
      })
    const folders: {
      name: 'local' | 'volume' | RemoteDestination
      path: string
    }[] = [
      { name: 'local', path: '/downloads' },
      ...present.map((d) => ({ name: d, path: destinations[d].mountpoint })),
    ]

    // The chosen shared volume's folder, when YTPTube can write to it.
    const volume = await store
      .read((s) => ({
        id: s.sharedVolumeId,
        folder: s.sharedVolumeFolder || defaultVolumeFolder,
      }))
      .once()
    const grant = (await sdk.getSharedVolumes(effects).once()).find(
      (v) => v.id === volume?.id && !v.readonly,
    )

    const summary = await sdk.SubContainer.withTemp(
      effects,
      { imageId: 'ytptube' },
      mounts,
      'clear-history',
      async (sub) => {
        if (grant && volume) {
          const root = sharedVolumePath(grant.name)
          const outcome = await sub.tryMountSharedVolume({
            id: grant.id,
            mountpoint: root,
            readonly: false,
          })
          const path = `${root}/${volume.folder}`
          // Only a real folder: a symlink anywhere on the way could lead out of the volume.
          if (
            outcome.kind !== 'unavailable' &&
            String((await sub.exec(['realpath', '-e', path])).stdout).trim() ===
              path &&
            (await sub.exec(['test', '-d', path])).exitCode === 0
          )
            folders.push({ name: 'volume', path })
        }
        let files = 0
        let bytes = 0
        for (const { path } of folders) {
          const sizes = await sub.execFail(
            ['find', path, '-type', 'f', '-printf', '%s\\n'],
            { timeout: null },
          )
          for (const line of String(sizes.stdout).split('\n')) {
            if (!line.trim()) continue
            files += 1
            bytes += Number(line) || 0
          }
          // Everything inside the folder; the folder itself stays.
          await sub.execFail(['find', path, '-mindepth', '1', '-delete'], {
            timeout: null,
          })
        }

        let entries = 0
        let tasks = 0
        if ((await sub.exec(['test', '-f', dbFile])).exitCode === 0) {
          const sqlite = (sql: string) =>
            // As the image's own user, so the database's side files stay
            // owned by the account the daemon runs as.
            sub.execFail(['sqlite3', '-bail', dbFile, sql], {
              user: 'app',
              timeout: null,
            })
          const counts = await sqlite(
            "select count(*) from history; select count(*) from tasks where enabled = 1; select count(*) from sqlite_master where type = 'table' and name = 'toolbox_jobs';",
          )
          let toolbox = 0
          ;[entries, tasks, toolbox] = String(counts.stdout)
            .trim()
            .split('\n')
            .map((n) => Number(n) || 0)
          // VACUUM rewrites the file, so the deleted rows do not linger in
          // free pages.
          await sqlite(
            `delete from history; ${toolbox ? 'delete from toolbox_jobs; ' : ''}update tasks set enabled = 0 where enabled = 1; vacuum;`,
          )
        }

        await sub.execFail(['rm', '-f', '/config/archive.log'])
        if ((await sub.exec(['test', '-d', '/config/logs'])).exitCode === 0)
          await sub.execFail(
            ['find', '/config/logs', '-mindepth', '1', '-delete'],
            { timeout: null },
          )

        return { files, bytes, entries, tasks }
      },
    )

    const message = [
      i18n(
        'History entries deleted: ${entries}. Files deleted: ${files} (${size}), from ${locations}. The download archive and logs were erased.',
        {
          entries: summary.entries,
          files: summary.files,
          size: formatSize(summary.bytes),
          locations: folders.map((f) => locationName(f.name)).join(', '),
        },
      ),
      ...(summary.tasks
        ? [
            i18n(
              'Scheduled tasks switched off: ${tasks}. Turn them back on in YTPTube when you want them to run again.',
              { tasks: summary.tasks },
            ),
          ]
        : []),
    ].join(' ')

    return {
      version: '1',
      title: i18n('History Cleared'),
      message,
      result: null,
    }
  },
)
