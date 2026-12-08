# Disegno interno

Usare un attributo persistente per distinguere l'adozione e riusare published_at come indicatore dell'avvenuto passaggio al canone. Calcolare il passaggio con le precondizioni nella transazione di Billing o Connect; escludere soltanto l'adozione ancora pendente dalla proiezione degli accessi ordini. La registrazione è già provisioned, perciò il webhook salta la creazione sede. Includere il caso in cui Stripe confermi prima Connect, prima il pagamento, o più volte lo stesso evento.
