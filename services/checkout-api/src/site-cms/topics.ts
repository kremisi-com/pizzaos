import { defaultSiteContent, type SiteContent, type TopicPage } from "@pizzaos/domain";

// Initial editorial drafts only. Publishing and subsequent edits belong to the CMS.
function topic(
  page: Pick<TopicPage, "id" | "slug" | "title" | "description" | "intro" | "related">,
  image: string,
  alt: string,
  sections: [string, string][],
  faq: [string, string][],
): TopicPage {
  return {
    ...page,
    visible: false,
    seoTitle: page.title + " | PizzaOS",
    sections: sections.map(([title, text], i) => ({
      title, text, image: i ? "" : "/images/" + image, alt: i ? "" : alt,
    })),
    faq: faq.map(([question, answer]) => ({ question, answer })),
  };
}

const initialTopics: TopicPage[] = [
  topic({
    id: "asporto", slug: "gestionale-pizzeria-asporto",
    title: "Gestionale per pizzerie d’asporto",
    description: "Scopri come PizzaOS organizza ordini da asporto, orari di ritiro e comande tra banco e cucina.",
    intro: "Una famiglia ordina quattro pizze per le otto. Chi è al banco deve sapere quando saranno pronte e chi è al forno deve conoscere le varianti. Con PizzaOS, entrambi seguono lo stesso ordine.",
    related: ["forno", "ordini", "online"],
  }, "margherita.jpg", "Pizza margherita pronta per il ritiro", [
    ["Dal menu all’orario di ritiro", "Il cliente sceglie le pizze dal menu online, indica le modifiche e seleziona il ritiro in pizzeria. Vede le fasce disponibili prima di confermare. Per l’asporto non deve inserire un indirizzo di consegna."],
    ["Una comanda per la cucina", "Se una pizza è senza mozzarella, la modifica accompagna il prodotto nella comanda. In cucina la squadra vede cosa preparare e per quale fascia. Il banco segue l’avanzamento senza dover chiedere ogni volta al pizzaiolo."],
    ["Il passaggio al banco", "Quando i reparti hanno completato la preparazione, l’ordine è pronto. Al ritiro l’operatore controlla il riferimento, verifica il pagamento e chiude l’ordine. Le pizze ancora da ritirare restano distinte da quelle già consegnate al cliente."],
  ], [
    ["Per un ordine da asporto serve un rider?", "No. Il cliente ritira in sede e l’operatore completa l’ordine al banco."],
    ["Posso ricevere ordini anche con il forno pieno?", "Se la fascia richiesta ha esaurito la capacità, il cliente può scegliere un altro orario disponibile."],
  ]),
  topic({
    id: "ordini", slug: "gestione-ordini-pizzeria",
    title: "Gestione ordini in pizzeria",
    description: "Segui le comande in PizzaOS dalla presa in carico alla preparazione, fino al ritiro in sede o alla consegna.",
    intro: "Due pizze, un fritto e una bibita arrivano insieme al cliente, anche se li preparano persone diverse. PizzaOS mantiene il riferimento dell’ordine mentre ogni reparto segue la propria parte.",
    related: ["asporto", "forno", "consegne"],
  }, "smista.png", "Una comanda suddivisa tra i reparti della pizzeria", [
    ["Parti dall’orario promesso", "Per un ritiro conta quando il cliente arriverà al banco. Per una consegna occorre lasciare tempo al tragitto. La Visualizzazione Operativa aiuta a leggere le lavorazioni in funzione dell’orario a cui devono essere pronte."],
    ["Segui i reparti", "Il forno prepara le pizze con le varianti richieste. Chi prepara il resto dell’ordine conferma il proprio lavoro. Se mancano ancora i fritti, la conferma del forno da sola non rende pronto l’intero ordine."],
    ["Distingui preparazione e uscita", "Al termine della preparazione, gli ordini da ritirare restano al banco. Per quelli a domicilio la squadra segue la partenza e la consegna. A fine servizio puoi distinguere gli ordini completati da quelli ancora aperti."],
  ], [
    ["Dove controllo le modifiche a una pizza?", "Nella comanda del prodotto puoi leggere le scelte effettuate dal cliente prima di prepararlo."],
    ["Stampa e display di reparto sono già disponibili?", "Il catalogo li indica in arrivo con Grow. La Visualizzazione Operativa permette di seguire il lavoro dei reparti."],
  ]),
  topic({
    id: "forno", slug: "gestione-forno-pizzeria",
    title: "Gestione del forno e delle fasce orarie",
    description: "Organizza il lavoro del forno con PizzaOS. Imposta la capacità della cucina e mostra ai clienti gli orari disponibili.",
    intro: "Alle 20:30 restano due posti per le pizze. Arriva un ordine da quattro. La scelta dell’orario deve tenere conto di tutto il carrello e del lavoro già in cucina.",
    related: ["asporto", "ordini", "consegne"],
  }, "diavolita.jpg", "Pizza appena sfornata", [
    ["Imposta il ritmo della cucina", "Definisci i reparti e quanto riescono a preparare in un intervallo di tempo. Considera i lotti di cottura, gli addetti e le lavorazioni che condividono le stesse risorse. Un solo forno serve anche gli ordini destinati ai rider."],
    ["Proponi una fascia che abbia posto", "Nell’esempio, se alle 20:45 c’è spazio per quattro pizze, il cliente può scegliere quella fascia. Un ordine da quattro occupa più capacità di uno da due, anche se al banco entrambi valgono una sola comanda."],
    ["Coordina il ritiro con le partenze", "Per il ritiro la cucina lavora in vista dell’arrivo del cliente. Per una consegna deve finire prima che parta il rider. Valuta insieme i due carichi quando imposti le regole del sabato sera."],
  ], [
    ["Il limite riguarda il numero di ordini?", "Il carico dipende dai prodotti e dalla capacità configurata per prepararli. Il canone non impone un tetto mensile agli ordini."],
    ["PizzaOS controlla fisicamente il forno?", "Il gestionale pianifica gli orari sulla base delle regole della sede. La cottura resta nelle mani del pizzaiolo."],
  ]),
  topic({
    id: "online", slug: "ordini-online-pizzeria",
    title: "Ordini online per pizzerie",
    description: "Ricevi ordini dal menu online della tua pizzeria con PizzaOS, dalla selezione degli ingredienti alla conferma del ritiro o della consegna.",
    intro: "Il cliente apre il menu dal telefono, personalizza la pizza e sceglie come riceverla. La squadra ritrova le stesse scelte nell’ordine da preparare.",
    related: ["asporto", "delivery", "ai"],
  }, "hero/phone-mockup.png", "Menu della pizzeria visto da uno smartphone", [
    ["Condividi il menu della sede", "Pubblica prodotti, prezzi, ingredienti e varianti. Condividi il link della pizzeria o il codice QR. Chi consulta il menu può scegliere tra le opzioni che hai configurato per ciascun prodotto."],
    ["Rendi chiare le scelte", "Se il cliente aggiunge un ingrediente o cambia impasto, può controllare il prezzo prima di confermare. Nel carrello ritrova ogni pizza con le sue modifiche, anche quando due persone scelgono la stessa base."],
    ["Dal carrello all’ordine", "Il cliente indica ritiro o consegna, seleziona un orario disponibile e controlla i dati di contatto. Dopo la conferma e gli eventuali passaggi di pagamento, la pizzeria riceve l’ordine."],
  ], [
    ["Il cliente deve scaricare un’app?", "Può aprire il sito della pizzeria dal browser del telefono e completare l’ordine online."],
    ["Serve un dominio personalizzato?", "Ogni sede ha un sottodominio. Il catalogo indica il dominio personalizzato in arrivo con Complete."],
  ]),
  topic({
    id: "consegne", slug: "gestione-consegne-pizzeria",
    title: "Gestione delle consegne in pizzeria",
    description: "Organizza le consegne a domicilio con PizzaOS. Coordina i tempi della cucina, valuta i giri proposti e segui le consegne dei rider.",
    intro: "Due indirizzi vicini possono stare nello stesso giro se le pizze sono pronte in tempo. PizzaOS mette in relazione la preparazione in cucina con il lavoro di chi consegna.",
    related: ["forno", "ordini", "delivery"],
  }, "hero/delivery-card.png", "Esempio di consegna con percorso e stato dell’ordine", [
    ["Prima di accettare un orario", "Per un ordine a domicilio contano l’indirizzo, la disponibilità della cucina e il tempo necessario al tragitto. Le regole della sede permettono di organizzare il servizio in base alle risorse disponibili."],
    ["Valuta il giro", "Con i percorsi ottimizzati puoi esaminare le proposte di giro e confermare quelle adatte al servizio. Due consegne vicine sulla mappa possono richiedere partenze separate se gli orari sono diversi."],
    ["Controlla la partenza e l’esito", "Il rider verifica il carico e conferma la partenza. Dal pannello la squadra può seguire gli stati degli ordini e distinguere una consegna ancora da effettuare da una già completata."],
  ], [
    ["I giri proposti richiedono conferma?", "Sì. Il catalogo descrive i percorsi ottimizzati come proposte di giri da confermare."],
    ["Posso già integrare Deliveroo?", "Il catalogo indica l’integrazione con Deliveroo in arrivo con Grow."],
  ]),
  topic({
    id: "delivery", slug: "delivery-senza-commissioni",
    title: "Delivery senza commissioni PizzaOS sugli ordini",
    description: "Confronta canone per sede, pagamenti, servizi a consumo e costi di consegna per valutare il tuo canale diretto con PizzaOS.",
    intro: "Quando ricevi un ordine diretto, PizzaOS non trattiene una percentuale sulla vendita. Per capire quanto ti costa il delivery devi considerare anche pagamenti, personale e tragitti.",
    related: ["online", "consegne", "marketing"],
  }, "marinara.jpg", "Pizza marinara per un ordine diretto", [
    ["Separa il canone dai costi variabili", "Il piano ha un canone mensile per sede. I circuiti di pagamento e i servizi a consumo hanno costi separati. Alla consegna aggiungi il costo del rider, del mezzo e degli imballaggi."],
    ["Fai il conto sugli ordini trasferibili", "Se in un mese ricevi 300 ordini tramite un intermediario e pensi di portarne 60 sul tuo sito, calcola le commissioni evitabili su quei 60. Usa la percentuale del tuo contratto e il valore medio degli ordini interessati."],
    ["Confronta lo stesso servizio", "Sottrai il canone e le spese aggiuntive per gestire direttamente gli ordini. Se prima il marketplace forniva anche il trasporto, includi il costo di organizzarlo in proprio. Il risultato dipende dai dati della tua pizzeria."],
  ], [
    ["Zero commissioni significa pagamenti gratuiti?", "No. PizzaOS non applica una percentuale sugli ordini. Le condizioni del circuito di pagamento restano separate."],
    ["Il canone comprende il costo dei rider?", "Il canone riguarda il software. Retribuzioni e costi del trasporto vanno considerati a parte."],
  ]),
  topic({
    id: "ai", slug: "software-pizzeria-intelligenza-artificiale",
    title: "Intelligenza artificiale per pizzerie",
    description: "Scopri come usare un assistente AI compatibile con PizzaOS per preparare un carrello o aggiornare il menu con i permessi della pizzeria.",
    intro: "«Vorrei due margherite per le otto, una senza mozzarella». Con un assistente compatibile il cliente può preparare il carrello a parole e controllare le scelte prima di ordinare.",
    related: ["online", "forno", "marketing"],
  }, "hero/pizza-margherita.png", "Pizza margherita per un ordine personalizzato", [
    ["Il cliente prepara il carrello", "L’assistente usa il menu della sede per trovare le pizze e le opzioni richieste. Se una variante non è disponibile, il cliente può chiarire la scelta prima di proseguire."],
    ["La conferma avviene sul sito", "Il cliente apre il carrello sul sito della pizzeria. Qui controlla prodotti, prezzo e orario, indica come ricevere l’ordine e completa gli eventuali passaggi di pagamento."],
    ["Il ristoratore aggiorna il menu", "Da un account autorizzato puoi chiedere a un assistente compatibile di aggiornare una voce del menu. Per esempio, puoi indicare quali ingredienti cambiano e verificare la modifica. I permessi della sede determinano quali operazioni sono consentite."],
  ], [
    ["L’assistente conclude l’ordine al posto del cliente?", "Il cliente conferma sul sito della pizzeria. Preparare il carrello nella conversazione non invia l’ordine."],
    ["Quale piano prevede gli ordini tramite AI?", "Il catalogo colloca in Grow sia gli ordini tramite AI sia la gestione del menu tramite assistenti compatibili."],
  ]),
  topic({
    id: "marketing", slug: "marketing-pizzeria",
    title: "Marketing per pizzerie",
    description: "Organizza promozioni e iniziative fedeltà in PizzaOS e valuta quanti clienti tornano a ordinare dal tuo menu.",
    intro: "Vuoi dare ai clienti del fine settimana un motivo per tornare il martedì? Parti da un’offerta precisa, scegli quando renderla valida e controlla come viene utilizzata.",
    related: ["online", "delivery", "ai"],
  }, "hero/admin-dashboard.png", "Esempio di dashboard della pizzeria con dati di vendita", [
    ["Definisci l’offerta", "Scegli quali prodotti coinvolgere e in quali giorni accettare la promozione. Prima di pubblicarla, prova a comporre un carrello che rispetti le condizioni e uno che non le rispetti."],
    ["Fai capire come ottenere il vantaggio", "Spiega dove il cliente trova il coupon e quando può usarlo. Per un’iniziativa fedeltà, chiarisci quale acquisto permette di ottenere il premio e quali condizioni servono per riscattarlo."],
    ["Misura il ritorno", "Confronta gli ordini dei martedì coinvolti con quelli di settimane simili. Distingui quanti clienti hanno utilizzato l’offerta da quanti sono tornati in seguito. Considera il costo dello sconto prima di ripetere l’iniziativa."],
  ], [
    ["Come posso verificare una promozione?", "Controlla periodo, prodotti ammessi e importo richiesto. Verifica nel carrello che lo sconto si applichi soltanto quando le condizioni sono rispettate."],
    ["La segmentazione AI è già disponibile?", "Il catalogo la indica in arrivo con Complete. Puoi progettare la promozione a partire da prodotti, periodi e condizioni dell’offerta."],
  ]),
];

export const initialSiteDraft: SiteContent = { ...defaultSiteContent, pages: initialTopics };
