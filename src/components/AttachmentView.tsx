// What a bot attached under its reply, in a chat or a room: a picture (fetched with the phone's credential, a copy at
// most 960 px wide) that opens in the viewer, a file that opens a sheet of what to do with it, or a card for a page or a
// design, which stay on the computer.
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';

import { FilePressable } from '@/components/FileActions';
import { Icon } from '@/components/Icon';
import { SpinnerRing } from '@/components/overlays';
import { T } from '@/components/ui';
import { GETTING, tapFor, thumbPath, viewerFor, viewerRoute } from '@/lib/attachments';
import { attachmentShape, type Attachment } from '@/lib/chat';
import { MONO, useTheme } from '@/lib/theme';

export function AttachmentView({ a, src, who, headers, url }: {
  /** The attachment's route on the computer ('' when not known: then nothing can be tapped or fetched). */
  a: Attachment; src: string; who: string; headers: Record<string, string>; url: (path: string) => string;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const shape = attachmentShape(a);
  const tap = src ? tapFor(shape) : null;
  const name = a.name || a.title || 'file';
  const card = (icon: 'code' | 'design_ideas' | 'document', line: string, busy = false) => (
    <View style={{ flexDirection: 'row', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
      <View style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: t.surfaceSubtle, borderWidth: 1, borderColor: t.line, alignItems: 'center', justifyContent: 'center' }}>
        {busy ? <SpinnerRing color={t.brandText} /> : <Icon name={icon} color={t.ink} />}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <T style={{ fontWeight: '600' }}>{a.title || name}</T>
        <T muted style={{ fontSize: 13 }}>{line}</T>
      </View>
    </View>
  );
  if (shape === 'page') return card('code', `A page ${who} made. Pages stay closed on the phone. Open it on your computer.`);
  if (shape === 'design') return card('design_ideas', `Design by ${who}. Edit it on your computer.`);
  if (tap === 'actions') {
    return <FilePressable path={src} name={name}>{busy => card('document', busy ? GETTING : 'A file.', busy)}</FilePressable>;
  }
  if (failed || tap !== 'view') return card('document', failed ? 'This picture could not be loaded. Open it on your computer.' : 'A file. Open it on your computer.');
  // a picture: fetched with the credential, a striped placeholder until it arrives
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${name}`} onPress={() => router.push(viewerRoute(viewerFor(src, name)))}
      style={({ pressed }) => ({ width: 240, height: 160, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle, overflow: 'hidden', opacity: pressed ? 0.85 : 1 })}>
      {!loaded && (
        <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: MONO, fontSize: 12, color: t.muted, textAlign: 'center' }}>{`picture · loading\n${name}`}</Text>
        </View>
      )}
      <Image
        source={{ uri: url(thumbPath(src)), headers }}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
    </Pressable>
  );
}
