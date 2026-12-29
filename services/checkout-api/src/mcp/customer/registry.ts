import type { CustomerScope } from "./permissions";

const flow = "customer-ordering-and-payment";
const contract = "services/checkout-api/src/mcp/customer/contract.ts";
const tests = ["mcp/customer/http.contract.test.ts", "mcp/customer/ordering.contract.test.ts"];

function muse(scope: CustomerScope, kind: "read" | "write" | "sensitive", description: string) {
  return { scope, description, permission: "muse" as const, mutates: kind !== "read", sensitive: kind === "sensitive",
    contract: "services/checkout-api/src/mcp/customer/transaction-contract.ts", flow,
    tests: ["mcp/customer/transactions.contract.test.ts"] };
}

export const CUSTOMER_MCP_TOOLS = {
  search_stores: {
    description: "Cerca le pizzerie disponibili per iniziare un ordine PizzaOS. Usa l’ID restituito per leggere il menu della sede.",
    permission: "public", mutates: false, contract, flow, tests,
  },
  get_menu: {
    description: "Legge il menu pubblicato, le opzioni, gli allergeni dichiarati e le fasce disponibili. Usa gli identificativi restituiti per preparare il carrello.",
    permission: "public", mutates: false, contract, flow, tests,
  },
  prepare_cart: {
    description: "Salva il carrello richiesto per 24 ore e restituisce il link per rivederlo su PizzaOS. Usa lo stesso requestId per riprovare la stessa richiesta. Il risultato include il subtotale dei prodotti. Per il checkout usa gli strumenti autorizzati disponibili o il sito della sede.",
    permission: "customer", mutates: true, contract, flow, tests,
  },
  get_cart: muse("pizzaos:cart:prepare", "read", "Recupera una bozza personale per sede e cartId entro 24 ore."),
  search_delivery_addresses: muse("pizzaos:cart:prepare", "read", "Cerca via e civico nella zona della sede. Solo i risultati con addressId consentono la consegna."),
  quote_order: muse("pizzaos:cart:prepare", "write", "Calcola il totale senza prenotare. Mostra le informative restituite prima della conferma. Senza metodo restituisce i metodi disponibili. Con metodo restituisce anche il preventivo da approvare. Contanti al ritiro o alla consegna, pagamento online all’invio."),
  confirm_order: muse("pizzaos:orders:create", "sensitive", "Invia l’ordine e avvia l’eventuale pagamento dopo approvazione puntuale del preventivo. Se ricevi documents_required, rimanda il cliente a profileUrl per le dichiarazioni personali e chiedi una nuova conferma. Una sola operazione per cartId. Dopo risposta incerta controlla get_checkout_status."),
  get_checkout_status: muse("pizzaos:orders:read", "read", "Legge il tentativo originale per cartId, con orderId per le aggiunte. verificationUrl apre la verifica protetta. Solo lo stato restituito attesta incasso e accettazione."),
  list_orders: muse("pizzaos:orders:read", "read", "Elenca gli ordini individuali personali della sede, dieci alla volta."),
  get_order: muse("pizzaos:orders:read", "read", "Legge ordine, pagamento, aggiunte e stato del rimborso."),
  cancel_order: muse("pizzaos:orders:cancel", "sensitive", "Annulla l’ordine alla revisione approvata. Se già pagato, avvia il rimborso previsto."),
  quote_order_additions: muse("pizzaos:orders:update", "write", "Calcola il nuovo totale usando una bozza di soli articoli aggiuntivi. Può far scadere un ordine fuori tempo."),
  add_order_items: muse("pizzaos:orders:update", "sensitive", "Aggiunge prodotti e avvia l’eventuale pagamento della differenza approvata. Per il recupero usa cartId e orderId."),
} as const;

export type CustomerMcpToolName = keyof typeof CUSTOMER_MCP_TOOLS;
export const CUSTOMER_MCP_TOOL_NAMES = Object.keys(CUSTOMER_MCP_TOOLS) as CustomerMcpToolName[];
