import { IMPOSSIBLE, VersionInfo } from '@start9labs/start-sdk'

export const current = VersionInfo.of({
  version: '2.8.4:1',
  releaseNotes: {
    en_US:
      'Select Download Destination can save downloads on a StartOS shared volume. Downloads waiting in the queue move with a change of destination.',
    es_ES:
      'Seleccionar destino de descarga puede guardar las descargas en un volumen compartido de StartOS. Las descargas que esperan en la cola se mueven al cambiar de destino.',
    de_DE:
      'Download-Ziel auswählen kann Downloads auf einem freigegebenen StartOS-Volume speichern. Downloads, die noch in der Warteschlange stehen, ziehen beim Wechsel des Ziels mit um.',
    pl_PL:
      'Wybierz miejsce docelowe pobierania może zapisywać pobrania na współdzielonym woluminie StartOS. Pobrania czekające w kolejce przenoszą się razem ze zmianą miejsca docelowego.',
    fr_FR:
      'Sélectionner la destination de téléchargement peut enregistrer les téléchargements sur un volume partagé de StartOS. Les téléchargements en attente dans la file suivent un changement de destination.',
  },
  migrations: {
    up: async ({ effects }) => {},
    down: IMPOSSIBLE,
  },
})
