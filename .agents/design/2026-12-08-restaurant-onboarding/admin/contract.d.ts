/**
 * Ingressi relativi all'host admin. I percorsi operativi della sede conservano
 * il valore di sede durante la navigazione del super admin.
 */
export type AdminRestaurantRoute =
  | "/registrazione"
  | "/piattaforma"
  | `/operazioni?sede=${string}`
  | `/operazioni/integrazioni?sede=${string}`
  | `/operazioni/abbonamento?sede=${string}`;
