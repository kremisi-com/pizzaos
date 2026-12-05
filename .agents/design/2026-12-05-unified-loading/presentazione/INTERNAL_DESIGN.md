# Disegno interno

Il layout conserva un solo presentatore grafico fra route e fasi. I marker di attesa già posseduti dai chiamanti ne controllano la visibilità via CSS, anche nel fallback SSR; nessun timer, registro globale JS o retry aggiunto. Mentre il marker di pagina esiste, la regione contenuti è invisibile/non focalizzabile, firma e navbar rimangono nel viewport. Il presentatore riusa la grafica e le animazioni esistenti, con reduced motion.

La feature individuale mantiene il marker finché metadata e catalogo della sede non sono disponibili: niente ramo intermedio con header/empty cart. I refresh con dati validi conservano il contenuto. Shell non aggiunge una pizza per background context; connecting normale non è un avviso visivo. Compact conserva label accessibile senza grafica nel pannello già utilizzabile. Gli errori iniziali terminano il marker e mostrano alert/retry. Gruppo/storico e altri chiamanti mantengono le proprie invarianti e non nascondono errori dietro un marker perpetuo.

Checklist: stato iniziale completo; nessun flash fra marker; nodo presentatore persistente; navbar/firma senza scroll; errori/riprova visibili; nessun cambiamento ai port economici/permission/draft/Stripe.
