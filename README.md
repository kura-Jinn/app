# DC-Gate — Datacenter Toegangsbadge Beheer

Fullstack webapplicatie voor het beheren en live verifiëren van toegangsbadges, bedrijven en serverruimtes over meerdere datacenters.

## Architectuur

Het project is opgesplitst in twee zelfstandige onderdelen:

- **`api/` — REST API & WebSocket server (Node.js + Express 5 + `ws`)**
  - Luistert standaard op `http://localhost:3000` met real-time WebSockets op `ws://localhost:3000/ws`.
  - Bedient zowel de webapplicatie als fysieke entry point scanners (verificatie + live whitelists per lokaal).
  - Maakt gebruik van de ingebouwde SQLite-module (`node:sqlite`) met opslag in `api/data/datacenter.db`. De database en demodata worden automatisch aangemaakt bij de eerste opstart — geen externe databaseserver nodig.
- **`app/` — Frontend (Angular 22 Standalone + Signals + Signal Forms)**
  - Draait standaard op `http://localhost:4200`.
  - Volledig gebouwd **zonder RxJS** (`fetch()` + `async/await` + Angular `signal()`, `computed()`, `effect()`, `@Service()` en `@angular/forms/signals`).
  - Bewaart het JWT-token en de licht/donker-themavoorkeur uitsluitend in **`sessionStorage`** (`dc_badge_jwt` en `dc_theme`).
  - Synchroniseert alle schermen live via WebSockets (met automatische fallback-polling bij uitval), zonder ooit een harde refresh uit te voeren.

---

## Lokaal opstarten

**Vereisten:** Node.js **v22.5+** (getest op v26.14.0) en npm.

### 1. Backend API starten

```bash
cd api
npm install
npm start
```

De API draait op `http://localhost:3000` en de WebSocket-hub op `ws://localhost:3000/ws`. Bij de eerste start wordt `api/data/datacenter.db` automatisch geïnitialiseerd en gevuld met demodata.

Optionele omgevingsvariabelen (`PORT`, `JWT_SECRET`, `SCANNER_API_KEY`, `CORS_ORIGIN`) kunnen in `api/.env` geplaatst worden op basis van [api/.env.example](api/.env.example). Het `.env`-bestand staat in `.gitignore` en geheimen staan nooit in de Angular frontend.

Extra commando's in `api/`:
- `npm run dev` — start de API met automatische herstart bij codewijzigingen (`node --watch`).
- `npm run seed` — voert de idempotente seed uit wanneer de database leeg is.

### 2. Angular 22 frontend starten

Open een tweede terminal:

```bash
cd app
npm install
npm start
```

Open daarna `http://localhost:4200` in de browser.

Extra commando's in `app/`:
- `npm run build` — maakt een productiebuild (`app/dist/app`).
- `npm test -- --watch=false` — draait de Vitest unit tests.

### 3. Angular CLI 22 MCP configuratie

In [.vscode/mcp.json](.vscode/mcp.json) en [.cursor/mcp.json](.cursor/mcp.json) staat de Angular CLI 22 MCP server (`npx -y @angular/cli mcp`) voorgeconfigureerd om de nieuwste Angular 22-documentatie en best practices rechtstreeks vanuit de CLI op te vragen.

---

## Login-gegevens

### Hoofdaccounts (Superadmin & Client)

| Rol | E-mailadres | Wachtwoord | Bevoegdheden |
|---|---|---|---|
| **Superadmin** | `superadmin@datacenter.be` | `SuperAdmin123!` | God mode: volledig beheer van datacenters, zalen, serverruimtes, companies, gebruikers, badgeowners en scanners |
| **Client** (NordCloud NV) | `client@nordcloud.be` | `Client123!` | Maakt en beheert langdurige en tijdelijke badgeowners binnen NordCloud NV en kent specifieke lokalen toe |

### Overige testaccounts (alle rollen & badgestatussen)

