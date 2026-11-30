import { Image } from 'expo-image';
import type { PropsWithChildren, ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useColorScheme,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from 'react-native';
import { tmdbImage } from '@/lib/supabase';

const palette = {
  light: {
    bg: '#f6f4ef',
    card: '#ffffff',
    text: '#1c1a17',
    muted: '#6b665d',
    placeholder: '#b3ada2',
    border: '#e3ded3',
    accent: '#a8820f',
    accentText: '#ffffff',
    danger: '#b3261e',
    success: '#2e7d32',
    warning: '#a35f00',
  },
  dark: {
    bg: '#121110',
    card: '#1e1c1a',
    text: '#f2efe8',
    muted: '#a39e94',
    placeholder: '#5f5b54',
    border: '#34312c',
    accent: '#d9b44a',
    accentText: '#1c1a17',
    danger: '#f2867e',
    success: '#7cc47f',
    warning: '#f0b45a',
  },
};

export type Theme = typeof palette.light;

export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? palette.dark : palette.light;
}

export function Screen({ children, scroll = true }: PropsWithChildren<{ scroll?: boolean }>) {
  const t = useTheme();
  const inner = <View style={styles.screenInner}>{children}</View>;
  return (
    <View style={[styles.screen, { backgroundColor: t.bg }]}>
      {scroll ? <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">{inner}</ScrollView> : inner}
    </View>
  );
}

export function Title({ children }: PropsWithChildren) {
  const t = useTheme();
  return <Text style={[styles.title, { color: t.text }]}>{children}</Text>;
}

export function Heading({ children, right }: PropsWithChildren<{ right?: ReactNode }>) {
  const t = useTheme();
  return (
    <View style={styles.row}>
      <Text style={[styles.heading, { color: t.text, flex: 1 }]}>{children}</Text>
      {right}
    </View>
  );
}

export function Body({ muted, style, ...props }: TextProps & { muted?: boolean }) {
  const t = useTheme();
  return <Text {...props} style={[styles.body, { color: muted ? t.muted : t.text }, style]} />;
}

export function Card({ children, onPress, style }: PropsWithChildren<{ onPress?: () => void; style?: ViewStyle }>) {
  const t = useTheme();
  const base = [styles.card, { backgroundColor: t.card, borderColor: t.border }, style];
  if (!onPress) return <View style={base}>{children}</View>;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.7 }]}>
      {children}
    </Pressable>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  small?: boolean;
};

export function Button({ title, onPress, variant = 'primary', disabled, loading, small }: ButtonProps) {
  const t = useTheme();
  const bg = { primary: t.accent, secondary: t.card, danger: t.card, ghost: 'transparent' }[variant];
  const fg = { primary: t.accentText, secondary: t.text, danger: t.danger, ghost: t.accent }[variant];
  const border = variant === 'secondary' || variant === 'danger' ? t.border : 'transparent';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.5 : pressed ? 0.75 : 1 },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[styles.buttonText, small && { fontSize: 14 }, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...props }: TextInputProps & { label?: string }) {
  const t = useTheme();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={[styles.label, { color: t.muted }]}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={t.placeholder}
        {...props}
        style={[
          styles.input,
          { color: t.text, backgroundColor: t.card, borderColor: t.border },
          props.multiline && { minHeight: 96, textAlignVertical: 'top' },
          props.style,
        ]}
      />
    </View>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  const t = useTheme();
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return <Text style={{ color: t.danger }}>{message}</Text>;
}

export function Loading() {
  const t = useTheme();
  return (
    <View style={{ padding: 32, alignItems: 'center' }}>
      <ActivityIndicator color={t.accent} />
    </View>
  );
}

export function Empty({ children }: PropsWithChildren) {
  return <Body muted style={{ textAlign: 'center', paddingVertical: 16 }}>{children}</Body>;
}

export function Poster({ path, size = 56 }: { path: string | null | undefined; size?: number }) {
  const t = useTheme();
  const uri = tmdbImage(path, size > 92 ? 'w342' : 'w92');
  const dims = { width: size, height: size * 1.5, borderRadius: 6, backgroundColor: t.border };
  return uri ? <Image source={{ uri }} style={dims} contentFit="cover" transition={150} /> : <View style={dims} />;
}

export function Pill({ label, active, onPress }: { label: string; active?: boolean; onPress?: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={[styles.pill, { borderColor: active ? t.accent : t.border, backgroundColor: active ? t.accent : 'transparent' }]}
    >
      <Text style={{ color: active ? t.accentText : t.text, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** In-app confirm dialog (browser confirm() is unstyled and blocks the page). */
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  loading,
  destructive,
  children,
}: PropsWithChildren<{
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  loading?: boolean;
  destructive?: boolean;
}>) {
  const t = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        <Pressable style={[styles.dialog, { backgroundColor: t.card, borderColor: t.border }]} onPress={() => {}}>
          <Text style={[styles.heading, { color: t.text }]}>{title}</Text>
          {message ? <Body muted>{message}</Body> : null}
          {children}
          <View style={[styles.row, { justifyContent: 'flex-end', gap: 8 }]}>
            <Button title="Cancel" variant="ghost" onPress={onCancel} small />
            <Button title={confirmLabel} variant={destructive ? 'danger' : 'primary'} onPress={onConfirm} loading={loading} small />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  screenInner: { width: '100%', maxWidth: 720, alignSelf: 'center', padding: 16, gap: 16 },
  title: { fontSize: 28, fontWeight: '800' },
  heading: { fontSize: 18, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 22 },
  label: { fontSize: 13, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, padding: 14, gap: 6 },
  button: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, alignItems: 'center', borderWidth: 1 },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 12 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  pill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 24 },
  dialog: { borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, padding: 20, gap: 14, width: '100%', maxWidth: 420, alignSelf: 'center' },
});
