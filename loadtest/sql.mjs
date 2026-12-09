// Read-only SQL against the staging database, for checks and sampling.
// Either DATABASE_URL (direct Postgres), or SUPABASE_PROJECT_REF with
// SUPABASE_ACCESS_TOKEN (Supabase Management API).
export async function connect() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    return { query: async (text) => (await client.query(text)).rows, end: () => client.end() };
  }
  const ref = process.env.SUPABASE_PROJECT_REF;
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!ref || !token) {
    console.error("Set DATABASE_URL, or SUPABASE_PROJECT_REF and SUPABASE_ACCESS_TOKEN");
    process.exit(2);
  }
  return {
    query: async (text) => {
      const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({ query: text, read_only: true }),
      });
      if (!response.ok) throw new Error(`query failed: ${response.status} ${(await response.text()).slice(0, 300)}`);
      return response.json();
    },
    end: async () => {},
  };
}
