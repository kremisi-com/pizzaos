# Contratto pubblico della presentazione

Entry esistente: OrderSlotSelect della feature individual-ordering, condiviso dal gruppo.

```ts
interface Props {
  store: IndividualStore | null;
  value: string | null;
  flexibleSlotId?: string;
  onChange(value: string | null, flexibleSlotId?: string): void;
  onFocus?: () => void;
  detailed?: boolean;
}
```

IndividualStore e IndividualSlot provengono da @pizzaos/domain. In modalità dettagliata il select Quando? espone le tre modalità, i radio espongono gli slot; Cambia data è un pulsante e il pannello è un dialog con nome Cambia data. Il fuso predefinito è Europe/Rome. null senza flexibleSlotId è la scelta canonica Appena possibile. Stringa vuota come value è una scelta incompleta non verificabile: Scegli orario chiama onChange(""); Orario flessibile chiama onChange("", ""). Una coppia scelta chiama onChange(primoId, secondoId); una scelta singola chiama onChange(id), ASAP onChange(null). Il cambio giorno chiama il callback incompleto della modalità corrente, conserva la modalità e aggiorna la data locale. Il servizio rifiuta stringhe vuote; i caller disabilitano la verifica finché la selezione non è completa.

Esempio: selezionare Scegli orario e il radio 12:00–12:30 del 2 dicembre passa al callback l'id di quella finestra. Cambia data → Domani, 3 dicembre rende visibili solo gli slot del 3 dicembre. Singole complete e finestre terminate non possono diventare selezioni valide; una coppia resta selezionabile se almeno una delle due finestre ha posti. Chiudere con Escape conserva i dati.
