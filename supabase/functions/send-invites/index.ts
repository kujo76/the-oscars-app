// Creates invite rows for a group and emails each address a join link.
// Body: { groupId: string, emails?: string[], phones?: string[], appUrl: string }
// Phone invites are stored (status pending) and returned with their links so the
// owner can text them from their own phone; SMS delivery can be added here later.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/cors.ts';

const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY');
const INVITE_FROM = Deno.env.get('INVITE_FROM_EMAIL') ?? 'Novelty Buckets <onboarding@resend.dev>';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  // Act as the calling user so RLS enforces that only group admins can invite.
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return json({ error: 'not authenticated' }, 401);

  const { groupId, emails = [], phones = [], appUrl } = await req.json().catch(() => ({}));
  if (!groupId || typeof appUrl !== 'string') return json({ error: 'groupId and appUrl are required' }, 400);

  const cleanEmails = [...new Set((emails as string[]).map((e) => e.trim().toLowerCase()).filter((e) => EMAIL_RE.test(e)))];
  const cleanPhones = [...new Set((phones as string[]).map((p) => p.replace(/[^\d+]/g, '')).filter((p) => p.length >= 7))];
  if (cleanEmails.length + cleanPhones.length === 0) return json({ invites: [] });

  const rows = [
    ...cleanEmails.map((email) => ({ group_id: groupId, email, invited_by: user.id })),
    ...cleanPhones.map((phone) => ({ group_id: groupId, phone, invited_by: user.id })),
  ];
  const { data: invites, error } = await supabase
    .from('group_invites')
    .insert(rows)
    .select('id, email, phone, token');
  if (error) return json({ error: error.message }, 403);

  const { data: group } = await supabase.from('groups').select('name').eq('id', groupId).single();
  const groupName = group?.name ?? 'a Novelty Buckets group';
  const inviter = (user.user_metadata?.full_name as string | undefined) ?? user.email ?? 'A friend';
  const base = appUrl.replace(/\/$/, '');

  const results = await Promise.all(
    invites!.map(async (inv) => {
      const link = `${base}/join/${inv.token}`;
      if (!inv.email) return { ...inv, link, sent: false };
      if (!RESEND_API_KEY) return { ...inv, link, sent: false, error: 'RESEND_API_KEY not configured' };
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: INVITE_FROM,
          to: inv.email,
          subject: `${inviter} invited you to join ${groupName}`,
          html: `<p>${escapeHtml(inviter)} invited you to join <strong>${escapeHtml(groupName)}</strong>.</p>
                 <p><a href="${link}">Join the group</a></p>
                 <p>Sign in with Google using this email address and you'll be added automatically.</p>`,
        }),
      });
      return { ...inv, link, sent: res.ok, error: res.ok ? undefined : `Resend error ${res.status}` };
    }),
  );

  return json({ invites: results });
});
