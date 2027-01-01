// One picture over the whole screen, from a chat, a room or a camera: pinch, drag and double tap to look closer, and
// Share and Save to phone, which fetch the original rather than the copy shown. A camera's picture has neither.
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Image, View } from 'react-native';
import {
  GestureDetector, GestureHandlerRootView, useCompetingGestures, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFileActions } from '@/components/FileActions';
import { SpinnerRing } from '@/components/overlays';
import { IconButton, T } from '@/components/ui';
import { CANT_SHOW, isAttachmentPath, isCameraPath, type ViewerParams } from '@/lib/attachments';
import { MOTION_MS, useTheme } from '@/lib/theme';
import { TAP_SCALE, within, zoomAt, type Place, type Size } from '@/lib/zoom';
import { useApp } from '@/state/app';

export default function Picture() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { client } = useApp();
  const { show = '', original = '', name = '' } = useLocalSearchParams<Partial<Record<keyof ViewerParams, string>>>();
  const { busy, line, run } = useFileActions();
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  const camera = isCameraPath(show);
  const canShow = !!client && (camera || isAttachmentPath(show)) && state !== 'failed';
  const canFetch = isAttachmentPath(original) && !busy;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#000' }}>
      <StatusBar style="light" />
      {canShow ? (
        <Zoomable label={name} source={{ uri: client.url(show), headers: client.headers() }}
          onLoad={() => setState('shown')} onError={() => setState('failed')} />
      ) : (
        <Centred><T style={{ color: t.onFill }}>{CANT_SHOW}</T></Centred>
      )}
      {canShow && state === 'loading' && <Centred><SpinnerRing color={t.onFill} /></Centred>}
      {/* dark in both themes, as the picture under it may be any colour */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: insets.top, paddingLeft: insets.left + 4, paddingRight: insets.right + 4, backgroundColor: 'rgba(0,0,0,0.6)' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52 }}>
          <IconButton name="dismiss" label="Close" color={t.onFill} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <View style={{ flex: 1, paddingHorizontal: 4 }}>
            <T numberOfLines={1} style={{ color: t.onFill }}>{name}</T>
          </View>
          {busy && <SpinnerRing color={t.onFill} />}
          {!camera && (
            <>
              <IconButton name="share_android" label="Share" color={t.onFill} disabled={!canFetch} onPress={() => void run('share', original, name)} />
              <IconButton name="arrow_download" label="Save to phone" color={t.onFill} disabled={!canFetch} onPress={() => void run('save', original, name)} />
            </>
          )}
        </View>
        {!!line && (
          <View accessibilityLiveRegion="polite" style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
            <T style={{ color: t.onFill, fontSize: 14 }}>{line}</T>
          </View>
        )}
      </View>
    </GestureHandlerRootView>
  );
}

function Centred({ children }: { children: React.ReactNode }) {
  return <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>{children}</View>;
}

/** The picture fitted to the screen, which pinching, dragging and double tapping move about. */
function Zoomable({ source, label, onLoad, onError }: {
  source: { uri: string; headers: Record<string, string> }; label: string; onLoad: () => void; onError: () => void;
}) {
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const screen = useSharedValue<Size>({ width: 0, height: 0 });
  const picture = useSharedValue<Size | null>(null);

  const place = (): Place => {
    'worklet';
    return { scale: scale.get(), x: x.get(), y: y.get() };
  };
  const put = (to: Place) => {
    'worklet';
    scale.set(to.scale);
    x.set(to.x);
    y.set(to.y);
  };
  // fingers take over from a zoom still on its way, all of it: the bounds follow the scale
  const grab = () => {
    'worklet';
    cancelAnimation(scale);
    cancelAnimation(x);
    cancelAnimation(y);
  };
  const letGo = () => {
    'worklet';
    if (scale.get() < 1) scale.set(withSpring(1)); // it is centred already: under 1 there is nowhere to move
  };

  const pinch = usePinchGesture({
    onActivate: () => { 'worklet'; grab(); },
    onUpdate: e => {
      'worklet';
      put(zoomAt(place(), scale.get() * e.scaleChange, { x: e.focalX, y: e.focalY }, picture.get(), screen.get()));
    },
    onDeactivate: () => { 'worklet'; letGo(); },
  });
  const pan = usePanGesture({
    // Follows the middle of the fingers, not the last one down: during a pinch that is the pinch's own centre, so the
    // two move the picture together.
    averageTouches: true,
    onActivate: () => { 'worklet'; grab(); },
    onUpdate: e => {
      'worklet';
      // `within` holds a picture at its own size in place, so a drag does something only when it is zoomed
      put(within({ scale: scale.get(), x: x.get() + e.changeX, y: y.get() + e.changeY }, picture.get(), screen.get()));
    },
    onDeactivate: () => { 'worklet'; letGo(); },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: e => {
      'worklet';
      const to = zoomAt(place(), scale.get() > 1 ? 1 : TAP_SCALE, e, picture.get(), screen.get());
      const timing = { duration: MOTION_MS };
      scale.set(withTiming(to.scale, timing));
      x.set(withTiming(to.x, timing));
      y.set(withTiming(to.y, timing));
    },
  });
  const gesture = useCompetingGestures(doubleTap, useSimultaneousGestures(pinch, pan));

  const moved = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      {/* the gestures are measured against this view, which stays still, and not the picture that moves in it */}
      <View collapsable={false} style={{ flex: 1, overflow: 'hidden' }}
        onLayout={({ nativeEvent: { layout } }) => screen.set({ width: layout.width, height: layout.height })}>
        <Animated.View style={[{ flex: 1 }, moved]}>
          <Image accessible accessibilityRole="image" accessibilityLabel={label} source={source} resizeMode="contain" style={{ width: '100%', height: '100%' }}
            onLoad={({ nativeEvent }) => {
              picture.set({ width: nativeEvent.source.width, height: nativeEvent.source.height });
              onLoad();
            }}
            onError={onError} />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
