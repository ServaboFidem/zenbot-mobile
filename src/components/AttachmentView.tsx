// What a bot attached under its reply, in a chat or a room: a picture (fetched with the phone's credential, a copy at
// most 960 px wide), or a card for a page, a design or another file, which stay on the computer.
import { useState } from 'react';
import { Image, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { T } from '@/components/ui';
import { attachmentShape, type Attachment } from '@/lib/chat';
import { MONO, useTheme } from '@/lib/theme';

export function AttachmentView({ a, src, who, headers, url }: {
  /** The attachment's route on the computer ('' when not known): a picture is read from it at most 960 px wide. */
  a: Attachment; src: string; who: string; headers: Record<string, string>; url: (path: string) => string;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const shape = attachmentShape(a);
  const name = a.name || a.title || 'file';
  const card = (icon: 'code' | 'design_ideas' | 'document', line: string) => (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
      <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: t.surfaceSubtle, borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} color={t.ink} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }}>{a.title || name}</T>
        <T muted style={{ fontSize: 13 }}>{line}</T>
      </View>
    </View>
  );
  if (shape === 'page') return card('code', `A page ${who} made. Pages stay closed on the phone. Open it on your computer.`);
  if (shape === 'design') return card('design_ideas', `Design by ${who}. Edit it on your computer.`);
  if (shape === 'file' || failed || !src) return card('document', failed ? 'This picture could not be loaded. Open it on your computer.' : 'A file. Open it on your computer.');
  // a picture: fetched with the credential, a copy at most 960 px wide, a striped placeholder until it arrives
  return (
    <View style={{ width: 240, height: 160, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle, overflow: 'hidden' }}>
      {!loaded && (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: MONO, fontSize: 12, color: t.muted, textAlign: 'center' }}>{`picture · loading\n${name}`}</Text>
        </View>
      )}
      <Image
        source={{ uri: url(`${src}?w=960`), headers }}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        accessibilityLabel={name}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </View>
  );
}
