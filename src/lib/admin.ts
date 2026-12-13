import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useAuth, useUserId } from './auth';
import { storage } from './storage';
import { supabase } from './supabase';
import type { GroupRole } from './types';

/** Someone in the app, as the admin's People screen sees them. */
export type Person = {
  id: string;
  display_name: string;
  /** Null for a person an admin added who has no email linked yet. */
  email: string | null;
  is_app_admin: boolean;
  /** Set when an admin added this person (rather than them signing up). */
  added_by: string | null;
  created_at: string;
  groups: { id: string; name: string; role: GroupRole }[];
};

/** One line on who someone is: admin, added by an admin (with or without an email), or signed up. */
export function personStatus(p: Person) {
  if (p.is_app_admin) return [p.email, 'App admin'].filter(Boolean).join(' · ');
  if (p.added_by) return p.email ? `Added by an admin · ${p.email}` : 'Added by an admin · no email yet';
  return p.email ?? 'Signed up';
}

function unwrap<T>({ data, error }: { data: T | null; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data as T;
}

/** Calls the `admin` Edge Function, surfacing its { error } message on failure. */
async function callAdmin<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin', { body });
  if (error) {
    const res = (error as { context?: Response }).context;
    const detail = res && typeof res.json === 'function' ? await res.json().catch(() => null) : null;
    throw new Error(detail?.error ?? error.message);
  }
  if (data?.error) throw new Error(data.error);
  return data as T;
}

export function useIsAppAdmin() {
  const userId = useUserId();
  const q = useQuery({
    queryKey: ['is-app-admin', userId],
    enabled: !!userId,
    queryFn: async () => unwrap(await supabase.rpc('is_app_admin')) as boolean,
  });
  return !!q.data;
}

export function usePeople() {
  return useQuery({
    queryKey: ['admin-people'],
    queryFn: async () => unwrap(await supabase.rpc('admin_people')) as Person[],
  });
}

export function useAllGroups() {
  return useQuery({
    queryKey: ['admin-groups'],
    queryFn: async () => unwrap(await supabase.rpc('admin_groups')) as { id: string; name: string }[],
  });
}

function useInvalidatePeople() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: ['admin-people'] });
    // Group membership changes show on group pages and leaderboards too.
    qc.invalidateQueries({ queryKey: ['group-members'] });
    qc.invalidateQueries({ queryKey: ['leaderboard'] });
  };
}

export function useCreatePerson() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: (input: { name: string; email?: string }) =>
      callAdmin<{ person: { id: string } }>({ action: 'create_person', ...input }).then((r) => r.person),
    onSuccess: invalidate,
  });
}

export function useRenamePerson() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: async ({ userId, name }: { userId: string; name: string }) =>
      unwrap(await supabase.rpc('admin_rename_person', { p_user: userId, p_name: name })),
    onSuccess: invalidate,
  });
}

export function useSetGroupMember() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: async ({ userId, groupId, member }: { userId: string; groupId: string; member: boolean }) =>
      unwrap(await supabase.rpc('admin_set_group_member', { p_user: userId, p_group: groupId, p_member: member })),
    onSuccess: invalidate,
  });
}

export type LinkEmailResult = { ok: true } | { conflict: { id: string; display_name: string } };

export function useLinkEmail() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: (input: { userId: string; email: string }) => callAdmin<LinkEmailResult>({ action: 'link_email', ...input }),
    onSuccess: invalidate,
  });
}

export function useMergePerson() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: (input: { fromId: string; intoId: string }) => callAdmin<{ ok: true }>({ action: 'merge_person', ...input }),
    onSuccess: invalidate,
  });
}

export function useDeletePerson() {
  const invalidate = useInvalidatePeople();
  return useMutation({
    mutationFn: (userId: string) => callAdmin<{ ok: true }>({ action: 'delete_person', userId }),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------------------
// Viewing the app as someone else
// ---------------------------------------------------------------------------
// The admin's own session is set aside in storage, and the app signs in as the other person
// with a one-time token from the Edge Function. "Back to admin" restores the admin's session.

const KEY = 'novelty-view-as';

type ViewAs = {
  person: { id: string; name: string };
  admin: { id: string; access_token: string; refresh_token: string };
};

function readViewAs(): ViewAs | null {
  try {
    const raw = storage?.getItem(KEY);
    return raw ? (JSON.parse(raw) as ViewAs) : null;
  } catch {
    return null;
  }
}

function writeViewAs(v: ViewAs | null) {
  if (!storage) throw new Error('Viewing as someone needs browser storage');
  if (v) storage.setItem(KEY, JSON.stringify(v));
  else storage.removeItem(KEY);
}

/** Who the admin is viewing the app as, if anyone. */
export function useViewingAs(): ViewAs['person'] | null {
  const { session } = useAuth();
  const v = readViewAs();
  return v && session?.user.id === v.person.id ? v.person : null;
}

export function useStartViewingAs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (person: { id: string; name: string }) => {
      const { data } = await supabase.auth.getSession();
      if (!data.session) throw new Error('Not signed in');
      const { token_hash } = await callAdmin<{ token_hash: string }>({ action: 'impersonate', userId: person.id });
      const { access_token, refresh_token, user } = data.session;
      writeViewAs({ person, admin: { id: user.id, access_token, refresh_token } });
      const { error } = await supabase.auth.verifyOtp({ token_hash, type: 'email' });
      if (error) {
        writeViewAs(null);
        throw error;
      }
    },
    onSuccess: () => {
      qc.clear();
      router.dismissAll();
      router.replace('/');
    },
  });
}

export function useStopViewingAs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const v = readViewAs();
      if (!v) throw new Error('Not viewing as anyone');
      // End the borrowed session on the server, then switch back to the admin's own.
      const { data } = await supabase.auth.getSession();
      if (data.session) {
        await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/auth/v1/logout?scope=local`, {
          method: 'POST',
          headers: {
            apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
            Authorization: `Bearer ${data.session.access_token}`,
          },
        }).catch(() => {});
      }
      const { error } = await supabase.auth.setSession(v.admin);
      writeViewAs(null);
      if (error) {
        // The admin's saved session no longer works; sign in again.
        await supabase.auth.signOut({ scope: 'local' });
        throw error;
      }
      return v.person.id;
    },
    onSuccess: (personId) => {
      qc.clear();
      router.dismissAll();
      router.replace({ pathname: '/admin/[userId]', params: { userId: personId } });
    },
  });
}
