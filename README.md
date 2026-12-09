# DC-Gate — Toegangsbadgemanagement voor een Datacenter

Fullstack webapplicatie voor het beheren van toegangsbadges, bedrijven, datacenters, zalen, serverruimtes en entry point scanners.

## Projectstructuur

```text
.
├── api/                 # REST API & WebSocket server (Node.js + Express 5 + node:sqlite)
├── app/                 # Frontend SPA (Angular 22 + Signals + Signal Forms, geen RxJS)
├── .vscode/mcp.json     # Angular CLI 22 MCP configuratie (VS Code)
├── .cursor/mcp.json     # Angular CLI 22 MCP configuratie (Cursor)
└── README.md
```

---

## 1. Applicatie opstarten

### Vereisten
- **Node.js v22.5+** (getest op Node.js v26.14.0 — gebruikt de ingebouwde `node:sqlite`-module, dus **geen externe database-server** nodig).
- **npm** (meegeleverd met Node.js).

### Stap 1 — REST API + WebSocket server starten (`api/`)
Open een eerste terminal in de root van de repository:

```bash
cd api
npm install
npm start
```

- De API draait op **`http://localhost:3000`**
- De WebSocket server draait op **`ws://localhost:3000/ws`**
- Optionele server-configuratie (zoals `JWT_SECRET` en `SCANNER_API_KEY`) kan worden ingesteld via `api/.env` (zie [api/.env.example](api/.env.example); `.env` staat in `.gitignore` en geheimen staan nooit in de Angular frontend).
- Bij de eerste opstart wordt de SQLite database (`api/data/datacenter.db`) **automatisch aangemaakt en geseed** met realistische datacenters, zalen, serverruimtes, companies, gebruikers en badges.

### Stap 2 — Angular 22 applicatie starten (`app/`)
Open een tweede terminal in de root van de repository:

```bash
cd app
npm install
npm start
```

- De Angular-applicatie opent op **`http://localhost:4200`**
- Optioneel unit tests draaien: `cd app && npm test -- --watch=false`

### Angular CLI 22 MCP Setup (laatste documentatie)
De repository bevat kant-en-klare MCP-configuratiebestanden ([.vscode/mcp.json](.vscode/mcp.json) en [.cursor/mcp.json](.cursor/mcp.json)) zodat de IDE/AI-assistent rechtstreeks de officiële Angular 22 documentatie en best practices via de Angular CLI MCP server kan opvragen:

```json
{
  "servers": {
    "angular-cli": {
      "command": "npx",
      "args": ["-y", "@angular/cli", "mcp"]
    }
  }
}
```

Lokaal testen van de MCP server:
```bash
npx -y @angular/cli mcp --help
```

---

## 2. Login-gegevens (Demo-accounts)

### Vereiste accounts (Superadmin & Client)

| Rol | E-mailadres | Wachtwoord | Bevoegdheden |
|---|---|---|---|
| **Superadmin** | `superadmin@datacenter.be` | `SuperAdmin123!` | God mode: volledige toegang tot datacenters, zalen, serverruimtes, companies, gebruikers, badgeowners en scanner |
| **Client** (NordCloud NV) | `client@nordcloud.be` | `Client123!` | Maakt langdurige en tijdelijke badgeowners aan voor eigen company en kent specifieke serverruimtes toe |

### Extra accounts om alle 5 rollen en bedrijfsregels te testen

| Rol | E-mailadres | Wachtwoord | Toelichting |
|---|---|---|---|
| **NOC Admin** | `noc@datacenter.be` | `NocAdmin123!` | Beheert clients en badgeowners over alle companies |
| **Security** | `security@datacenter.be` | `Security123!` | Read-only inzage in alle badgeowners, statussen en live scanner-logs |
| **Client 2** (NordCloud NV) | `client2@nordcloud.be` | `Client123!` | Tweede client binnen dezelfde company (`NordCloud NV`) |
| **Badgeowner** | `jan.peeters@nordcloud.be` | `Badge123!` | Past eigen persoonsgegevens aan; bekijkt eigen badge (`DC-BDG-1001`) en zijn 2 van 4 NordCloud-lokalen |

> **Entry Point Hardware Scanner API-key:** `x-scanner-key: DC-SCANNER-KEY-2026` (kan ook via JWT getest worden in de UI onder **Entry Point Scanner**).

---

## 3. REST API Endpoints

Alle beveiligde endpoints verwachten een `Authorization: Bearer <JWT>` header (op de frontend opgeslagen in **`sessionStorage`** onder sleutel `dc_badge_jwt`).