| Rol | E-mailadres | Wachtwoord | Context |
|---|---|---|---|
| **NOC Admin** | `noc@datacenter.be` | `NocAdmin123!` | Beheert clients en badgeowners over alle companies |
| **Security** | `security@datacenter.be` | `Security123!` | Alleen-lezen overzicht van badgeowners + Entry Point Scanner & auditlogs |
| **Client 2** (NordCloud NV) | `client2@nordcloud.be` | `Client123!` | Tweede client-account binnen NordCloud NV |
| **Client** (Flanders FinTech BV) | `client@flandersfintech.be` | `Client123!` | Client-beheerder voor Flanders FinTech BV |
| **Badgeowner** (Langdurig, actief) | `jan.peeters@nordcloud.be` | `Badge123!` | Badge `DC-BDG-1001` — eigen profiel bewerken + toegang tot 2 van 4 NordCloud-lokalen |
| **Badgeowner** (Tijdelijk, actief) | `sofie.vermeulen@nordcloud.be` | `Badge123!` | Badge `DC-BDG-1002` — tijdelijke badge geldig voor 14 dagen (1 lokaal) |
| **Badgeowner** (Tijdelijk, verlopen) | `thomas.dewit@nordcloud.be` | `Badge123!` | Badge `DC-BDG-1003` — verlopen tijdelijke badge (`expired`) |
| **Badgeowner** (Geschorst) | `kevin.maes@flandersfintech.be` | `Badge123!` | Badge `DC-BDG-2002` — tijdelijk geschorste badge (`suspended`) |

> **Fysieke Entry Point Scanner API-key:** `x-scanner-key: DC-SCANNER-KEY-2026` (voor hardware scanners zonder gebruikerslogin; ook direct testbaar in de UI via JWT).

---

## REST API Endpoints

Beveiligde routes vereisen een `Authorization: Bearer <JWT>` header. De scanner-verificatie en whitelist-endpoints accepteren daarnaast ook `x-scanner-key`.

