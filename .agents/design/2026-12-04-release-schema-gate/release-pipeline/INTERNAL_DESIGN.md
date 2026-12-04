# Implementazione pipeline

Actions: verify con PostgreSQL18 isolato e ruolo locale esistente; migrate con segreti solo sullo step `release:database`; release dopo migrate. Pnpm 10.33.0 e Node24, action e CLI fissati a versioni/commit. Vercel pull/build/prebuilt --prod --skip-domain; verificare il progetto collegato prima di build. Nessun caricamento di cartelle .vercel o environment come artefatti. Manifest locale con soli identificatori. CLI inspect JSON per metadati e promozione esplicita, senza force.

Il coordinatore riceve port per test indipendenti e fallisce prima di qualsiasi promote se un controllo non passa. Solo il wrapper CLI possiede token e processi, con output errori sanitizzati. Il manifest non è considerato fidato: rivalidare prima della promozione. Ultima lettura main prima del primo cambio alias. Promozioni sequenziali per tenere API prima dei consumer.
