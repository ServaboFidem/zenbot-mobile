// More: the places that don't need a tab of their own. Music, Routines, Knowledge and Settings are on the phone; Rooms
// is listed, dimmed, until it comes. At the bottom, this phone, which opens Settings › Phone.
import { router } from 'expo-router';
import { Fragment } from 'react';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { Card, NavRow, T } from '@/components/ui';
import type { IconName } from '@/lib/icon-paths';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const NOT_YET = 'Not on the phone yet. Open it on your computer.';

const PLACES: { icon: IconName; title: string; note: string; href?: '/music' | '/routines' | '/knowledge' | '/settings' }[] = [
  { icon: 'music_note_2', title: 'Music', note: 'This week’s picks and your Sonos speakers', href: '/music' },
  { icon: 'clock', title: 'Routines', note: 'Skills your bots run on a schedule', href: '/routines' },
  { icon: 'people_community', title: 'Rooms', note: NOT_YET },
  { icon: 'brain_circuit', title: 'Knowledge', note: 'What ZenBot remembers about you', href: '/knowledge' },
  { icon: 'settings', title: 'Settings', note: 'Your OpenZenBot workspace', href: '/settings' },
];

export default function More() {
  const t = useTheme();
  const { pairing } = useApp();
  return (
    <MainScreen>
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingBottom: 24 }}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>More</T>
        <Card>
          {PLACES.map((p, i) => (
            <Fragment key={p.title}>
              {i > 0 && <View style={{ height: 1, backgroundColor: t.line, marginLeft: 64 }} />}
              <NavRow icon={p.icon} title={p.title} note={p.note} onPress={p.href ? () => router.push(p.href!) : undefined} />
            </Fragment>
          ))}
        </Card>
        <View style={{ borderWidth: 1, borderStyle: 'dashed', borderColor: t.border, borderRadius: 8, padding: 16 }}>
          <T muted>The design studio lives on your computer. Designs bots send you show here as cards.</T>
        </View>
        <Card>
          <NavRow icon="phone" title={pairing?.name || 'This phone'} note="This phone · paired phones and sign-out"
            onPress={() => router.push('/settings/phone')} />
        </Card>
      </ScrollView>
    </MainScreen>
  );
}
