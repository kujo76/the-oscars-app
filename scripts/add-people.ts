// Adds people who haven't signed up yet, the same way an admin's "Add a person" does: an auth
// user with a placeholder address, marked as added by the given admin. Names that already
// exist (any profile with the same display name) are skipped, so it's safe to re-run.
//
// The names file is JSON: either ["Celeste S.", ...] or { "contestants": [{ "name": ... }] }
// (the shape of private/oscars-2024-contestants.json).
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/add-people.ts <names.json> <admin email>
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [file, adminEmail] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!file || !adminEmail || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/add-people.ts <names.json> <admin email>');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(file, 'utf8')) as string[] | { contestants: { name: string }[] };
const names = (Array.isArray(raw) ? raw : raw.contestants.map((c) => c.name)).map((n) => n.trim()).filter(Boolean);
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: admin, error: adminError } = await db.from('profiles').select('id, is_app_admin').ilike('email', adminEmail).maybeSingle();
if (adminError || !admin?.is_app_admin) {
  console.error(`${adminEmail} isn't an app admin (${adminError?.message ?? 'set profiles.is_app_admin first'})`);
  process.exit(1);
}

const { data: profiles, error } = await db.from('profiles').select('display_name');
if (error) throw error;
const existing = new Set(profiles.map((p) => p.display_name.trim().toLowerCase()));

let added = 0;
for (const name of names) {
  if (existing.has(name.toLowerCase())) {
    console.log(`skip  ${name} (already exists)`);
    continue;
  }
  const { data, error: createError } = await db.auth.admin.createUser({
    email: `person-${randomUUID()}@people.noveltybuckets.invalid`,
    email_confirm: true,
    user_metadata: { full_name: name },
  });
  if (createError) throw new Error(`${name}: ${createError.message}`);
  const id = data.user.id;
  const { error: updateError } = await db.from('profiles').update({ added_by: admin.id, display_name: name, email: null }).eq('id', id);
  if (updateError) throw new Error(`${name}: ${updateError.message}`);
  await db.from('admin_actions').insert({ admin_id: admin.id, action: 'create_person', target_id: id, detail: { name, email: null, via: 'scripts/add-people.ts' } });
  existing.add(name.toLowerCase());
  added++;
  console.log(`added ${name}`);
}
console.log(`Added ${added} of ${names.length}.`);
