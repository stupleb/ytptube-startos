import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '2.8.3:0',
  releaseNotes: {
    en_US:
      'Updated YTPTube to 2.8.3, which lets each preset limit how many of its downloads run at once.',
    es_ES:
      'YTPTube actualizado a 2.8.3, que permite a cada preajuste limitar cuántas de sus descargas se ejecutan a la vez.',
    de_DE:
      'YTPTube auf 2.8.3 aktualisiert, sodass jede Voreinstellung begrenzen kann, wie viele ihrer Downloads gleichzeitig laufen.',
    pl_PL:
      'Zaktualizowano YTPTube do 2.8.3, który pozwala każdemu presetowi ograniczyć, ile jego pobrań działa jednocześnie.',
    fr_FR:
      'YTPTube mis à jour vers 2.8.3, qui permet à chaque préréglage de limiter le nombre de ses téléchargements simultanés.',
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
