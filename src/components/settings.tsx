// Building blocks the Settings panels share: a section card with a heading, a switch row, a − value + stepper, and the
// sentence for a failed call.
import type { ReactNode } from 'react';
import { Switch, Text, View } from 'react-native';

import { Card, IconButton, T } from '@/components/ui';
import { HttpError, Unreachable } from '@/lib/http';
import { useTheme } from '@/lib/theme';

export const OFFLINE = "Your computer can't be reached. Try again when it's back.";

/** The computer's own sentence for a refusal, the can't-reach sentence, or the fallback. */
export const sentenceOf = (e: unknown, fallback: string): string =>
  e instanceof Unreachable ? OFFLINE : e instanceof HttpError && e.detail ? e.detail : fallback;

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card style={{ padding: 16, gap: 12 }}>
      <T style={{ fontSize: 17, fontWeight: '600' }}>{title}</T>
      {children}
    </Card>
  );
}

export function SwitchRow({ label, value, onChange, disabled, note }: {
  label: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; note?: string;
}) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontSize: 16 }}>{label}</T>
        {!!note && <T muted style={{ fontSize: 13 }}>{note}</T>}
      </View>
      <Switch value={value} disabled={disabled} onValueChange={onChange} accessibilityLabel={label}
        trackColor={{ true: t.brandFill, false: t.border }} thumbColor="#fff" />
    </View>
  );
}

/** − value +, each press asking for the next value; a press that changes nothing is greyed. */
export function Stepper(p: { label: string; value: number; unit?: string; down: number; up: number; disabled?: boolean; onStep: (v: number) => void }) {
  const t = useTheme();
  const canDown = !p.disabled && p.down !== p.value;
  const canUp = !p.disabled && p.up !== p.value;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
      <T style={{ flex: 1, fontSize: 16 }}>{p.label}</T>
      <IconButton name="subtract" label={`${p.label}: less`} size={40} color={canDown ? t.ink : t.border} onPress={() => { if (canDown) p.onStep(p.down); }} />
      <Text style={{ minWidth: 44, textAlign: 'center', fontSize: 17, fontWeight: '600', color: t.ink, fontVariant: ['tabular-nums'] }}>
        {p.unit ? `${p.value} ${p.unit}` : String(p.value)}
      </Text>
      <IconButton name="add" label={`${p.label}: more`} size={40} color={canUp ? t.ink : t.border} onPress={() => { if (canUp) p.onStep(p.up); }} />
    </View>
  );
}
