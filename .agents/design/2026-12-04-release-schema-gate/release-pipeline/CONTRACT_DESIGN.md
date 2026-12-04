# Contratto del coordinamento

Entry point `scripts/pilot-release.mjs`, funzioni importabili senza effetti collaterali:

```ts
interface Deployment {
  id: string; url: string; projectId: string; teamId: string; sha: string;
  target: string; ready: boolean;
}
interface ReleaseManifest { sha: string; deployments: Deployment[] }
interface ReleasePorts {
  currentSha(): Promise<string>;
  stage(project: { name: string; id: string; directory: string }, sha: string): Promise<Deployment>;
  inspect(id: string): Promise<Deployment>;
  verifySchema(): Promise<void>;
  promote(deployment: Deployment): Promise<void>;
}
export function stageRelease(sha: string, ports: ReleasePorts): Promise<ReleaseManifest>;
export function publishRelease(manifest: ReleaseManifest, ports: ReleasePorts): Promise<void>;
```

Set fisso autorizzato nel team `team_M14VXbjls2dn0dVDy6y7VSZK`:

- pizzaos-api / prj_01XINfSPgNT78cwfwq34z62SyDbg / services/checkout-api
- pizzaos-admin / prj_KzbNoKFKlPO2c8VhzHi5pfDCxDuO / apps/admin
- pizzaos-client / prj_0qkFSagSHGAOMNrtRIRdRlQb1GmE / apps/client
- pizzaos-landing / prj_yyR1GmNDbfdtbR6ssqOgqUB15Te8 / apps/landing

SHA non valida o diversa da currentSha rifiutata. URL soltanto HTTPS con host deployment `.vercel.app`, senza credenziali, query, fragment o path diversi da `/`; ID deployment non vuoto. Le riletture devono confermare lo stesso ID/progetto/team/SHA/URL del manifest. Metadati nulli/malformati devono essere rifiutati. Errori safe; nessun contratto su testo preciso. Le funzioni non recuperano automaticamente operazioni fallite.
