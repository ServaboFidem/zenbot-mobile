// The files the owner sent with a message: a picture as a small copy of itself, any other as a row with its name.
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';

import { FilePressable } from '@/components/FileActions';
import { Icon } from '@/components/Icon';
import { SpinnerRing } from '@/components/overlays';
import { T } from '@/components/ui';
import { fileTap, GETTING, uploadPath, viewerForUpload, viewerRoute } from '@/lib/attachments';
import type { FileRef } from '@/lib/chat';
import { useTheme } from '@/lib/theme';

interface Source { headers: Record<string, string>; url: (path: string) => string }

export function SentFiles({ files, inert, headers, url }: Source & {
  files: FileRef[];
  /** The ids are made up (a message on its way): names only, nothing to tap and nothing to fetch. */
  inert?: boolean;
}) {
  // by place too: on a message on its way the id is the name, and two files may share one
  return files.map((f, i) => (inert || !f.id
    ? <Row key={`${i}-${f.id}`} name={f.name} />
    : <SentFile key={`${i}-${f.id}`} f={f} headers={headers} url={url} />));
}

function SentFile({ f, headers, url }: Source & { f: FileRef }) {
  const t = useTheme();
  const [failed, setFailed] = useState(false); // the computer clears old uploads away
  const path = uploadPath(f.id);
  if (fileTap(f) === 'actions' || failed) {
    return <FilePressable path={path} name={f.name}>{busy => <Row name={f.name} busy={busy} />}</FilePressable>;
  }
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Open ${f.name}`} onPress={() => router.push(viewerRoute(viewerForUpload(f)))}
      style={({ pressed }) => ({ width: 160, height: 120, borderRadius: 8, borderWidth: 1, borderColor: t.line, backgroundColor: t.surfaceSubtle, overflow: 'hidden', opacity: pressed ? 0.85 : 1 })}>
      {/* `resize` decodes it at about this size: the route gives the whole picture */}
      <Image source={{ uri: url(path), headers }} style={{ width: '100%', height: '100%' }} resizeMode="cover" resizeMethod="resize"
        onError={() => setFailed(true)} />
    </Pressable>
  );
}

function Row({ name, busy }: { name: string; busy?: boolean }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
      {busy ? <SpinnerRing color={t.brandText} /> : <Icon name="attach" size={16} color={t.ink} />}
      <View style={{ flexShrink: 1 }}>
        <T style={{ fontSize: 13 }}>{name}</T>
        {busy && <T muted style={{ fontSize: 13 }}>{GETTING}</T>}
      </View>
    </View>
  );
}
