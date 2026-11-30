import type { GroupContext, GroupSnapshot, IndividualLine } from "@pizzaos/domain";

/** Stub del contratto delle transizioni, documentazione SDD. */
export interface GroupTransitionInput { revision: number; idempotencyKey: string; }
/** Uscita rimane pendente fino al rimborso riuscito; nessun contributo viene copiato nell’individuale. */
export interface GroupExitState { exitStatus?: "refund_pending" | "refund_failed"; }


/** Append confermato e idempotente al contributo personale già esistente. */
export interface GroupTransferInput extends GroupTransitionInput { lines: IndividualLine[]; }

export interface SingleCartTransitions {
  /** Invitato: elimina contributo e partecipazione; con quota pagata attende il rimborso riuscito. */
  leave(id: string, input: GroupTransitionInput): Promise<GroupContext>;
  /** Creatore: annulla prima dell’invio, conserva lo storico e richiede i rimborsi degli anticipi. */
  cancel(id: string, input: GroupTransitionInput): Promise<GroupSnapshot>;
  /** Aggiunge al proprio contributo modificabile; lo stesso input/chiave non aggiunge due volte. */
  transfer(id: string, input: GroupTransferInput): Promise<GroupSnapshot>;
}
