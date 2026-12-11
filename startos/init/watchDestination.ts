import { downloadDestination } from '../actions/downloadDestination'
import { destinations, PackageInstalled } from '../destinations'
import { store } from '../fileModels/store.json'
import { i18n } from '../i18n'
import { sdk } from '../sdk'

export const destinationMissingTask = 'destination-missing'

// While the chosen download destination is gone, main either saves to local
// storage (a file manager that is not installed) or does not start YTPTube (a
// shared volume it can no longer write to). Tell the user, and point them at
// the action that picks another destination; clear the prompt once the
// destination is back or the choice changes.
export const watchDestination = sdk.setupOnInit(async (effects) => {
  const destination =
    (await store.read((s) => s.downloadDestination).const(effects)) ?? 'local'

  const reason =
    destination === 'local'
      ? null
      : destination === 'volume'
        ? await (async () => {
            const id = await store.read((s) => s.sharedVolumeId).const(effects)
            const grant = (await sdk.getSharedVolumes(effects).const()).find(
              (v) => v.id === id,
            )
            return grant && !grant.readonly
              ? null
              : i18n(
                  'YTPTube cannot write to the shared volume chosen for downloads, so it is not running. Give it read/write access under Shared Volumes in StartOS, or choose another destination.',
                )
          })()
        : (await new PackageInstalled(
              effects,
              destinations[destination].packageId,
            ).const())
          ? null
          : destination === 'filebrowser'
            ? i18n(
                'File Browser is not installed, so downloads are going to Local Storage. Reinstall it, or choose another destination.',
              )
            : i18n(
                'NextExplorer is not installed, so downloads are going to Local Storage. Reinstall it, or choose another destination.',
              )

  if (!reason) {
    await sdk.action.clearTask(effects, destinationMissingTask)
    return
  }

  await sdk.action.createOwnTask(effects, downloadDestination, 'important', {
    replayId: destinationMissingTask,
    // Running an action clears its task outright, so re-submitting the same
    // missing destination would dismiss the prompt with nothing fixed. With
    // this condition it stays until another destination is chosen; the
    // destination coming back clears it above. The form opens with Local
    // Storage selected.
    when: { condition: 'input-not-matches', once: false },
    input: {
      kind: 'partial',
      accept: (['local', 'volume', 'filebrowser', 'nextexplorer'] as const)
        .filter((d) => d !== destination)
        .map((d) => ({ downloadDestination: { selection: d } })),
      set: { downloadDestination: { selection: 'local' } },
    },
    reason,
  })
})