| Methode | URL | Request Body / Query | Statuscodes | Rollen / Toegang |
|---|---|---|---|---|
| `GET` | `/api/health` | — | `200` | Publiek |
| `POST` | `/api/auth/login` | `{ email, password }` | `200`, `400`, `401`, `403` | Publiek |
| `GET` | `/api/auth/me` | — | `200`, `401` | Elke ingelogde gebruiker |
| `PATCH` | `/api/auth/me` | `{ first_name?, last_name?, email?, phone?, emergency_contact?, password? }` | `200`, `400`, `401`, `409` | Elke ingelogde gebruiker (primair Badgeowner) |
| `PUT` | `/api/auth/me/avatar` | `{ avatar_url }` (`data:image/jpeg\|png\|webp;base64,...`) | `200`, `400`, `401` | Elke ingelogde gebruiker — profielfoto uploaden (camera/galerij) |
| `DELETE` | `/api/auth/me/avatar` | — | `204`, `401` | Elke ingelogde gebruiker — profielfoto verwijderen |
| `GET` | `/api/dashboard` | — | `200`, `401` | Alle rollen (rolspecifieke cijfers & recente scans) |
| `GET` | `/api/companies` | — | `200`, `401`, `403` | Superadmin, NOC Admin, Security (alle); Client (eigen company) |
| `POST` | `/api/companies` | `{ name, vat_number, contact_email, phone? }` | `201`, `400`, `401`, `403`, `409` | Superadmin |
| `PUT` | `/api/companies/:id` | `{ name?, vat_number?, contact_email?, phone? }` | `200`, `400`, `401`, `403`, `404`, `409` | Superadmin |
| `DELETE` | `/api/companies/:id` | — | `204`, `401`, `403`, `404` | Superadmin |
| `GET` | `/api/datacenters` | — | `200`, `401`, `403` | Superadmin, NOC Admin, Security (alle); Client (eigen lokalen) |
| `POST` | `/api/datacenters` | `{ code, name, city, address }` | `201`, `400`, `401`, `403`, `409` | Superadmin |
| `PUT` | `/api/datacenters/:id` | `{ code?, name?, city?, address? }` | `200`, `400`, `401`, `403`, `404`, `409` | Superadmin |
| `DELETE` | `/api/datacenters/:id` | — | `204`, `401`, `403`, `404` | Superadmin |
| `POST` | `/api/datacenters/:id/halls` | `{ name, floor }` | `201`, `400`, `401`, `403`, `404`, `409` | Superadmin |
| `DELETE` | `/api/halls/:id` | — | `204`, `401`, `403`, `404` | Superadmin |
| `GET` | `/api/server-rooms` | Query: `?company_id=` | `200`, `401` | Alle rollen (gefilterd op company of eigen toegang) |
| `POST` | `/api/server-rooms` | `{ hall_id, company_id, room_code, name, security_level? }` | `201`, `400`, `401`, `403`, `404`, `409` | Superadmin |
| `PUT` | `/api/server-rooms/:id` | `{ hall_id?, company_id?, room_code?, name?, security_level? }` | `200`, `400`, `401`, `403`, `404`, `409` | Superadmin |
| `DELETE` | `/api/server-rooms/:id` | — | `204`, `401`, `403`, `404` | Superadmin |
| `GET` | `/api/users` | Query: `?role=` | `200`, `401`, `403` | Superadmin (alle staf & clients), NOC Admin (clients), Client (eigen company) |
| `POST` | `/api/users` | `{ email, password, role, first_name, last_name, phone?, company_id? }` | `201`, `400`, `401`, `403`, `404`, `409` | Superadmin (alle rollen), NOC Admin (enkel `client`) |
| `PUT` | `/api/users/:id` | `{ email?, password?, role?, first_name?, last_name?, phone?, company_id?, is_active? }` | `200`, `400`, `401`, `403`, `404`, `409` | Superadmin (alle), NOC Admin (enkel `client`) |
| `DELETE` | `/api/users/:id` | — | `204`, `400`, `401`, `403`, `404` | Superadmin (behalve zichzelf), NOC Admin (enkel `client`) |
| `GET` | `/api/badgeowners` | Query: `?company_id=` | `200`, `401`, `403` | Superadmin, NOC Admin, Security (read-only); Client (eigen company) |
| `GET` | `/api/badgeowners/:id` | — | `200`, `401`, `403`, `404` | Alle rollen binnen eigen scope |
| `POST` | `/api/badgeowners` | `{ email, password, first_name, last_name, phone?, emergency_contact?, company_id?, badge_uid?, badge_type, status?, valid_from?, valid_until?, notes?, room_ids[] }` | `201`, `400`, `401`, `403`, `404`, `409` | Superadmin, NOC Admin, Client (eigen company) |
| `POST` | `/api/badgeowners/day-visitor` | `{ first_name, last_name, email, phone?, company_id, visitor_origin: "partner_company"\|"external", source_badgeowner_id?, source_company_id?, clearance_level?, duration_hours (1-24), notes?, room_ids[] }` | `201`, `400`, `401`, `403`, `404`, `409` | Security, Superadmin, NOC Admin — 1-dagsbezoekersbadge (eigen-site clearance voor ander bedrijf, laagste clearance `standard` voor externe bezoekers) |
| `PUT` | `/api/badgeowners/:id` | Zelfde velden als `POST` (optioneel) | `200`, `400`, `401`, `403`, `404`, `409` | Superadmin, NOC Admin, Client (eigen company) |
| `PATCH` | `/api/badgeowners/:id/status` | `{ status }` (`active` \| `suspended` \| `revoked`) | `200`, `400`, `401`, `403`, `404` | Superadmin, NOC Admin, Client (eigen company) |
| `DELETE` | `/api/badgeowners/:id` | — | `204`, `401`, `403`, `404` | Superadmin, NOC Admin, Client (eigen company) |
| `POST` | `/api/scanner/verify` | `{ badge_uid, room_code }` | `200`, `400`, `401`, `403`, `404` | Scanner (`x-scanner-key`) of Superadmin, NOC Admin, Security |
| `GET` | `/api/scanner/rooms/:roomCode/authorized` | — | `200`, `401`, `403`, `404` | Scanner (`x-scanner-key`) of Superadmin, NOC Admin, Security |
| `GET` | `/api/scanner/logs` | Query: `?limit=` | `200`, `401` | Alle rollen (gefilterd op eigen scope) |
| `GET` | `/api/scanner/sessions` | Query: `?status=active\|completed&room_code=&incident_at=&limit=` | `200`, `400`, `401`, `403` | Superadmin, NOC Admin, Security — bezoeklog (wie, binnenkomst, verblijfsduur, contact, werklogboek & incident-filter) |
| `POST` | `/api/scanner/sessions/:id/checkout` | — | `200`, `400`, `401`, `403`, `404` | Superadmin, NOC Admin, Security — actief ruimtebezoek uitchecken |
| `GET` | `/api/scanner/my-sessions` | — | `200`, `401` | Ingelogde gebruiker (Badgeowner) — eigen datacenter-bezoeken voor werklogboek |
| `PATCH` | `/api/scanner/my-sessions/:id/logbook` | `{ work_log: "string" }` | `200`, `400`, `401`, `404` | Ingelogde gebruiker (Badgeowner) — eigen werkverslag invullen (`WHERE id = ? AND user_id = ?`) |
| `GET` | `/api/scanner/simulation` | — | `200`, `401`, `403` | Superadmin, NOC Admin, Security |
| `POST` | `/api/scanner/simulation` | `{ enabled: boolean }` | `200`, `401`, `403` | Superadmin, NOC Admin, Security |

