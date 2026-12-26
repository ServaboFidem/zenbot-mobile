// A bot's question form. Choices are 48 px rows with a 20 px ring; the answers go back as the desktop sends them.
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { answersMessage, initialValues, type Question, type QuestionForm, type Value } from '@/lib/question-form';
import { useTheme } from '@/lib/theme';
import { Button } from './ui';

function Ring({ on, square }: { on: boolean; square?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ width: 20, height: 20, borderRadius: square ? 4 : 10, borderWidth: on ? 6 : 2, borderColor: on ? t.brandText : t.muted }} />
  );
}

export function QuestionFormCard({ form, live, answered, onSend, closedNote }: {
  form: QuestionForm; live: boolean; answered: string | null; onSend: (text: string) => Promise<void>;
  closedNote?: string; // why an open form cannot be answered
}) {
  const t = useTheme();
  const [values, setValues] = useState<Record<string, Value>>(() => initialValues(form));
  const [busy, setBusy] = useState(false);
  const set = (id: string, v: Value) => setValues(m => ({ ...m, [id]: v }));

  const question = (q: Question) => {
    const v = values[q.id];
    if (q.type === 'radio' || q.type === 'select' || q.type === 'checkbox') {
      const many = q.type === 'checkbox';
      const chosen = many ? (Array.isArray(v) ? v : []) : [v];
      return q.options!.map(o => (
        <Pressable key={o} accessibilityRole={many ? 'checkbox' : 'radio'} accessibilityState={{ checked: chosen.includes(o) }}
          onPress={() => set(q.id, many ? (chosen.includes(o) ? (chosen as string[]).filter(x => x !== o) : [...(chosen as string[]), o]) : o)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, minHeight: 48, borderBottomWidth: 1, borderBottomColor: t.line }}>
          <Ring on={chosen.includes(o)} square={many} />
          <Text style={{ color: t.ink, fontSize: 15, flex: 1 }}>{o}</Text>
        </Pressable>
      ));
    }
    return (
      <View style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: t.line }}>
        <TextInput
          value={String(v ?? '')}
          onChangeText={s => set(q.id, q.type === 'range' && s.trim() !== '' && !Number.isNaN(Number(s)) ? Number(s) : s)}
          multiline={q.type === 'textarea'}
          keyboardType={q.type === 'range' ? 'numeric' : 'default'}
          placeholder={q.type === 'range' ? `${q.min} to ${q.max}` : undefined}
          placeholderTextColor={t.muted}
          accessibilityLabel={q.label}
          style={{ minHeight: 44, borderRadius: 6, borderWidth: 1, borderColor: t.border, paddingHorizontal: 12, color: t.ink, fontSize: 16, backgroundColor: t.surface }}
        />
      </View>
    );
  };

  return (
    <View style={{ borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.border, overflow: 'hidden' }}>
      {form.title ? <Text style={{ padding: 14, paddingBottom: 0, fontWeight: '600', fontSize: 15, color: t.ink }}>{form.title}</Text> : null}
      {answered !== null ? (
        <>
          {form.questions.map(q => <Text key={q.id} style={{ padding: 14, paddingBottom: 0, fontWeight: '600', fontSize: 15, color: t.ink }}>{q.label}</Text>)}
          <Text style={{ padding: 14, fontSize: 14, color: t.muted }}>You answered: <Text style={{ color: t.ink }}>{answered}</Text></Text>
        </>
      ) : (
        <>
          {form.questions.map(q => (
            <View key={q.id}>
              <Text style={{ padding: 14, fontWeight: '600', fontSize: 15, color: t.ink, borderBottomWidth: 1, borderBottomColor: t.line }}>{q.label}</Text>
              {question(q)}
            </View>
          ))}
          <View style={{ padding: 10, alignItems: 'flex-start' }}>
            {live ? (
              <Button label="Send answer" height={40} busy={busy} onPress={async () => {
                setBusy(true);
                try { await onSend(answersMessage(form, values)); } catch { /* the thread shows the error */ } finally { setBusy(false); }
              }} />
            ) : (
              <Text style={{ fontSize: 13, color: t.muted }}>{closedNote ?? 'This question is no longer open.'}</Text>
            )}
          </View>
        </>
      )}
    </View>
  );
}

/** A form's answers, as one line for "You answered: …", from the message that carried them. */
export function answeredLine(message: string): string {
  return message.split('\n').slice(1).map(l => l.replace(/^- [^:]*: /, '').trim()).join(' · ');
}