| Methode | URL | Request Body | Statuscodes | Rollen / Toelichting |
|---|---|---|---|---|
| `GET` | `/api/health` | *(geen)* | `200` | Publiek — API statuscheck |
| `POST` | `/api/auth/login` | `{ "email": "string", "password": "string" }` | `200`, `400`, `401`, `403` | Publiek — geeft `{ token, user }` terug |
| `GET` | `/api/auth/me` | *(geen)* | `200`, `401` | Alle rollen — eigen profiel (+ badge & lokalen voor `badgeowner`) |
| `PATCH` | `/api/auth/me` | `{ "first_name"?, "last_name"?, "email"?, "phone"?, "emergency_contact"?, "password"? }` | `200`, `400`, `401`, `409` | Alle rollen (primair **Badgeowner**) — persoonlijke gegevens aanpassen |
| `GET` | `/api/dashboard` | *(geen)* | `200`, `401` | Alle rollen — rolspecifieke kerncijfers & recente scans |
| `GET` | `/api/companies` | *(geen)* | `200`, `401`, `403` | `superadmin`, `noc_admin`, `security` (alle), `client` (eigen company) |
| `POST` | `/api/companies` | `{ "name", "vat_number", "contact_email", "phone"? }` | `201`, `400`, `401`, `403`, `409` | Enkel `superadmin` |
| `PUT` | `/api/companies/:id` | `{ "name"?, "vat_number"?, "contact_email"?, "phone"? }` | `200`, `400`, `401`, `403`, `404`, `409` | Enkel `superadmin` |
| `DELETE` | `/api/companies/:id` | *(geen)* | `204`, `401`, `403`, `404` | Enkel `superadmin` |
| `GET` | `/api/datacenters` | *(geen)* | `200`, `401`, `403` | `superadmin`, `noc_admin`, `security`, `client` — hiërarchie DC → Zalen → Lokalen |
| `POST` | `/api/datacenters` | `{ "code", "name", "city", "address" }` | `201`, `400`, `401`, `403`, `409` | Enkel `superadmin` |
| `PUT` | `/api/datacenters/:id` | `{ "code"?, "name"?, "city"?, "address"? }` | `200`, `400`, `401`, `403`, `404`, `409` | Enkel `superadmin` |
| `DELETE` | `/api/datacenters/:id` | *(geen)* | `204`, `401`, `403`, `404` | Enkel `superadmin` |
| `POST` | `/api/datacenters/:id/halls` | `{ "name", "floor" }` | `201`, `400`, `401`, `403`, `404`, `409` | Enkel `superadmin` — zaal toevoegen aan datacenter |
| `DELETE` | `/api/halls/:id` | *(geen)* | `204`, `401`, `403`, `404` | Enkel `superadmin` |
| `GET` | `/api/server-rooms` | *(geen, optioneel `?company_id=`)* | `200`, `401` | Alle rollen (gefilterd op company / toegangsrechten) |
| `POST` | `/api/server-rooms` | `{ "hall_id", "company_id", "room_code", "name", "security_level"? }` | `201`, `400`, `401`, `403`, `404`, `409` | Enkel `superadmin` |
| `PUT` | `/api/server-rooms/:id` | `{ "hall_id"?, "company_id"?, "room_code"?, "name"?, "security_level"? }` | `200`, `400`, `401`, `403`, `404`, `409` | Enkel `superadmin` |
| `DELETE` | `/api/server-rooms/:id` | *(geen)* | `204`, `401`, `403`, `404` | Enkel `superadmin` |
| `GET` | `/api/users` | *(geen, optioneel `?role=`)* | `200`, `401`, `403` | `superadmin` (alle staf & clients), `noc_admin` (clients), `client` (eigen company) |
| `POST` | `/api/users` | `{ "email", "password", "role", "first_name", "last_name", "phone"?, "company_id"? }` | `201`, `400`, `401`, `403`, `404`, `409` | `superadmin` (elke rol), `noc_admin` (enkel `client`) |
| `PUT` | `/api/users/:id` | `{ "email"?, "password"?, "role"?, "first_name"?, "last_name"?, "phone"?, "company_id"?, "is_active"? }` | `200`, `400`, `401`, `403`, `404`, `409` | `superadmin` (alle), `noc_admin` (enkel `client`) |
| `DELETE` | `/api/users/:id` | *(geen)* | `204`, `400`, `401`, `403`, `404` | `superadmin` (alle behalve zichzelf), `noc_admin` (enkel `client`) |
| `GET` | `/api/badgeowners` | *(geen, optioneel `?company_id=`)* | `200`, `401`, `403` | `superadmin`, `noc_admin`, `security` (read-only), `client` (eigen company) |
| `GET` | `/api/badgeowners/:id` | *(geen)* | `200`, `401`, `403`, `404` | Alle rollen binnen eigen scope |
| `POST` | `/api/badgeowners` | `{ "email", "password", "first_name", "last_name", "phone"?, "emergency_contact"?, "company_id"?, "badge_uid"?, "badge_type": "permanent"\|"temporary", "status"?, "valid_from"?, "valid_until"?, "notes"?, "room_ids": number[] }` | `201`, `400`, `401`, `403`, `404`, `409` | `superadmin`, `noc_admin`, `client` (eigen company, valideert company-lokalen) |
| `PUT` | `/api/badgeowners/:id` | Zelfde velden als `POST` (optioneel voor update) | `200`, `400`, `401`, `403`, `404`, `409` | `superadmin`, `noc_admin`, `client` (eigen company) |
| `PATCH` | `/api/badgeowners/:id/status` | `{ "status": "active" \| "suspended" \| "revoked" }` | `200`, `400`, `401`, `403`, `404` | `superadmin`, `noc_admin`, `client` (eigen company) |
| `DELETE` | `/api/badgeowners/:id` | *(geen)* | `204`, `401`, `403`, `404` | `superadmin`, `noc_admin`, `client` (eigen company) |
| `POST` | `/api/scanner/verify` | `{ "badge_uid": "string", "room_code": "string" }` | `200`, `400`, `401`, `403`, `404` | Hardware scanner (`x-scanner-key`) of `superadmin`/`security`/`noc_admin` — logt scan & broadcast via WebSocket |
| `GET` | `/api/scanner/rooms/:roomCode/authorized` | *(geen)* | `200`, `401`, `403`, `404` | Hardware scanner (`x-scanner-key`) of `superadmin`/`security`/`noc_admin` — actuele badge-whitelist voor het lokaal |
| `GET` | `/api/scanner/logs` | *(geen, optioneel `?limit=50`)* | `200`, `401` | Alle rollen (gefilterd op eigen scope) |
| `GET` | `/api/scanner/simulation` | *(geen)* | `200`, `401`, `403` | `superadmin`, `security`, `noc_admin` — status van de live scanner-simulator |
| `POST` | `/api/scanner/simulation` | `{ "enabled": boolean }` | `200`, `401`, `403` | `superadmin`, `security`, `noc_admin` — start/stop automatische live scans over WebSocket |

