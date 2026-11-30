// Draws a reply's Markdown as native text. Nothing here renders HTML or loads anything: see lib/markdown.ts.
// A link shows its text and then its full real address; only http and https open, in the phone's browser.
import { Fragment, useMemo, type ReactNode } from 'react';
import { Linking, Text, View } from 'react-native';

import { openable, parseMarkdown, plainOf, type Block, type Inline } from '@/lib/markdown';
import type { QuestionForm } from '@/lib/question-form';
import { MONO, useTheme, type Theme } from '@/lib/theme';

function inlines(c: Inline[], t: Theme, key = ''): ReactNode[] {
  return c.map((i, n) => {
    const k = `${key}${n}`;
    switch (i.t) {
      case 'text': return <Fragment key={k}>{i.s}</Fragment>;
      case 'br': return <Fragment key={k}>{'\n'}</Fragment>;
      case 'strong': return <Text key={k} style={{ fontWeight: '600' }}>{inlines(i.c, t, k)}</Text>;
      case 'em': return <Text key={k} style={{ fontStyle: 'italic' }}>{inlines(i.c, t, k)}</Text>;
      case 'del': return <Text key={k} style={{ textDecorationLine: 'line-through' }}>{inlines(i.c, t, k)}</Text>;
      case 'code': return <Text key={k} style={{ fontFamily: MONO, fontSize: 13.5, backgroundColor: t.code }}>{i.s}</Text>;
      case 'link': {
        const text = plainOf(i.c);
        const address = (
          <Text key={`${k}a`} style={{ color: t.brandText, textDecorationLine: 'underline', fontSize: 13 }}
            onPress={openable(i.href) ? () => Linking.openURL(i.href) : undefined}
            accessibilityRole={openable(i.href) ? 'link' : undefined}>
            {i.href}
          </Text>
        );
        // the address is always shown in full; text that is the address is not shown twice
        if (!text || text === i.href) return address;
        return <Fragment key={k}>{inlines(i.c, t, k)} ({address})</Fragment>;
      }
    }
  });
}

function BlockView({ b, t, renderForm }: { b: Block; t: Theme; renderForm?: (f: QuestionForm) => ReactNode }) {
  const body = { color: t.ink, fontSize: 15, lineHeight: 22 } as const;
  switch (b.type) {
    case 'p': return <Text selectable style={body}>{inlines(b.c, t)}</Text>;
    case 'h': return <Text selectable style={[body, { fontWeight: '600', fontSize: b.level <= 2 ? 17 : 15, marginTop: 4 }]}>{inlines(b.c, t)}</Text>;
    case 'code':
      return (
        <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 20, color: t.ink, backgroundColor: t.code, borderRadius: 8, borderWidth: 1, borderColor: t.border, padding: 12 }}>
          {b.text}
        </Text>
      );
    case 'list':
      return (
        <View style={{ gap: 4 }}>
          {b.items.map((item, n) => (
            <View key={n} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={[body, { minWidth: 16 }]}>{b.ordered ? `${b.start + n}.` : '•'}</Text>
              <View style={{ flex: 1, gap: 4 }}>{item.map((ib, m) => <BlockView key={m} b={ib} t={t} renderForm={renderForm} />)}</View>
            </View>
          ))}
        </View>
      );
    case 'quote':
      return (
        <View style={{ borderLeftWidth: 3, borderLeftColor: t.border, paddingLeft: 10, gap: 6 }}>
          {b.blocks.map((ib, m) => <BlockView key={m} b={ib} t={t} renderForm={renderForm} />)}
        </View>
      );
    case 'hr': return <View style={{ height: 1, backgroundColor: t.line }} />;
    case 'form': return renderForm ? <>{renderForm(b.form)}</> : null;
  }
}

export function Markdown({ text, renderForm }: { text: string; renderForm?: (f: QuestionForm) => ReactNode }) {
  const t = useTheme();
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <View style={{ gap: 10 }}>{blocks.map((b, n) => <BlockView key={n} b={b} t={t} renderForm={renderForm} />)}</View>;
}
