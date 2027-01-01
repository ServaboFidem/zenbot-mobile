// UniFi › Cameras: a still picture from each, doorbells first, taken again every 30 s while this is on screen and at
// once when the doorbell rings. A tap opens a new, larger one. The pictures come from the computer, never the console.
import { router, useIsFocused } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { SpinnerRing } from '@/components/overlays';
import { sentenceOf } from '@/components/settings';
import { Card, Dot, IconButton, T } from '@/components/ui';
import { viewerRoute } from '@/lib/attachments';
import { SignedOut } from '@/lib/http';
import { useTheme } from '@/lib/theme';
import { clock } from '@/lib/time';
import { cameraPath, doorbellsFirst, isConnected, PICTURE_EVERY_MS, watcherLabel, type Camera, type UnifiStatus } from '@/lib/unifi';
import { useApp } from '@/state/app';
import { useUnifi } from '@/state/unifi';

export function UnifiCameras({ status }: { status: UnifiStatus }) {
  const t = useTheme();
  const { live, rangAt, refreshStatus } = useUnifi();
  const focused = useIsFocused();
  const [askedAt, setAskedAt] = useState(() => Date.now());
  const [problem, setProblem] = useState('');
  const [pulling, setPulling] = useState(false);
  const reading = live && focused;

  useEffect(() => {
    if (!reading) return;
    // at once when they have grown old meanwhile: the app was in the background, or another screen was over this one
    const timer = setTimeout(() => setAskedAt(Date.now()), Math.max(0, askedAt + PICTURE_EVERY_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [reading, askedAt]);

  const onPull = async () => {
    setPulling(true);
    try {
      await refreshStatus();
      setProblem('');
      setAskedAt(Date.now());
    } catch (e) {
      if (!(e instanceof SignedOut)) setProblem(sentenceOf(e, 'The cameras could not be read.'));
    }
    setPulling(false);
  };

  return (
    <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingBottom: 24 }}
      refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void onPull()} />}>
      <T muted style={{ fontSize: 13 }}>{`Doorbell watcher: ${watcherLabel(status)}`}</T>
      {!!problem && <T style={{ color: t.dangerText }}>{problem}</T>}
      {!status.cameras.length && (
        <T muted>{status.snapshot?.protect_ok === false ? 'UniFi Protect was not reachable on this console.' : 'No Protect cameras or doorbells found yet.'}</T>
      )}
      {doorbellsFirst(status.cameras).map((c, i) => <CameraCard key={c.id || i} camera={c} askedAt={Math.max(askedAt, rangAt)} />)}
    </ScrollView>
  );
}

function CameraCard({ camera, askedAt }: { camera: Camera; askedAt: number }) {
  const t = useTheme();
  const { connection } = useApp();
  const [againAt, setAgainAt] = useState(0);
  const up = isConnected(camera);
  const line = [camera.is_doorbell ? 'Doorbell' : '', camera.model || 'Protect camera'].filter(Boolean).join(' · ');
  return (
    <Card>
      <Still camera={camera} at={Math.max(askedAt, againAt)} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 16, paddingRight: 4 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <T style={{ fontWeight: '600' }}>{camera.name}</T>
          <T muted style={{ fontSize: 13 }}>{line}</T>
        </View>
        <Dot color={up ? t.successText : t.dangerText} />
        <T style={{ fontSize: 13, color: up ? t.successText : t.dangerText }}>{up ? 'Connected' : camera.state || 'Unknown'}</T>
        <IconButton name="arrow_clockwise" label={`New picture from ${camera.name}`} disabled={connection !== 'online' || !camera.id}
          onPress={() => setAgainAt(Date.now())} />
      </View>
    </Card>
  );
}

/** The picture asked for at `at`. The last one stays until the new one has loaded, and stays, saying how old it is, when
 *  the new one cannot be had. */
function Still({ camera, at }: { camera: Camera; at: number }) {
  const t = useTheme();
  const { client, connection } = useApp();
  const [shown, setShown] = useState(0);
  const [failed, setFailed] = useState(0);
  const missed = failed === at || connection !== 'online';
  const wanted = client && camera.id ? [...new Set([shown, at])].filter(x => x && x !== failed) : [];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Picture from ${camera.name}`} disabled={!shown || connection !== 'online'}
      onPress={() => router.push(viewerRoute({ show: cameraPath(camera.id, Date.now(), true), original: '', name: camera.name }))}
      style={{ aspectRatio: 16 / 9, backgroundColor: '#000' }}>
      {/* keyed by when it was asked for, so the one that has loaded is the one that stays */}
      {wanted.map(x => (
        <Image key={x} source={{ uri: client!.url(cameraPath(camera.id, x)), headers: client!.headers() }} resizeMode="contain" fadeDuration={0}
          accessible={false} style={{ position: 'absolute', inset: 0, opacity: x === shown ? 1 : 0 }}
          onLoad={() => setShown(s => Math.max(s, x))} onError={() => setFailed(x)} />
      ))}
      {!shown && (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          {missed || !camera.id ? <Icon name="camera_off" color={t.onFill} /> : <SpinnerRing color={t.onFill} />}
          <Text style={{ color: t.onFill, fontSize: 13 }}>{missed || !camera.id ? 'No picture right now' : 'Getting a picture…'}</Text>
        </View>
      )}
      {!!shown && missed && (
        <View style={{ position: 'absolute', left: 8, bottom: 8, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: 'rgba(0,0,0,0.7)' }}>
          <Text style={{ color: t.onFill, fontSize: 12 }}>{`Not current · from ${clock(new Date(shown))}`}</Text>
        </View>
      )}
    </Pressable>
  );
}
