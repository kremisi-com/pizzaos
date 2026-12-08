# Verifiche della gestione abbonamento

Il comportamento approvato è nella [specifica F20](../../product-definition/flows/restaurant-onboarding.md#abbonamento-e-controllo-della-piattaforma).

- Le prove amministrative coprono la visibilità per ruolo, la conferma del rinnovo, la risposta persa, il cambio sede e la conferma esplicita di una verifica 3D Secure già avviata.
- La suite HTTP con PostgreSQL 18 locale e Stripe simulato copre associabilità dei documenti, permessi, scadenze, scritture concorrenti, recupero IVA e riconciliazione della fattura dopo il pagamento.
- La prova Playwright sull’host admin copre il percorso da registrazione ad Abbonamento, consultazione PDF, disdetta e ripristino del rinnovo. Le altre prove mirate coprono la visita super admin nella sede e la console.
- Migrazione e contratto PostgreSQL verificano la tabella delle modifiche IVA. Il reset del database test la conserva insieme al canone della sede mantenuta.

Le prove locali usano Stripe simulato. Il pagamento e l’autenticazione con il provider Stripe test esterno richiedono un collaudo separato.
