// send-email sends the certificate emails through Brevo.
//
// Only signed-in, active staff can use it, and only for the kind of email the app itself sends: one
// address, a few copies, at most one PDF. Who it is from always comes from Settings.
//
// The Brevo key stays on the server and is never sent to a browser. An admin replaces it in
// Settings > Email: it is checked with Brevo and kept in the database vault. Until one has been saved
// there, the function's own BREVO_API_KEY secret is used.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const BREVO = "https://api.brevo.com/v3";
const MAX_REQUEST = 15_000_000; // the whole request
const MAX_PDF = 14_000_000;     // letters of base64, which is a PDF of about 10 MB
const MAX_HTML = 500_000;
const MAX_CC = 5;
const PAYLOAD = ["sender", "to", "cc", "bcc", "subject", "htmlContent", "attachment"];

// Something this function will not do. The message is shown to the member of staff.
class Refused extends Error {}

const env = (name: string) => Deno.env.get(name)!;

// One database call. With the caller's sign-in it answers as that person; with the service key it can
// use what only the server may.
function database(path: string, auth: string, apikey: string, body?: unknown) {
  return fetch(env("SUPABASE_URL") + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { apikey, Authorization: auth, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function asServer(path: string, body?: unknown) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await database(path, `Bearer ${key}`, key, body);
  if (!res.ok) throw new Error("Could not read the email settings, please try again");
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

// Only signed-in, active staff may send. The platform's JWT check is not enough on its own, as the
// website's public key passes it. So the database is asked, with the caller's own sign-in, using the
// same rule that protects the records.
async function isActiveStaff(auth: string): Promise<boolean> {
  const res = await database("/rest/v1/rpc/is_active_staff", auth, env("SUPABASE_ANON_KEY"), {});
  if (res.status === 401 || res.status === 403) return false;
  if (!res.ok) throw new Error("Could not check your account, please try again");
  return (await res.json()) === true;
}

async function isAdmin(auth: string): Promise<boolean> {
  const who = await database("/auth/v1/user", auth, env("SUPABASE_ANON_KEY"));
  if (!who.ok) return false;
  const { id } = await who.json();
  const res = await database("/rest/v1/rpc/is_admin", auth, env("SUPABASE_ANON_KEY"), { uid: id });
  return res.ok && (await res.json()) === true;
}

// ---- The Brevo key ----

async function brevoKey(): Promise<{ key: string; saved: boolean }> {
  const stored = await asServer("/rest/v1/rpc/email_get_key", {});
  if (typeof stored === "string" && stored) return { key: stored, saved: true };
  return { key: Deno.env.get("BREVO_API_KEY") ?? "", saved: false };
}

// true: Brevo accepts the key. false: it does not. null: Brevo could not be asked.
async function brevoAccepts(key: string): Promise<boolean | null> {
  const res = await fetch(`${BREVO}/account`, {
    headers: { accept: "application/json", "api-key": key },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (res?.ok) return true;
  return res && (res.status === 401 || res.status === 403) ? false : null;
}

// What an admin can ask: is the key working, and replace it. The key itself is never sent back.
async function keyRequest(body: Record<string, unknown>) {
  if (body.action === "status") {
    const { key, saved } = await brevoKey();
    return reply(200, { ok: true, saved, working: key ? await brevoAccepts(key) : false });
  }
  if (body.action === "set_key") {
    const key = String(body.key ?? "").trim();
    if (!/^xkeysib-[A-Za-z0-9-]{20,200}$/.test(key)) {
      return reply(200, { ok: false, error: "That does not look like a Brevo API key. It starts with xkeysib-" });
    }
    const accepted = await brevoAccepts(key);
    if (accepted !== true) {
      return reply(200, {
        ok: false,
        error: accepted === false ? "Brevo did not accept that key" : "Brevo could not be reached to check the key. Please try again",
      });
    }
    await asServer("/rest/v1/rpc/email_set_key", { p_key: key });
    return reply(200, { ok: true });
  }
  return reply(400, { error: "Unknown request" });
}

// ---- The email ----

const isEmail = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

const oneLine = (v: unknown) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim() : "");

function people(list: unknown, max: number, label: string) {
  if (!Array.isArray(list) || list.length < 1 || list.length > max) {
    throw new Refused(max === 1 ? `${label}: one address only` : `${label}: ${max} addresses at most`);
  }
  return list.map((p) => {
    if (!isEmail(p?.email)) throw new Refused(`${label}: that is not a valid email address`);
    const name = oneLine(p.name).slice(0, 200);
    return name ? { email: p.email, name } : { email: p.email };
  });
}

function pdf(list: unknown) {
  if (!Array.isArray(list) || list.length !== 1) throw new Refused("Only one attachment can be sent");
  const name = oneLine(list[0]?.name);
  const content = list[0]?.content;
  if (name.length > 200 || !/^[^/\\]+\.pdf$/i.test(name)) throw new Refused("Only a PDF can be attached");
  if (typeof content !== "string" || !content.startsWith("JVBER")) throw new Refused("The attachment is not a PDF");
  if (content.length > MAX_PDF) throw new Refused("The PDF is too large to email (10 MB at most)");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(content)) throw new Refused("The attachment is not a PDF");
  return { name, content };
}

// The email is rebuilt from only what the app sends, so nothing else reaches Brevo. A "sender" in
// the request is ignored.
function buildEmail(p: Record<string, unknown>) {
  const extra = Object.keys(p).find((k) => !PAYLOAD.includes(k));
  if (extra) throw new Refused(`This app does not send "${extra.slice(0, 40)}"`);
  const subject = oneLine(p.subject);
  if (!subject || subject.length > 500) throw new Refused("The subject is empty or too long");
  const html = p.htmlContent;
  if (typeof html !== "string" || !html.trim() || html.length > MAX_HTML) {
    throw new Refused("The message is empty or too long");
  }
  const mail: Record<string, unknown> = { to: people(p.to, 1, "To"), subject, htmlContent: html };
  if (p.cc !== undefined) mail.cc = people(p.cc, MAX_CC, "CC");
  if (p.bcc !== undefined) mail.bcc = people(p.bcc, 1, "BCC");
  if (p.attachment !== undefined) mail.attachment = [pdf(p.attachment)];
  return mail;
}

async function sender() {
  const rows: { key: string; value: string | null }[] = await asServer(
    "/rest/v1/app_config?select=key,value&key=in.(email_from,email_from_name,pat_co_name,gas_co_name)",
  );
  const s = Object.fromEntries(rows.map((r) => [r.key, (r.value ?? "").trim()]));
  return {
    email: (s.email_from || "Compliance@ohmelectricals.co.uk").toLowerCase(),
    name: s.email_from_name || s.pat_co_name || s.gas_co_name || "OHM Electrical Engineering Ltd",
  };
}

async function send(mail: Record<string, unknown>) {
  const { key } = await brevoKey();
  if (!key) return reply(500, { error: "Email service not configured" });
  const res = await fetch(`${BREVO}/smtp/email`, {
    method: "POST",
    headers: { accept: "application/json", "api-key": key, "content-type": "application/json" },
    body: JSON.stringify({ sender: await sender(), ...mail }),
  });
  const out = await res.json().catch(() => ({})) as { message?: string; messageId?: string };
  if (!res.ok) return reply(502, { error: "Brevo refused the email: " + (out.message || "HTTP " + res.status) });
  return reply(200, { ok: true, messageId: out.messageId || "" });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!(await isActiveStaff(auth))) {
      return reply(401, { error: "Sign in with an active staff account to send email" });
    }
    if (req.method !== "POST") return reply(405, { error: "Use POST" });

    const tooLarge = "That email is too large to send";
    if (Number(req.headers.get("content-length") ?? 0) > MAX_REQUEST) throw new Refused(tooLarge);
    const text = await req.text();
    if (text.length > MAX_REQUEST) throw new Refused(tooLarge);
    let body: Record<string, unknown> | null = null;
    try {
      body = JSON.parse(text);
    } catch { /* refused below */ }
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Refused("Bad request");

    if (body.action !== undefined) {
      if (!(await isAdmin(auth))) return reply(403, { error: "Admins only" });
      return await keyRequest(body);
    }
    return await send(buildEmail(body));
  } catch (e) {
    if (e instanceof Refused) return reply(400, { error: e.message });
    console.error("send-email failed:", (e as Error).message);
    return reply(500, { error: (e as Error).message });
  }
});
