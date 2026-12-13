// App-admin actions that need Supabase's auth admin API. Only callers with profiles.is_app_admin.
// Body: { action, ... }
//   create_person { name, email? }      → { person: { id } }        a person who hasn't signed up yet
//   link_email    { userId, email }     → { ok } | { conflict: { id, display_name } }
//   merge_person  { fromId, intoId }    → { ok }   move an added person onto an existing account
//   delete_person { userId }            → { ok }   only people an admin added
//   impersonate   { userId }            → { token_hash }  for supabase.auth.verifyOtp({ type: 'email' })
// Every action is recorded in public.admin_actions.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Added people get an address that can never receive mail until a real one is linked. */
const placeholderEmail = () => `person-${crypto.randomUUID()}@people.noveltybuckets.invalid`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const url = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  // As the caller (so is_app_admin() and the admin_* SQL functions see who they are)…
  const asCaller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } });
  // …and with the service role, for auth.admin and the audit log.
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: { user } } = await asCaller.auth.getUser();
  if (!user) return json({ error: 'not authenticated' }, 401);
  const { data: isAdmin } = await asCaller.rpc('is_app_admin');
  if (!isAdmin) return json({ error: 'App admins only' }, 403);

  const body = await req.json().catch(() => ({}));
  const audit = (action: string, targetId: string | null, detail: Record<string, unknown> = {}) =>
    service.from('admin_actions').insert({ admin_id: user.id, action, target_id: targetId, detail });
  const profile = async (id: string) =>
    (await service.from('profiles').select('id, display_name, email, added_by, is_app_admin').eq('id', id).maybeSingle()).data;
  const cleanEmail = (e: unknown) => (typeof e === 'string' ? e.trim().toLowerCase() : '');

  try {
    switch (body.action) {
      case 'create_person': {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        const email = cleanEmail(body.email);
        if (!name) return json({ error: 'A name is required' }, 400);
        if (email && !EMAIL_RE.test(email)) return json({ error: 'That email address looks wrong' }, 400);
        const { data, error } = await service.auth.admin.createUser({
          email: email || placeholderEmail(),
          email_confirm: true,
          user_metadata: { full_name: name },
        });
        if (error) return json({ error: error.message }, 400);
        // The new-user trigger made the profile; mark who added them and hide the placeholder.
        await service.from('profiles').update({ added_by: user.id, display_name: name, email: email || null }).eq('id', data.user.id);
        await audit('create_person', data.user.id, { name, email: email || null });
        return json({ person: { id: data.user.id } });
      }

      case 'link_email': {
        const email = cleanEmail(body.email);
        if (!EMAIL_RE.test(email)) return json({ error: 'That email address looks wrong' }, 400);
        const target = await profile(body.userId);
        if (!target) return json({ error: 'Person not found' }, 404);
        if (!target.added_by) return json({ error: 'Only people an admin added can have their email changed here' }, 400);
        const { data: existing } = await service.from('profiles').select('id, display_name').ilike('email', email.replace(/[\\%_]/g, '\\$&')).neq('id', target.id).maybeSingle();
        if (existing) return json({ conflict: existing });
        const { error } = await service.auth.admin.updateUserById(target.id, { email, email_confirm: true });
        if (error) return json({ error: error.message }, 400);
        await service.from('profiles').update({ email }).eq('id', target.id);
        await audit('link_email', target.id, { email });
        return json({ ok: true });
      }

      case 'merge_person': {
        const from = await profile(body.fromId);
        if (!from) return json({ error: 'Person not found' }, 404);
        // The SQL function checks the caller is an admin and that `from` is an added person.
        const { error } = await asCaller.rpc('admin_merge_person', { p_from: body.fromId, p_into: body.intoId });
        if (error) return json({ error: error.message }, 400);
        const { error: delError } = await service.auth.admin.deleteUser(body.fromId);
        if (delError) return json({ error: delError.message }, 400);
        await audit('merge_person', body.intoId, { from: body.fromId, from_name: from.display_name });
        return json({ ok: true });
      }

      case 'delete_person': {
        const target = await profile(body.userId);
        if (!target) return json({ error: 'Person not found' }, 404);
        if (!target.added_by) return json({ error: 'Only people an admin added can be deleted here' }, 400);
        const { error } = await service.auth.admin.deleteUser(target.id);
        if (error) return json({ error: error.message }, 400);
        await audit('delete_person', null, { id: target.id, name: target.display_name });
        return json({ ok: true });
      }

      case 'impersonate': {
        const target = await profile(body.userId);
        if (!target) return json({ error: 'Person not found' }, 404);
        if (target.is_app_admin) return json({ error: "You can't view the app as another admin" }, 400);
        const { data: authUser, error: getError } = await service.auth.admin.getUserById(target.id);
        if (getError || !authUser.user.email) return json({ error: getError?.message ?? 'This person has no sign-in address' }, 400);
        // A one-time sign-in token for that user; nothing is emailed.
        const { data, error } = await service.auth.admin.generateLink({ type: 'magiclink', email: authUser.user.email });
        if (error) return json({ error: error.message }, 400);
        await audit('impersonate', target.id);
        return json({ token_hash: data.properties.hashed_token });
      }

      default:
        return json({ error: 'Unknown action' }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
