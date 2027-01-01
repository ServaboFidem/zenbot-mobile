// Settings: the panels the phone has, then, dimmed under "On your computer", those about the computer itself (models,
// keys, programs, folders), which are changed only there.
import { router, type Href } from 'expo-router';
import { Fragment } from 'react';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { BackHeader, Card, NavRow, SectionLabel, T } from '@/components/ui';
import type { IconName } from '@/lib/icon-paths';
import { useTheme } from '@/lib/theme';

const ON_COMPUTER = 'Open it on your computer.';

const HERE: { icon: IconName; title: string; note: string; href: Href }[] = [
  { icon: 'alert', title: 'Notifications', note: 'The spoken briefing, text reminders and the morning digest', href: '/settings/notifications' },
  { icon: 'speaker_2', title: 'Voice', note: 'Replies, approvals and the briefing read aloud on this phone', href: '/settings/voice' },
  { icon: 'speaker_2', title: 'Speakers', note: 'Sonos, its volume limit, and the Wi-Fi speakers', href: '/settings/speakers' },
  { icon: 'brain_circuit', title: 'Memory', note: 'Dreaming, the facts it learned, and Obsidian', href: '/settings/memory' },
  { icon: 'book_open', title: 'Skills', note: "SkillTuner's suggestions, and the skills installed", href: '/settings/skills' },
  { icon: 'pen_sparkle', title: 'Prompt refinements', note: "PromptTuner's suggestions for your bots", href: '/settings/refinements' },
  { icon: 'calendar_ltr', title: 'Calendar', note: 'Google, and which calendars come in', href: '/settings/calendar' },
  { icon: 'phone', title: 'Phone', note: 'Paired phones, and signing this phone out', href: '/settings/phone' },
  { icon: 'list', title: 'Ledger', note: 'What ZenBot did, newest first', href: '/settings/ledger' },
  { icon: 'info', title: 'About', note: 'This app, your computer, and the licence', href: '/settings/about' },
];

const THERE: { icon: IconName; title: string; note: string }[] = [
  { icon: 'sparkle', title: 'Models', note: ON_COMPUTER },
  { icon: 'plug_connected', title: 'MCP servers', note: ON_COMPUTER },
  { icon: 'code', title: 'Programs', note: ON_COMPUTER },
  { icon: 'folder', title: 'Allowed Folders', note: ON_COMPUTER },
  { icon: 'pulse', title: 'Tracing', note: ON_COMPUTER },
  { icon: 'apps', title: 'Connected apps', note: ON_COMPUTER },
];

export default function Settings() {
  const t = useTheme();
  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 20, padding: 16, paddingTop: 0, paddingBottom: 24 }}>
        <View style={{ gap: 4 }}>
          <T muted style={{ fontSize: 13, fontWeight: '600', letterSpacing: 1 }}>YOUR OPENZENBOT WORKSPACE</T>
          <T style={{ fontSize: 28, fontWeight: '600' }}>Settings</T>
          <T muted>Changes here apply to your computer, the same as on the desktop.</T>
        </View>
        <Card>
          {HERE.map((p, i) => (
            <Fragment key={p.title}>
              {i > 0 && <View style={{ height: 1, backgroundColor: t.line, marginLeft: 64 }} />}
              <NavRow icon={p.icon} title={p.title} note={p.note} onPress={() => router.push(p.href)} />
            </Fragment>
          ))}
        </Card>
        <SectionLabel>On your computer</SectionLabel>
        <Card>
          {THERE.map((p, i) => (
            <Fragment key={p.title}>
              {i > 0 && <View style={{ height: 1, backgroundColor: t.line, marginLeft: 64 }} />}
              <NavRow icon={p.icon} title={p.title} note={p.note} />
            </Fragment>
          ))}
        </Card>
      </ScrollView>
    </MainScreen>
  );
}
