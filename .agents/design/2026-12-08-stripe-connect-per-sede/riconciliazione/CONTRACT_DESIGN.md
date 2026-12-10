# Contratto pubblico

Le API esistenti di recupero ordine/gruppo, rimborso e mancia mantengono forma, permessi, revisione e semantica dei risultati. Le notifiche Stripe hanno due destinazioni distinte per origine degli eventi.

```ts
interface StripeEventAcceptance {
  /** Verifica la firma sul body originale e riconcilia gli eventi della piattaforma. */
  platform(rawBody: Uint8Array, signature: string): Promise<void>;
  /** Verifica firma, ambiente e conto e riconcilia eventi del conto connesso. */
  connected(rawBody: Uint8Array, signature: string): Promise<void>;
}
```

La destinazione Connect accetta eventi firmati per conto e ambiente della transazione. La risposta di successo segue la riconciliazione o l’ammissione durevole del lavoro. Gli eventi duplicati non producono nuove modifiche economiche. Un evento valido che appartiene a un altro conto non può modificare il tentativo. Un errore temporaneo consente il retry del medesimo evento. Il rimborso espone l’esito storico o quello confermato dal conto titolare.
