// Adds people who haven't signed up yet, and links their emails, the same way an admin's "Add a
// person" and "Link email" do. Safe to re-run:
//  - a name that doesn't exist yet → an auth user (placeholder address unless an email is given),
//    marked as added by the given admin
//  - a person an admin added, now with an email → the email is linked, so signing in with it
//    (Google or an email link) opens their account and history
//  - an email that already belongs to someone else (they signed up first) → reported; merge
//    them in the app (People › the person › Already signed up?)
//
// The file is JSON, any of:
//   ["Celeste S.", ...]
//   [{ "name": "Celeste S.", "email": "celeste@example.com" }, ...]
//   { "contestants": [{ "name": ... }] }          (private/oscars-2024-contestants.json)
//
// Usage:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
//     node scripts/add-people.ts <people.json> <admin email>
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';

type Entry = { name: string; email?: string };

const [file, adminEmail] = process.argv.slice(2);
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
if (!file || !adminEmail || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Usage: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/add-people.ts <people.json> <admin email>');
  process.exit(1);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const raw = JSON.parse(readFileSync(file, 'utf8')) as (string | Entry)[] | { contestants: Entry[] };
const entries: Entry[] = (Array.isArray(raw) ? raw : raw.contestants)
  .map((e) => (typeof e === 'string' ? { name: e } : e))
  .map((e) => ({ name: e.name.trim(), email: e.email?.trim().toLowerCase() || undefined }))
  .filter((e) => e.name);
const bad = entries.filter((e) => e.email && !EMAIL_RE.test(e.email));
if (bad.length) {
  console.error(`These emails look wrong: ${bad.map((e) => `${e.name} <${e.email}>`).join(', ')}`);
  process.exit(1);
}

const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });

const { data: admin, error: adminError } = await db.from('profiles').select('id, is_app_admin').ilike('email', adminEmail).maybeSingle();
if (adminError || !admin?.is_app_admin) {
  console.error(`${adminEmail} isn't an app admin (${adminError?.message ?? 'set profiles.is_app_admin first'})`);
  process.exit(1);
}

type Profile = { id: string; display_name: string; email: string | null; added_by: string | null };
const { data: profiles, error } = await db.from('profiles').select('id, display_name, email, added_by');
if (error) throw error;
const byName = new Map<string, Profile>();
const byEmail = new Map<string, Profile>();
for (const p of profiles as Profile[]) {
  byName.set(p.display_name.trim().toLowerCase(), p);
  if (p.email) byEmail.set(p.email.toLowerCase(), p);
}
const audit = (action: string, targetId: string, detail: Record<string, unknown>) =>
  db.from('admin_actions').insert({ admin_id: admin.id, action, target_id: targetId, detail: { ...detail, via: 'scripts/add-people.ts' } });

const counts = { added: 0, linked: 0, unchanged: 0, conflicts: 0 };
for (const { name, email } of entries) {
  const person = byName.get(name.toLowerCase());
  const owner = email ? byEmail.get(email) : undefined;

  if (owner && owner.id !== person?.id) {
    if (person) {
      console.log(`MERGE ${name}: ${email} already belongs to "${owner.display_name}". In the app: People › ${name} › Already signed up?`);
      counts.conflicts++;
    } else {
      // Nothing to merge: they signed up before being added.
      console.log(`skip  ${name}: already signed up as "${owner.display_name}" <${email}>`);
      counts.unchanged++;
    }
    continue;
  }

  if (!person) {
    const { data, error: createError } = await db.auth.admin.createUser({
      email: email ?? `person-${randomUUID()}@people.noveltybuckets.invalid`,
      email_confirm: true,
      user_metadata: { full_name: name },
    });
    if (createError) throw new Error(`${name}: ${createError.message}`);
    const { error: updateError } = await db.from('profiles').update({ added_by: admin.id, display_name: name, email: email ?? null }).eq('id', data.user.id);
    if (updateError) throw new Error(`${name}: ${updateError.message}`);
    await audit('create_person', data.user.id, { name, email: email ?? null });
    const created = { id: data.user.id, display_name: name, email: email ?? null, added_by: admin.id };
    byName.set(name.toLowerCase(), created);
    if (email) byEmail.set(email, created);
    console.log(`added ${name}${email ? ` <${email}>` : ''}`);
    counts.added++;
    continue;
  }

  if (!email || person.email === email) {
    counts.unchanged++;
    continue;
  }
  if (!person.added_by) {
    console.log(`skip  ${name}: signed up on their own as ${person.email}; not changing their email`);
    counts.unchanged++;
    continue;
  }
  const { error: linkError } = await db.auth.admin.updateUserById(person.id, { email, email_confirm: true });
  if (linkError) throw new Error(`${name}: ${linkError.message}`);
  await db.from('profiles').update({ email }).eq('id', person.id);
  await audit('link_email', person.id, { email });
  byEmail.set(email, { ...person, email });
  console.log(`linked ${name} <${email}>`);
  counts.linked++;
}
console.log(`Added ${counts.added}, linked ${counts.linked}, unchanged ${counts.unchanged}, need merging ${counts.conflicts}.`);
