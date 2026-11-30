import { Pressable, Text, View } from 'react-native';
import { useTheme } from './ui';

/**
 * 0.5–5 star rating. Tapping the left half of a star gives a half star; tapping the
 * current value again clears it. Read-only when onChange is omitted.
 */
export function StarRating({ value, onChange, size = 28 }: { value: number | null; onChange?: (v: number | null) => void; size?: number }) {
  const t = useTheme();
  const v = value ?? 0;
  return (
    <View style={{ flexDirection: 'row', gap: 2 }} accessibilityLabel={value ? `${value} of 5 stars` : 'Not rated'}>
      {[1, 2, 3, 4, 5].map((star) => {
        // Half stars: a filled star clipped to half width over an outline star.
        const fill = v >= star ? 1 : v >= star - 0.5 ? 0.5 : 0;
        const glyph = { fontSize: size, lineHeight: size * 1.15 };
        const star_ = (
          <View>
            <Text style={[glyph, { color: t.muted }]}>☆</Text>
            {fill > 0 ? (
              <View style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: `${fill * 100}%`, overflow: 'hidden' }}>
                <Text style={[glyph, { color: t.accent }]}>★</Text>
              </View>
            ) : null}
          </View>
        );
        if (!onChange) return <View key={star}>{star_}</View>;
        return (
          <View key={star} style={{ position: 'relative' }}>
            {star_}
            <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' }}>
              {[star - 0.5, star].map((n) => (
                <Pressable
                  key={n}
                  accessibilityLabel={`${n} stars`}
                  style={{ flex: 1 }}
                  onPress={() => onChange(n === value ? null : n)}
                />
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}
