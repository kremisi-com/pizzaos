# Contratto pubblico

Dominio `CustomerContact { phone: string }`, `CustomerContactApi { get(): Promise<CustomerContact>; save(contact: CustomerContact): Promise<CustomerContact> }`, esportati da `@pizzaos/domain`.

HTTP GET/PUT `/v1/pilot/customer-contact`: identità autenticata, cache no-store; PUT JSON esatto, trim e limiti dei requisiti. 401 ospite, 400 input invalido, 503 dipendenza assente. `buildOrderingApp` accetta opzione facoltativa `customerContacts: CustomerContactRepository` dal modulo servizio `customer-contact.ts`.

Repository pubblico server `CustomerContactRepository { get(customerId: string): Promise<CustomerContact | null>; save(customerId: string, contact: CustomerContact): Promise<CustomerContact> }`. `createPostgresCustomerContacts(pool: Pool): CustomerContactRepository`. GET HTTP usa `service.orders(actor)` solo quando repository restituisce null, scegliendo createdAt più recente e telefono non vuoto.

Client `createCustomerContactApi(): CustomerContactApi` in composition/api/customer-contact-api.ts. `IndividualOrderingScreen` e `PersistentGroupScreen` accettano `contactApi?: CustomerContactApi`, iniettata nella composizione operativa. `FoodProfileShell` conserva titolo e preferenze esistenti e aggiunge editor contatto.

Esempio PUT `{phone: ' 3331234567 '}` -> 200 `{phone: '3331234567'}`. `{phone: '', customerId: 'altrui'}` -> 400.
