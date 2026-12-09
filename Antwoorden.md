### Vraag 1: waar komt REST vandaan? (research en mening)
° REST werd in 2000 bedacht door Roy Fielding in zijn proefschrift "Architectural Styles and the Design of Network-based Software Architectures".
[REST API](https://ics.uci.edu/~fielding/pubs/dissertation/rest_arch_style.htm)
## Statelessness (Toestandsloosheid):
- Wanneer een client (zoals Pieter Van Dijk van NordCloud NV) toegangsrechten toekent of een security-medewerker een badge blokkeert (status is suspended), stuurt de client bij elk verzoek zijn eigen authenticatietoken mee. 

## Uniform Interface (Uniforme interface):
- De entiteiten in de database, zoals /companies, /datacenters, /halls, /server-rooms, /users en /badges, volgen een vaste structuur. Een badge aanmaken (zoals DC-BDG-1001) gebeurt via POST /badges, terwijl het opvragen van de status (active, scheduled, expired, suspended) via GET /badges/{id} verloopt. 

## Client-Server scheiding:
- De SQLite-database en validatielogica (zoals computeEffectiveStatus en de rolcontroles voor superadmin, noc_admin en security) draaien los van de clients. Zowel het webportaal als de deurscanners kunnen dezelfde API gebruiken zonder de database aan te passen.

### Eigen mening: zou je voor dit project ook GraphQL overwegen? Waarom wel of niet? 
-	Alles is gekoppeld: In de database loopt een ketting van een bedrijf (NordCloud NV) naar gebruikers (users), pasjes (badges), ruimtes (server_rooms), zalen (halls) en gebouwen (datacenters). 
-	Het probleem bij REST: Voor één overzicht met toegangsrechten en recente scans (access_logs) moet je met REST meerdere losse endpoints aanroepen. 
-	De oplossing met GraphQL: Met GraphQL haal je dit complete plaatje in één gerichte vraag op.

### Vraag 2: methodes en statuscodes (feiten)
-	Safe HTTP-methodes (GET, HEAD, OPTIONS) veranderen niets in de database, terwijl idempotente methodes (GET, HEAD, OPTIONS, PUT, DELETE) bij herhaling altijd hetzelfde eindresultaat opleveren.
-	Safe en Idempotent: GET, HEAD en OPTIONS zijn veilig omdat ze alleen gegevens lezen. Deze drie plus PUT en DELETE zijn idempotent: één keer uitvoeren geeft op de server exact hetzelfde resultaat als tien keer uitvoeren. 
-	Voorbeeld met DELETE: Stel dat je het toegangsrecht van een badgehouder voor een serverruimte verwijdert via DELETE (badgeowner_room_access). Bij de eerste aanvraag verdwijnt de regel uit de database (200 of 204). Komt exact dezelfde DELETE direct daarna nog een keer binnen, dan blijft het eindresultaat op de server gelijk (het recht is en blijft weg), al stuurt de API meestal een 404 Not Found terug omdat de regel al verwijderd was. 

### Verschil tussen 401 en 403:
-	401 Unauthorized: De API weet niet wie je bent, omdat je niet bent ingelogd of geen geldig token meestuurt bij bijvoorbeeld GET /badges. 
- 403 Forbidden: De API kent je wel, maar jouw rol mag deze actie niet uitvoeren. Bijvoorbeeld als een client van NordCloud NV de badges van Flanders FinTech BV probeert in te zien. 

### Verschil tussen 200, 201 en 204:
-	200 OK: Gelukt en je krijgt data terug, zoals een lijst met datacenters bij GET /datacenters. 
-	201 Created: Gelukt en er is iets nieuws aangemaakt, zoals een nieuwe badge in de tabel badges via POST. 
-	204 No Content: Gelukt, maar de server stuurt bewust geen data terug, bijvoorbeeld na het verwijderen van een toegangsregel.

### Vraag 3: CORS (research en toepassing)
### Je Angular-app op localhost:4200 krijgt een CORS-fout bij een request naar localhost:3000, terwijl hetzelfde request in Insomnia perfect werkt. Leg uit waarom.
- Angular vs. Insomnia: De browser ziet localhost:4200 en localhost:3000 als twee aparte domeinen (origins) en blokkeert het antwoord uit veiligheid als de API geen toestemming geeft. Insomnia is geen browser, negeert CORS-regels en voert de call daarom gewoon uit.
- Preflight-request: Dit is een automatische controle vooraf (OPTIONS-request) waarmee de browser aan de API vraagt of de echte aanvraag veilig is. Bij een PATCH-request met een Authorization-header stuurt de browser deze preflight altijd, omdat PATCH gegevens aanpast en Authorization geen standaard openbare header is.

### Wat is een preflight-request, en waarom stuurt de browser er een vooraf bij je PATCH met een Authorization-header? Noem twee manieren om dit op te lossen tijdens de ontwikkeling en zeg welke je kiest als frontend en API later op hetzelfde domein draaien...
-	Keuze voor productie op hetzelfde domein: Ik kies voor de Angular proxy tijdens ontwikkeling. Zodra frontend en API straks op hetzelfde domein draaien, is er geen sprake meer van cross-origin verkeer, heb je geen CORS-configuratie op de server nodig en hoef je de proxy-instelling simpelweg niet meer te gebruiken.

### Vraag 4: waar bewaar je het token? (research)
## Veel tutorials en AI-assistenten bewaren een JWT gewoon in localStorage. Zoek op wat OWASP daarover zegt. Welk soort aanval maakt dit riskant, en hoe zou een aanvaller het token kunnen stelen?WASP raadt het bewaren van een JWT in localStorage sterk af vanwege het risico op Cross-Site Scripting (XSS)-aanvallen, en adviseert in plaats daarvan een httpOnly-cookie.
-   Het gevaar van localStorage (XSS): Alles in localStorage is rechtstreeks uit te lezen met JavaScript. Als jouw applicatie een XSS-kwetsbaarheid bevat (bijvoorbeeld via een onveilige input of een gecompromitteerde externe library), kan een aanvaller kwaadaardige JavaScript-code uitvoeren, jouw JWT met localStorage.getItem() uitlezen en naar zijn eigen server sturen om jouw sessie over te nemen.
### Wat is het alternatief met een httpOnly-cookie, en welk nieuw risico moet je dan afdekken?
- Het alternatief met een httpOnly-cookie: Je slaat het token op in een cookie met de vlag httpOnly (en bij voorkeur Secure). 

### Hierdoor kan JavaScript dit cookie onmogelijk uitlezen, waardoor XSS-scripts jouw token niet meer kunnen stelen; de browser stuurt het cookie automatisch mee bij elk verzoek naar de API.
-	Het nieuwe risico (CSRF): Omdat de browser cookies automatisch meestuurt, ontstaat er risico op Cross-Site Request Forgery (CSRF)—waarbij een kwaadaardige website ongemerkt een verzoek namens jou naar jouw API stuurt. Dit dek je af door het attribuut SameSite=Strict (of Lax) op het cookie in te stellen en eventueel een extra CSRF-token te gebruiken.

