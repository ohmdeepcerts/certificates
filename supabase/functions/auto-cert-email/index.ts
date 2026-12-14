// auto-cert-email was retired on 14 Dec 2026. It was never used.
// It reads nothing and sends nothing. Safe to delete from the dashboard.
// The earlier code is in the project history: supabase/functions/auto-cert-email/index.ts
Deno.serve(() =>
  new Response(JSON.stringify({ error: "This function has been removed" }), {
    status: 410,
    headers: { "Content-Type": "application/json" },
  }),
);
