import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '2.8.4:0',
  releaseNotes: {
    en_US:
      'Updated YTPTube to 2.8.4, which lets a preset run Toolbox tools automatically on each finished download.',
    es_ES:
      'YTPTube actualizado a 2.8.4, que permite a un preajuste ejecutar herramientas de Toolbox automáticamente en cada descarga terminada.',
    de_DE:
      'YTPTube auf 2.8.4 aktualisiert, sodass eine Voreinstellung Toolbox-Werkzeuge automatisch auf jeden fertigen Download anwenden kann.',
    pl_PL:
      'Zaktualizowano YTPTube do 2.8.4, który pozwala presetowi automatycznie uruchamiać narzędzia Toolbox na każdym ukończonym pobraniu.',
    fr_FR:
      'YTPTube mis à jour vers 2.8.4, qui permet à un préréglage de lancer automatiquement des outils de la Toolbox sur chaque téléchargement terminé.',
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