---

## Architecturale Notities

- **Volledig zonder RxJS:** Alle API-verzoeken lopen via de native `fetch()`-API in [ApiService](app/src/app/core/api.service.ts). State en formulieren draaien volledig op Angular 22 Signals (`signal`, `computed`, `effect`) en Signal Forms (`@angular/forms/signals`).
- **JWT & thema in `sessionStorage`:** [AuthService](app/src/app/core/auth.service.ts) slaat het token enkel op in `sessionStorage` (`dc_badge_jwt`), zodat meerdere rollen tegelijk in verschillende tabbladen getest kunnen worden. [ThemeService](app/src/app/core/theme.service.ts) biedt een licht/donker-themaschakelaar in de topbar met sessie-opslag (`dc_theme`).
- **Live synchronisatie zonder harde refresh:** Mutaties en scannerpogingen sturen direct een WebSocket-event via [hub.js](api/src/ws/hub.js). [RealtimeService](app/src/app/core/realtime.service.ts) werkt domein-signals, een live event-ticker en het aantal actieve operators direct bij — met automatische fallback-polling (10s) wanneer de WebSocket-verbinding tijdelijk wegvalt.
- **Bedrijfsregels afgedwongen op database- én API-niveau:**
  - Elke `client` en `badgeowner` behoort verplicht tot een `company` (`CHECK`-constraint in SQLite + validatie in de routes), waarbij één company meerdere clients kan hebben (`client@nordcloud.be` en `client2@nordcloud.be`).
  - Companies bezitten serverruimtes over meerdere zalen en meerdere datacenters (`DC-BRU-01`, `DC-ANT-01`, `DC-GNT-01`).
  - Toegang wordt per individuele serverruimte toegekend (`badgeowner_room_access`): pogingen om een ruimte van een ander bedrijf te koppelen worden geweigerd met `400 Bad Request`.

---

## AI-Logboek

