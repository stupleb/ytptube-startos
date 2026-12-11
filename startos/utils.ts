// Here we define any constants or functions that are shared by multiple components
// throughout the package codebase. This file will be unnecessary for many packages.

import { i18n } from './i18n'
import { sdk } from './sdk'

export const uiPort = 8081

// The username for YTPTube's built-in auth. The password is generated on
// install and stored in store.json; both are injected as YTP_AUTH_* env vars.
export const authUsername = 'admin'

// YTPTube's SQLite database, inside the `main` volume (YTP_CONFIG_PATH).
export const dbFile = '/config/ytptube.db'

// Just the config volume, for one-off tasks that need the database without the
// download paths (see actions/resetAdminPassword.ts).
export const configMounts = sdk.Mounts.of().mountVolume({
  volume: sdk.volumes.main,
  subpath: null,
  mountpoint: '/config',
  readonly: false,
})

// Start9's convention: every granted shared volume is mounted under its name.
export const sharedVolumePath = (name: string) => `/mnt/volumes/${name}`

export const defaultVolumeFolder = 'ytptube'

export const folderPattern = {
  regex: '^(?!/)(?!(?:.*/)?\\.\\.(?:/.*)?$)(?!\\s*$).+$',
  description: i18n('Cannot start with a slash or contain a .. folder'),
}

// Refuses a symlink below the volume root; a CIFS volume refuses the chown and is world-writable.
const prepareFolderScript = `
import os, sys
root, rel = sys.argv[1], sys.argv[2]
path = root
for part in [p for p in rel.split('/') if p]:
    path = os.path.join(path, part)
    if os.path.islink(path):
        sys.exit(f'Cannot prepare {path}: it is a symbolic link')
    if not os.path.isdir(path):
        os.mkdir(path, 0o755)
try:
    os.chown(path, 1000, 1000)
except PermissionError:
    pass
`

export const prepareFolderCommand = (root: string, folder: string) => [
  '/opt/python/bin/python',
  '-c',
  prepareFolderScript,
  root,
  folder,
]

// YTPTube resumes a queued download from the absolute folders it recorded.
const movePathsScript = `
import os, sqlite3, sys
db, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
if os.path.exists(db):
    c = sqlite3.connect(db)
    if c.execute("select 1 from sqlite_master where type = 'table' and name = 'history'").fetchone():
        moved = 0
        with c:
            for key in ('download_dir', 'temp_dir'):
                field = '$.' + key
                moved += c.execute(
                    "update history set data = json_set(data, ?, ? || substr(json_extract(data, ?), length(?) + 1)) "
                    "where type = 'queue' and (json_extract(data, ?) = ? or substr(json_extract(data, ?), 1, length(?) + 1) = ? || '/')",
                    (field, new, field, old, field, old, field, old, old),
                ).rowcount
        if moved:
            print(f'Moved {moved} queued download paths from {old} to {new}')
`

export const movePathsCommand = (old: string, current: string) => [
  '/opt/python/bin/python',
  '-c',
  movePathsScript,
  dbFile,
  old,
  current,
]