---

## 4. Technische keuzes & Bedrijfsregels

- **Geen RxJS**: Alle HTTP-aanvragen gebruiken de native `fetch`-API (`ApiService`), state gebruikt uitsluitend **Angular 22 Signals** (`signal`, `computed`, `effect`), en formulieren maken gebruik van **Angular 22 Signal Forms** (`@angular/forms/signals`) en `@Service()`.
- **JWT in `sessionStorage`**: Tokens worden opgeslagen in `sessionStorage` (`dc_badge_jwt`), nooit in `localStorage`. Zo kunnen ook makkelijk twee verschillende rollen naast elkaar in twee browser-tabbladen getest worden!
- **Real-time updates zonder harde refresh**: De Express-server draait een geauthenticeerde WebSocket-hub (`ws://localhost:3000/ws`). Elke wijziging of entry-point scan wordt meteen gebroadcast naar relevante verbonden clients, waardoor alle open schermen automatisch updaten zonder `location.reload()`. Bij een tijdelijke verbindingsbreuk schakelt `RealtimeService` automatisch over op fallback-polling (10s) tot de socket hersteld is.
- **Bedrijfsregels afgedwongen op DB- én API-niveau**:
  - Elke `client` en `badgeowner` behoort verplicht tot een `company` (SQLite `CHECK`-constraint + API-validatie).
  - Een `company` kan meerdere `clients` hebben (o.a. `client@nordcloud.be` en `client2@nordcloud.be`).
  - Companies hebben serverruimtes in meerdere zalen verspreid over meerdere datacenters (`DC-BRU-01`, `DC-ANT-01`, `DC-GNT-01`).
  - Badgeowners krijgen enkel expliciet toegewezen serverruimtes van hun eigen werkgever (`badgeowner_room_access`), en nooit automatisch toegang tot alle lokalen.

---

## 5. AI-Logboek