### Gebruikte AI-tools
1. **Antigravity (Google DeepMind / Gemini)** — gebruikt voor de architectuuropzet, het schrijven van de Express REST API, het SQLite-schema, de Angular 22-componenten en de integratieverificatie.
2. **Angular CLI 22 MCP Server (`ng mcp`)** — geconfigureerd in [.vscode/mcp.json](.vscode/mcp.json) en [.cursor/mcp.json](.cursor/mcp.json) en bevraagd via `get_best_practices` voor actuele Angular 22-standaarden (`@Service()`, standaard `OnPush`, stabiele Signal Forms uit `@angular/forms/signals` en native `@if`/`@for`/`@switch`).

### Drie belangrijkste prompts
1. **Fullstack opzet & bedrijfsregels:**
   > *"Bouw een fullstackapplicatie voor toegangsbadgemanagement in een datacenter opgesplitst in `api/` (Express) en `app/` (Angular 22) met 5 rollen, bedrijfsregels voor companies/datacenters/zalen/serverruimtes, JWT in sessionStorage, live updates via WebSockets zonder harde refresh en zonder RxJS."*
2. **Beveiligingscontrole & veelgemaakte fouten:**
   > *"Controleer de volledige codebase op veelgemaakte AI-fouten: geen secrets in Angular, geen RxJS of oude `*ngIf`/`*ngFor`-syntax, immutable signal-updates, SQL-placeholders en eigendomscontroles in `WHERE`-clausules, correcte HTTP-statuscodes (`201`, `204`, `400`) en `.env` in `.gitignore`."*
3. **UX-verfijning & thema-ondersteuning:**
   > *"Maak de applicatie levendiger met live scanner-verkeer, verwijder de demo-rolknoppen van de loginpagina terwijl de rollen in de database en code behouden blijven, en geef gebruikers één duidelijke schakelaar voor een licht en donker thema."*

### Eigen aanpassingen en verbeteringen op de AI-code
1. **ESM `dotenv`-laadvolgorde en SQL-niveau eigendomscontrole ([config.js](api/src/config.js), [badgeowners.js](api/src/routes/badgeowners.js), [users.js](api/src/routes/users.js)):**
   - *Oorspronkelijk:* `import 'dotenv/config'` stond in `server.js` na de import van `config.js`, waardoor `process.env` al gelezen was voordat `.env` geladen werd; `UPDATE`/`DELETE`-queries filterden enkel op `WHERE id = ?`.
   - *Verbetering:* `dotenv.config()` verplaatst naar de bovenkant van `config.js` (met [api/.env.example](api/.env.example)), en defensieve `AND company_id = ? AND role = 'badgeowner'` / `AND user_id = ?` / `AND role = 'client'` voorwaarden rechtstreeks in de SQL `WHERE`-clausules toegevoegd.
2. **Bescherming tegen overschrijven van formulierinvoer bij live WebSocket-updates ([profile.component.ts](app/src/app/features/profile/profile.component.ts)):**
   - *Oorspronkelijk:* Bij elk WebSocket-event werd het profielformulier volledig gereset met de nieuwe serverdata.
   - *Verbetering:* Een check op `!this.profileForm().dirty()` toegevoegd zodat de badgegegevens en scanlogs wél live updaten, zonder dat onopgeslagen typewerk van de gebruiker verloren gaat.
3. **Opschonen van loginpagina en vereenvoudigen van de themaschakelaar ([login.component.ts](app/src/app/features/login/login.component.ts), [shell.component.ts](app/src/app/layout/shell.component.ts)):**
   - *Oorspronkelijk:* De loginpagina toonde hardcoded demo-credentials met 1-klik knoppen en er waren twee aparte knoppen om het thema te wisselen (topbar én profielpagina).
   - *Verbetering:* Demo-wachtwoorden volledig uit de frontend verwijderd voor betere beveiliging en de dubbele themaknop teruggebracht naar één centrale schakelaar in de topbar.
