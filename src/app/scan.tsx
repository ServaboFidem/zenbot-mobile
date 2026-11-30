// Scanning the pairing code. The camera reads only QR codes; anything but an OpenZenBot pairing link is ignored.
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { BackHeader, Button, Screen, StateIcon, T } from '@/components/ui';
import { parsePairLink } from '@/lib/pairing';

function Corner({ pos }: { pos: 'tl' | 'tr' | 'bl' | 'br' }) {
  const top = pos[0] === 't';
  const left = pos[1] === 'l';
  return (
    <View style={{
      position: 'absolute', width: 40, height: 40, [top ? 'top' : 'bottom']: 0, [left ? 'left' : 'right']: 0,
      borderColor: '#fff', [top ? 'borderTopWidth' : 'borderBottomWidth']: 3, [left ? 'borderLeftWidth' : 'borderRightWidth']: 3,
      [`border${top ? 'Top' : 'Bottom'}${left ? 'Left' : 'Right'}Radius`]: 12,
    }} />
  );
}

export default function Scan() {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [notOurs, setNotOurs] = useState(false);
  const taken = useRef(false);
  const typeIt = () => router.replace({ pathname: '/pair', params: { manual: '1' } });
  const undetermined = !!permission && !permission.granted && permission.canAskAgain && permission.status === 'undetermined';
  useEffect(() => { if (undetermined) requestPermission(); }, [undetermined, requestPermission]);

  if (!permission) return <Screen><View /></Screen>;

  if (!permission.granted) {
    if (undetermined) return <Screen><View /></Screen>;
    return (
      <Screen>
        <BackHeader title="Scan pairing code" />
        <View style={{ flex: 1, justifyContent: 'center', gap: 16, paddingHorizontal: 24 }}>
          <StateIcon name="camera_off" tone="neutral" />
          <T style={{ fontSize: 24, fontWeight: '600' }}>Camera access is off</T>
          <T muted style={{ fontSize: 16 }}>To scan the pairing code, allow the camera for OpenZenBot in your phone's settings. Or type the code shown under the QR on your computer.</T>
        </View>
        <View style={{ gap: 10, padding: 24 }}>
          <Button label="Open phone settings" onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())} />
          <Button label="Type the code instead" kind="outline" onPress={typeIt} />
        </View>
      </Screen>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#0b0b0b', paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 4, minHeight: 52 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="chevron_left" color="#fff" />
        </Pressable>
        <Text style={{ flex: 1, color: '#fff', fontWeight: '600', fontSize: 17 }}>Scan pairing code</Text>
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 24, paddingHorizontal: 32 }}>
        <View style={{ width: 260, height: 260, borderRadius: 12, overflow: 'hidden' }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (taken.current) return;
              const link = parsePairLink(data);
              if (!link) { setNotOurs(true); return; }
              taken.current = true;
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              router.replace({ pathname: '/pair', params: { host: link.host, code: link.code } });
            }}
          />
          <Corner pos="tl" /><Corner pos="tr" /><Corner pos="bl" /><Corner pos="br" />
        </View>
        <View style={{ gap: 6, alignItems: 'center' }} accessibilityLiveRegion="polite">
          <Text style={{ color: '#fff', fontSize: 17, fontWeight: '600', textAlign: 'center' }}>
            {notOurs ? "That isn't an OpenZenBot pairing code" : 'Point at the code on your computer'}
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center' }}>It's in Settings &gt; Phone. A code works for 10 minutes.</Text>
        </View>
      </View>
      <View style={{ alignItems: 'center', paddingTop: 16, paddingBottom: 36 + insets.bottom }}>
        <Pressable accessibilityRole="button" onPress={typeIt} style={{ minHeight: 44, justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontSize: 15, textDecorationLine: 'underline' }}>Type the code instead</Text>
        </Pressable>
      </View>
    </View>
  );
}
