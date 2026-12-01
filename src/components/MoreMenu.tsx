import { type ComponentRef, useRef, useState } from 'react';
import { Modal, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { useTheme } from '@/components/ui';

export type MenuItem = { label: string; onPress: () => void; destructive?: boolean };

/** A "⋯" button that opens a small menu anchored under it. */
export function MoreMenu({ items, label = 'More options' }: { items: MenuItem[]; label?: string }) {
  const t = useTheme();
  const ref = useRef<ComponentRef<typeof Pressable>>(null);
  const { width } = useWindowDimensions();
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);

  const open = () =>
    ref.current?.measureInWindow((x, y, w, h) => setAnchor({ top: y + h + 4, right: Math.max(8, width - (x + w)) }));
  const close = () => setAnchor(null);

  return (
    <>
      <Pressable
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={open}
        hitSlop={8}
        style={{
          width: 36,
          height: 32,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: t.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '800', lineHeight: 20 }}>⋯</Text>
      </Pressable>
      <Modal visible={!!anchor} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={{ flex: 1 }} onPress={close}>
          {anchor ? (
            <View
              accessibilityRole="menu"
              style={{
                position: 'absolute',
                top: anchor.top,
                right: anchor.right,
                minWidth: 200,
                backgroundColor: t.card,
                borderColor: t.border,
                borderWidth: 1,
                borderRadius: 12,
                paddingVertical: 4,
                shadowColor: '#000',
                shadowOpacity: 0.18,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 4 },
                elevation: 6,
              }}
            >
              {items.map((item) => (
                <Pressable
                  key={item.label}
                  accessibilityRole="menuitem"
                  onPress={() => {
                    close();
                    item.onPress();
                  }}
                  style={({ pressed }) => ({ paddingHorizontal: 16, paddingVertical: 12, backgroundColor: pressed ? t.border : 'transparent' })}
                >
                  <Text style={{ color: item.destructive ? t.danger : t.text, fontSize: 15, fontWeight: '600' }}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </Pressable>
      </Modal>
    </>
  );
}
