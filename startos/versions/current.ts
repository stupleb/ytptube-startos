import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '2.8.6:0',
  releaseNotes: {
    en_US:
      'Updated YTPTube to 2.8.6. Download Settings can now wait before retrying a failed download.',
    es_ES:
      'YTPTube actualizado a 2.8.6. Los ajustes de descarga ahora pueden esperar antes de reintentar una descarga fallida.',
    de_DE:
      'YTPTube auf 2.8.6 aktualisiert. Die Download-Einstellungen können jetzt vor einem erneuten Versuch eines fehlgeschlagenen Downloads warten.',
    pl_PL:
      'Zaktualizowano YTPTube do 2.8.6. Ustawienia pobierania mogą teraz czekać przed ponowieniem nieudanego pobrania.',
    fr_FR:
      'YTPTube mis à jour vers 2.8.6. Les paramètres de téléchargement peuvent désormais attendre avant de réessayer un téléchargement échoué.',
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