### Gebruikte AI-tools
1. **Antigravity (Google DeepMind / Gemini)** — architectuurontwerp, genereren van de Express REST API, SQLite-schema, Angular 22 frontend, E2E-verificatiescript en documentatie.
2. **Angular CLI 22 MCP Server (`ng mcp`)** — geconfigureerd in `.vscode/mcp.json` en `.cursor/mcp.json` en geraadpleegd via `get_best_practices` om de nieuwste Angular 22-conventies (zoals `@Service()`, standaard `OnPush`, geen `standalone: true` en stabiele Signal Forms uit `@angular/forms/signals`) correct toe te passen.

### Drie belangrijkste prompts
1. **Architectuur & domeinregels**:
   > *"Bouw een fullstackapplicatie voor het beheer van toegangsbadges in een datacenter met twee projecten (`api` in Express/Node.js en `app` in de laatste versie van Angular 22). Implementeer de 5 rollen (Superadmin, NOC admins, Security, Clients, Badgeowners), strikte bedrijfsregels rond companies/datacenters/zalen/serverruimtes, JWT in sessionStorage, live updates via WebSockets zonder harde refresh en zonder RxJS."*
2. **Angular 22 best practices via CLI MCP**:
   > *"Gebruik de laatste nieuwe Angular-documentatie via Angular CLI MCP setup (`ng mcp`), vermijd RxJS volledig, gebruik Signals en Angular 22 Signal Forms, en splits de frontend en backend netjes op in twee aparte projecten."*
3. **Git-workflow & documentatie**:
   > *"Maak kleine atomaire commits op feature branches, merge elke voltooide feature branch automatisch naar main, voeg korte nuttige notities toe in de code en schrijf een volledige README met opstartstappen, demo-logins, endpoint-tabel en AI-logboek."*

### Aanpassingen en verbeteringen op gegenereerde AI-code
1. **Voorkomen van data-overschrijving tijdens live WebSocket-updates in `ProfileComponent` (`app/src/app/features/profile/profile.component.ts`)**:
   - *Oorspronkelijk voorstel:* Bij elk binnenkomend WebSocket-event (`profileTick`) werd het volledige formuliermodel opnieuw gevuld met de serverrespons.
   - *Aanpassing:* Een controle toegevoegd met `if (!this.profileForm().dirty())` vóór het bijwerken van `profileModel`, zodat de badge- en lokalenlijst altijd live ververst wordt, maar een gebruiker die midden in een profielwijziging zit zijn onopgeslagen invoer nooit verliest.
2. **Automatisch intrekken van verouderde toegangsrechten bij company-overdracht van een serverruimte (`api/src/routes/infrastructure.js`) + strikte company-isolatie bij `validateCompanyRooms` (`api/src/routes/badgeowners.js`)**:
   - *Oorspronkelijk voorstel:* `PUT /api/server-rooms/:id` werkte enkel `company_id` op de tabel `server_rooms` bij, waardoor badgeowners van het vorige bedrijf onbedoeld nog een rij in `badgeowner_room_access` behielden.
   - *Aanpassing:* Bij een wijziging van `company_id` op een serverruimte worden gekoppelde `badgeowner_room_access`-records van andere bedrijven onmiddellijk verwijderd, én de scanner (`POST /api/scanner/verify`) dubbelcheckt altijd `badge.company_id !== room.company_id` als extra verdedigingslaag.
3. **Fallback-polling bij WebSocket-uitval in `RealtimeService` (`app/src/app/core/realtime.service.ts`)**:
   - *Oorspronkelijk voorstel:* Enkel exponentiële WebSocket-herverbinding bij `onclose`.
   - *Aanpassing:* Een rustige fallback-polling (elke 10s) toegevoegd die enkel actief wordt wanneer de WebSocket tijdelijk `disconnected` is en meteen weer stopt bij `onopen`, zodat gebruikers ook bij een proxy- of netwerkonderbreking nooit manueel hoeven te refreshen.
4. **ESM `dotenv`-laadvolgorde & SQL-niveau eigendomscontrole (`api/src/config.js`, `api/src/routes/badgeowners.js`, `api/src/routes/users.js`)**:
   - *Oorspronkelijk voorstel:* `import 'dotenv/config'` stond in `server.js` na `import { config } from './config.js'`, waardoor `process.env` bij ESM-hoisting al gelezen was voordat `.env` geladen werd; daarnaast stonden `UPDATE`/`DELETE`-queries op `WHERE id = ?` na een aparte JS-rolcheck.
   - *Aanpassing:* `dotenv.config()` expliciet vóór het lezen van `process.env` in `config.js` geplaatst (met `api/.env.example`), én defensieve `AND company_id = ? AND role = 'badgeowner'` / `AND user_id = ?` / `AND role = 'client'` clauses rechtstreeks in de SQL `WHERE`-voorwaarden opgenomen.
