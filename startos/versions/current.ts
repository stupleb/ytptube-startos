import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '2.8.5:0',
  releaseNotes: {
    en_US:
      'Updated YTPTube to 2.8.5, which adds color themes and fixes video playback on iPhone and iPad.',
    es_ES:
      'YTPTube actualizado a 2.8.5, que añade temas de color y corrige la reproducción de vídeo en iPhone y iPad.',
    de_DE:
      'YTPTube auf 2.8.5 aktualisiert, das Farbthemen hinzufügt und die Videowiedergabe auf iPhone und iPad behebt.',
    pl_PL:
      'Zaktualizowano YTPTube do 2.8.5, który dodaje motywy kolorystyczne i naprawia odtwarzanie wideo na iPhonie i iPadzie.',
    fr_FR:
      'YTPTube mis à jour vers 2.8.5, qui ajoute des thèmes de couleur et corrige la lecture vidéo sur iPhone et iPad.',
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
