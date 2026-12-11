const flow = "customer-ordering-and-payment";
const contract = "services/checkout-api/src/mcp/customer/contract.ts";
const tests = ["mcp/customer/http.contract.test.ts", "mcp/customer/ordering.contract.test.ts"];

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
    description: "Salva il carrello richiesto per 24 ore e restituisce il link per rivederlo su PizzaOS. Usa lo stesso requestId per riprovare la stessa richiesta. Il risultato include il subtotale dei prodotti. Indirizzo, conferma e pagamento sono sul sito.",
    permission: "customer", mutates: true, contract, flow, tests,
  }
} as const;

export type CustomerMcpToolName = keyof typeof CUSTOMER_MCP_TOOLS;
export const CUSTOMER_MCP_TOOL_NAMES = Object.keys(CUSTOMER_MCP_TOOLS) as CustomerMcpToolName[];
