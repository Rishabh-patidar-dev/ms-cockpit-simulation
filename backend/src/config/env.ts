import 'dotenv/config';
import { z } from 'zod';
import path from 'node:path';

const bool = (d: boolean) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined ? d : v === 'true' || v === '1' || v === 'on'));

const int = (d: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? d : Number(v)))
    .pipe(z.number().int().nonnegative());

const num = (d: number) =>
  z
    .string()
    .optional()
    .transform((v) => (v === undefined || v === '' ? d : Number(v)))
    .pipe(z.number());

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: int(4000),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  JWT_SECRET: z.string().default('dev-only-insecure-secret'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),

  // FR-1 storage
  STORAGE_ROOT: z.string().default('./storage'),
  MAX_UPLOAD_BYTES: int(20 * 1024 * 1024),

  // FR-4 extraction
  EXTRACTION_PROVIDER: z.enum(['gemini', 'mock']).default('gemini'),
  GEMINI_API_KEY: z.string().optional().default(''),
  /**
   * Several keys, separated by commas, spaces or new lines. When one is expired, invalid or out of
   * quota (the free tier gives 20 requests a day per model) the next is used at once. GEMINI_API_KEY,
   * if also set, is tried after these.
   */
  GEMINI_API_KEYS: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  /**
   * One call to the model. Kept under five minutes: Node's fetch gives up waiting for a
   * reply at 300 s, which would surface as a bare "fetch failed".
   */
  EXTRACTION_TIMEOUT_MS: int(240_000),
  /**
   * Tried when the main model answers "high demand" (503) or "quota" (429). Those
   * answers are not billed, so waiting them out costs time, not money. Empty: no fallback.
   */
  GEMINI_FALLBACK_MODEL: z.string().default('gemini-3.5-flash'),
  /**
   * Where Gemini calls go instead of Google directly, e.g. https://bcc-outlook-intake.vercel.app/api/gemini
   * (api/gemini.ts): for when Google answers "User location is not supported" to this host. Empty: direct.
   */
  GEMINI_BASE_URL: z.string().optional().default(''),
  /** How many times an overloaded or rate-limited call is waited out before the attempt fails. */
  EXTRACTION_OVERLOAD_RETRIES: int(4),
  /**
   * A PDF longer than this is read a few pages per request (services/extraction/pages.ts): asked
   * for hundreds of lines at once, the model stops early. 0 reads every PDF in one request.
   */
  EXTRACTION_PAGES_PER_CALL: int(6),
  /** The same for a spreadsheet: one longer than this many rows is read this many rows per request. 0 for one request. */
  EXTRACTION_ROWS_PER_CALL: int(25),
  EXTRACTION_MAX_ATTEMPTS: int(3),
  EXTRACTION_POLL_MS: int(2000),
  CONFIDENCE_THRESHOLD: num(0.85),

  // FR-7.11 (OQ-01) — may the uploader approve their own record?
  SOD_REQUIRE_SEPARATE_APPROVER: bool(true),
  // FR-3.4 (OQ-02) — duplicate policy: warn | block
  DUPLICATE_POLICY: z.enum(['warn', 'block']).default('warn'),

  // The Sales Order document's prices as a share of the customer's PO prices: 1 is the same as the PO.
  // Below 1 is a demo setting (0.6 = 40% lower), because SAP's answer carries no prices of its own.
  SO_DOC_PRICE_FACTOR: num(1).refine((v) => v > 0, 'must be above 0'),

  // The company block, tax numbers and terms printed on the Sales Order document. Lines are separated by "|".
  // Anything left empty is left off the document; nothing is invented.
  SELLER_NAME: z.string().default('Millennium Semiconductors'),
  SELLER_ADDRESS: z.string().default(''),
  SELLER_CONTACT: z.string().default(''),
  SELLER_TAX_IDS: z.string().default(''),
  SO_TERMS: z.string().default(''),

  // FR-9 / FR-10 integration — IC-10: paths are configuration, never hard-coded
  INTEGRATION_ROOT: z.string().default('./integration'),
  COMPLETENESS_CONVENTION: z.enum(['rename', 'done_marker']).default('done_marker'),
  // sap_flat by default: the 18-column file the SAP team's program reads (their ZEE_API_LOG_TEST table).
  CSV_LAYOUT: z.enum(['single_file', 'header_lines_pair', 'sap_flat']).default('sap_flat'),
  /**
   * sap_flat is the SAP team's own file: one row per item, 18 named columns, always with a header
   * row. These fill the columns a customer's PO does not carry. The defaults are the values in
   * their sample file, to be confirmed by them.
   */
  SAP_FLAT_COMPANY_CODE: z.string().default('1710'),
  /** TA: SAP's standard sales order type, as in the SAP team's sample. */
  SAP_FLAT_DOC_TYPE: z.string().default('TA'),
  SAP_FLAT_STORAGE_LOCATION: z.string().default('BB01'),
  SAP_FLAT_CREATED_BY: z.string().default('COCKPIT'),
  SAP_FLAT_STATUS: z.string().default('OPEN'),
  CSV_DELIMITER: z.string().default(','),
  /** IC-07 — does the existing SAP job expect a column-name row? (OQ-03) */
  CSV_HEADER_ROW: bool(false),
  /**
   * FR-9.4 — how dates and decimals are written to SAP, whatever form the PO used.
   * iso 2026-09-17 · yyyymmdd 20260917 (SAP DATS) · dd.mm.yyyy 17.09.2026.
   * Both are provisional until OQ-03 is closed, like the rest of the layout.
   */
  /** dd.mm.yyyy by default: the SAP team's date fields are CHAR10 and their sample writes 25.09.2026. */
  CSV_DATE_FORMAT: z.enum(['iso', 'yyyymmdd', 'dd.mm.yyyy']).default('dd.mm.yyyy'),
  CSV_DECIMAL_SEPARATOR: z.enum(['.', ',']).default('.'),
  /** How each line of an outbound CSV ends: LF, or CR+LF as a file saved on a Windows PC has it. */
  // crlf by default: the SAP team's files end lines with CR+LF, and their program splits on it
  // (with LF alone it read the whole file as one line).
  CSV_LINE_ENDING: z.enum(['lf', 'crlf']).default('crlf'),
  SAP_RESULT_POLL_MS: int(3000),
  SAP_SLA_TIMEOUT_MS: int(60 * 60 * 1000),

  /**
   * ZEE_API_LOG — the SAP team's API that takes Sales Order numbers in table
   * IT_SALEORDERS (field VBELN, CHAR10). A direct call, alongside the folder drop.
   * off: not offered · mock: answered in-process, nothing leaves the Business Command Centre ·
   * live: POSTed to SAP_LOG_API_URL. Endpoint, transport and auth are still to be
   * confirmed by the SAP team, so all of them are configuration.
   */
  /**
   * The SAP object the call goes to: ZEE_API_LOG, or whatever the SAP team points us at
   * (ZEE_TEST_PROG for testing). It names the SOAP operation and labels the call on screen
   * and in the audit trail. Restricted to what an ABAP name can hold, because it is written
   * into XML.
   */
  SAP_LOG_API_NAME: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]{0,29}$/, 'must be an SAP object name: letters, digits and underscores, up to 30')
    .default('ZEE_API_LOG'),
  SAP_LOG_API_MODE: z.enum(['off', 'mock', 'live']).default('off'),
  SAP_LOG_API_URL: z.string().optional().default(''),
  /** json: {"IT_SALEORDERS":[{"VBELN":…}]} · soap: the function module's generated web service. */
  SAP_LOG_API_FORMAT: z.enum(['json', 'soap']).default('json'),
  SAP_LOG_API_USER: z.string().optional().default(''),
  SAP_LOG_API_PASSWORD: z.string().optional().default(''),
  /** Appended as ?sap-client=… when set. */
  SAP_CLIENT: z.string().optional().default(''),
  /** Gateway/ICF services that enforce CSRF reject a POST without a fetched token. */
  SAP_LOG_API_CSRF: bool(false),
  SAP_LOG_API_TIMEOUT_MS: int(30_000),

  // Workers
  WORKERS_ENABLED: bool(true),

  /**
   * Serve the built SPA from the API process when set. Used by the single-container
   * deployment so the UI and the API share an origin and CORS never applies.
   * Unset in local development, where Vite serves the UI and proxies /api.
   */
  WEB_ROOT: z.string().optional(),

  // SAP simulator
  SAP_SIM_POLL_MS: int(2000),
  SAP_SIM_PROCESSING_MS: int(4000),
  SAP_SIM_FAILURE_RATE: num(0.15),
  /**
   * The simulator invents Sales Order numbers. That is correct for a demo and
   * catastrophic against anything real, so it refuses to start when
   * NODE_ENV=production unless this is explicitly turned on.
   */
  SAP_SIM_ALLOW_IN_PRODUCTION: bool(false),

  /**
   * The assumptions behind "minutes saved" on the dashboard. These are estimates of how long
   * a person takes, not measurements, and the dashboard says so; set them to the customer's
   * own figures. Manual = keying a PO into SAP by hand. Review = checking what the Business Command Centre
   * read against the PDF, plus a little for each field that has to be corrected.
   */
  DASHBOARD_MANUAL_MIN_PER_PO: num(4),
  DASHBOARD_MANUAL_MIN_PER_LINE: num(1.5),
  DASHBOARD_REVIEW_MIN_PER_PO: num(1.5),
  DASHBOARD_REVIEW_MIN_PER_LINE: num(0.25),
  DASHBOARD_MIN_PER_CORRECTION: num(0.5),

  // ---- FR-14 notifications. Every channel is off until configured; the in-app inbox needs nothing.

  /** Where the app is reached, for the "Open" links in emails and Teams messages. */
  PUBLIC_BASE_URL: z.string().default('http://localhost:5190'),
  /**
   * The address SAP calls, shown in the "SAP link" box on a PO. Defaults to RENDER_EXTERNAL_URL
   * (Render sets it to the service's own https://….onrender.com), then PUBLIC_BASE_URL.
   */
  SAP_API_PUBLIC_URL: z.string().optional().default(''),
  RENDER_EXTERNAL_URL: z.string().optional().default(''),
  /** Read by docker/start.sh to start the simulator; here only so the SAP link box can warn about it. */
  RUN_SAP_SIMULATOR: bool(false),
  /** Email. Leave SMTP_HOST empty and no email is ever sent. */
  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: int(587),
  /** true for port 465 (TLS from the first byte); false for STARTTLS on 587 or a plain test relay. */
  SMTP_SECURE: bool(false),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  /** The From address, e.g. "Business Command Centre <po-cockpit@example.com>". */
  SMTP_FROM: z.string().optional().default(''),
  /**
   * Send every email to this one address instead of to its real recipients. For demos and
   * testing: seeded users have @cockpit.local addresses that go nowhere, and a trial should
   * not email real staff. The subject says who it was meant for.
   */
  NOTIFY_EMAIL_OVERRIDE_TO: z.string().optional().default(''),
  /**
   * A Microsoft Teams "Workflows" webhook URL for one shared channel (Workflows > "Post to a
   * channel when a webhook request is received"). The URL is a secret: anyone holding it can
   * post to the channel. Empty means no Teams messages.
   */
  NOTIFY_TEAMS_WEBHOOK_URL: z.string().optional().default(''),
  /** Which kinds go to Teams, comma-separated (e.g. "REVIEW_NEEDED,RECORD_FAILED"). Empty means all. */
  NOTIFY_TEAMS_KINDS: z.string().optional().default(''),
  NOTIFY_DELIVERY_POLL_MS: int(5000),
  /** An email or Teams message is tried this many times, with growing pauses, before it is given up on. */
  NOTIFY_MAX_ATTEMPTS: int(5),

  // ---- FR-9.13 the HTTPS door for SAP: it calls us (GET /orders, POST /results) with this key.

  /** At least 24 characters, random. Empty switches the SAP API off entirely. */
  SAP_API_KEY: z.string().optional().default(''),
  /** Comma-separated addresses or IPv4 ranges (103.44.1.206, 10.0.0.0/24). Empty allows any address. */
  SAP_API_ALLOWED_IPS: z.string().optional().default(''),
  /** The user name SAP puts in HTTP Basic login; the password is SAP_API_KEY. A Bearer or X-API-Key header needs no name. */
  SAP_API_USER: z.string().optional().default('sap'),
  /**
   * POST /api/integration/sap/echo records, without interpreting it, whatever SAP sends (raw text, headers,
   * a guess at the format), so a body in an unknown format can be seen and then mapped. It changes no order.
   * It sits behind the same key; set to false to switch it off once the real format is handled.
   */
  SAP_API_CAPTURE: bool(true),
  /**
   * How many proxies sit between the internet and this server, so the caller's real address
   * is read from X-Forwarded-For (Render: 3). With the wrong value an address allow-list
   * either blocks SAP or can be talked round, so it is set deliberately, never guessed.
   */
  TRUST_PROXY: int(0),

  // ---- Outlook email intake: PO PDFs emailed to one mailbox become records (Microsoft Graph).

  /** Off until the Azure app registration exists and the values below are filled in. */
  MAIL_INTAKE_ENABLED: bool(false),
  /** Directory (tenant) ID, Application (client) ID and a client secret of the Entra app registration. */
  MS_TENANT_ID: z.string().optional().default(''),
  MS_CLIENT_ID: z.string().optional().default(''),
  MS_CLIENT_SECRET: z.string().optional().default(''),
  /** The mailbox read, e.g. hello@innovunglobal.com. */
  MAIL_MAILBOX: z.string().optional().default(''),
  /**
   * The folder an Outlook rule moves PO mail into. Only this folder is read, so the rest of a shared
   * mailbox is never touched. Folders are found by display name, at the top level or under the Inbox.
   */
  MAIL_SOURCE_FOLDER: z.string().default('BCC-POC'),
  /** Where a mail goes once its PDFs are records. */
  MAIL_DONE_FOLDER: z.string().default('Imported'),
  /** Where a mail goes when nothing was imported from it: unknown sender, no PDF, an error. */
  MAIL_ATTENTION_FOLDER: z.string().default('Needs attention'),
  /** Comma-separated addresses or @domains allowed to send POs. Empty allows any sender. */
  MAIL_ALLOWED_SENDERS: z.string().optional().default(''),
  MAIL_POLL_MS: int(60_000),
  /**
   * How the app gets into the mailbox.
   * delegated: someone signs in once with "Connect Outlook" (Graph delegated Mail.ReadWrite). Works
   *   where nobody can approve an application permission, e.g. a GoDaddy-run Microsoft 365.
   * app: client credentials with the application permission Mail.ReadWrite (needs a Global Administrator).
   */
  MAIL_AUTH_MODE: z.enum(['delegated', 'app']).default('delegated'),
  /**
   * The sign-in return address registered in Entra (Authentication > Web). Empty: the address the
   * browser came from + /api/mail-intake/oauth/callback.
   */
  MAIL_OAUTH_REDIRECT_URI: z.string().optional().default(''),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${issues}`);
}

const raw = parsed.data;
const resolve = (p: string) => (path.isAbsolute(p) ? p : path.resolve(process.cwd(), p));

const integrationRoot = resolve(raw.INTEGRATION_ROOT);

export const env = {
  ...raw,
  STORAGE_ROOT: resolve(raw.STORAGE_ROOT),
  INTEGRATION_ROOT: integrationRoot,
  WEB_ROOT: raw.WEB_ROOT ? resolve(raw.WEB_ROOT) : undefined,
  paths: {
    documents: path.join(resolve(raw.STORAGE_ROOT), 'documents'),
    // docs/01-requirements.md §8.4
    outbound: path.join(integrationRoot, 'outbound'),
    // IC-11: staging must share a filesystem with outbound for the rename to be atomic
    staging: path.join(integrationRoot, 'outbound', '.staging'),
    inbound: path.join(integrationRoot, 'inbound'),
    archive: path.join(integrationRoot, 'inbound', 'archive'),
    quarantine: path.join(integrationRoot, 'inbound', 'quarantine'),
  },
} as const;

export type Env = typeof env;
