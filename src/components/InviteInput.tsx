import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Linking, Platform, Pressable, Share, Text, View } from 'react-native';
import type { InviteResult } from '@/lib/api';
import { Body, Button, Card, Field, styles, useTheme } from './ui';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[\d\s().-]{7,}$/;

export type InviteList = { emails: string[]; phones: string[] };

/** Splits pasted text on commas/whitespace/newlines into valid emails and phone numbers. */
export function parseContacts(text: string): InviteList & { invalid: string[] } {
  const emails: string[] = [];
  const phones: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean)) {
    if (EMAIL_RE.test(raw)) emails.push(raw.toLowerCase());
    else if (PHONE_RE.test(raw)) phones.push(raw.replace(/[^\d+]/g, ''));
    else invalid.push(raw);
  }
  return { emails, phones, invalid };
}

/** Multi-entry email / phone number collector shown as removable chips. */
export function InviteInput({ value, onChange }: { value: InviteList; onChange: (v: InviteList) => void }) {
  const t = useTheme();
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState<string[]>([]);

  const add = () => {
    const parsed = parseContacts(text);
    onChange({
      emails: [...new Set([...value.emails, ...parsed.emails])],
      phones: [...new Set([...value.phones, ...parsed.phones])],
    });
    setInvalid(parsed.invalid);
    setText(parsed.invalid.join(', '));
  };

  const chips = [
    ...value.emails.map((v) => ({ v, kind: 'emails' as const })),
    ...value.phones.map((v) => ({ v, kind: 'phones' as const })),
  ];

  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.row, { alignItems: 'flex-end' }]}>
        <View style={{ flex: 1 }}>
          <Field
            label="Invite by email or phone"
            value={text}
            onChangeText={setText}
            onSubmitEditing={add}
            autoCapitalize="none"
            placeholder="friend@example.com, 555-123-4567"
            returnKeyType="done"
          />
        </View>
        <Button title="Add" variant="secondary" onPress={add} disabled={!text.trim()} />
      </View>
      {text.trim() && !invalid.length ? <Text style={{ color: t.muted }}>Tap Add to include this.</Text> : null}
      {invalid.length ? <Text style={{ color: t.danger }}>Not an email or phone number: {invalid.join(', ')}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {chips.map(({ v, kind }) => (
          <Pressable
            key={kind + v}
            accessibilityLabel={`Remove ${v}`}
            onPress={() => onChange({ ...value, [kind]: value[kind].filter((x) => x !== v) })}
            style={[styles.pill, { borderColor: t.border, backgroundColor: t.card }]}
          >
            <Text style={{ color: t.text }}>
              {kind === 'phones' ? '📱 ' : '✉️ '}
              {v} ✕
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export async function shareLink(link: string, message: string) {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
    await Clipboard.setStringAsync(link);
    return 'copied' as const;
  }
  try {
    await Share.share(Platform.OS === 'ios' ? { message, url: link } : { message: `${message} ${link}` });
    return 'shared' as const;
  } catch {
    await Clipboard.setStringAsync(link);
    return 'copied' as const;
  }
}

/** After sending: emails confirm delivery; phone invites get a "Text link" share button. */
export function InviteResults({ results, groupName }: { results: InviteResult[]; groupName: string }) {
  const t = useTheme();
  const [copied, setCopied] = useState<string | null>(null);
  if (!results.length) return null;
  return (
    <Card>
      {results.map((r) => (
        <View key={r.id} style={[styles.row, { justifyContent: 'space-between' }]}>
          <View style={{ flex: 1 }}>
            <Body>{r.email ?? r.phone}</Body>
            <Text style={{ color: r.sent ? t.success : t.muted, fontSize: 13 }}>
              {r.sent ? 'Email sent' : r.email ? (r.error ?? 'Not sent') : 'Text them the link'}
            </Text>
          </View>
          <Button
            small
            variant="secondary"
            title={copied === r.id ? 'Copied!' : r.phone ? 'Text link' : 'Share link'}
            onPress={async () => {
              const message = `Join my Novelty Buckets group "${groupName}":`;
              // Phone invites open the user's own Messages app pre-filled (no SMS service needed).
              if (r.phone) {
                const body = encodeURIComponent(`${message} ${r.link}`);
                const opened = await Linking.openURL(`sms:${r.phone}?body=${body}`).then(() => true, () => false);
                if (opened) return;
              }
              const how = await shareLink(r.link, message);
              if (how === 'copied') setCopied(r.id);
            }}
          />
        </View>
      ))}
    </Card>
  );
}
