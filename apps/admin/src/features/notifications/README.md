# Notifiche Admin

Contratto UI condiviso per richiedere toast accessibili. Le feature importano `useAdminToast` da questo entry point; la composizione fornisce il provider e possiede presentazione, durata e coda delle notifiche. Nessuna dipendenza dalla composizione o persistenza.

`useAdminToastTarget` permette al modal di ospitare la coda nello stesso livello interattivo del dialog nativo: il provider della composizione conserva stato, durata e annunci e riporta la coda nella pagina alla chiusura. Il riordino extra usa questo contratto per mostrare gli esiti di salvataggio anche a modal aperto.

Verifica con la suite Admin `admin-toast.test.tsx` e `pnpm architecture:check`.
