// Settings › Voice: speech made on this phone. The voice (Easton) is downloaded from the computer, checked file by
// file, and can be removed from this phone; then what is read aloud: replies, approvals, the morning briefing.
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { MainScreen } from '@/components/overlays';
import { OFFLINE, Section, SwitchRow } from '@/components/settings';
import { ConfirmSheet } from '@/components/Sheet';
import { BackHeader, Button, T } from '@/components/ui';
import { CANT_SPEAK } from '@/lib/speech';
import { useTheme } from '@/lib/theme';
import { voiceLine } from '@/lib/voice';
import { sttLine } from '@/lib/voiceInput';
import { useApp } from '@/state/app';
import { useSpeech } from '@/state/speech';

const SAMPLE = "Hi, I'm Easton. This is how ZenBot sounds on your phone.";

export default function Voice() {
  const t = useTheme();
  const { connection } = useApp();
  const s = useSpeech();
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmingStt, setConfirmingStt] = useState(false);
  const [removingStt, setRemovingStt] = useState(false);
  const online = connection === 'online';
  const v = s.voice;
  const ready = v.state === 'ready';
  const stt = s.stt;
  const sttReady = stt.state === 'ready';

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Voice</T>
        {!s.available ? (
          <T muted>{CANT_SPEAK}</T>
        ) : (
          <>
            <Section title="The voice">
              <T muted>Replies, approvals and the morning briefing can be read aloud by this phone, in its own voice.</T>
              <T style={v.state === 'failed' && v.error ? { color: t.dangerText } : undefined}>{voiceLine(v)}</T>
              {!online && v.state !== 'ready' && <T muted>{OFFLINE}</T>}
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {v.state === 'downloading' ? (
                  <Button label="Cancel" kind="outline" height={40} onPress={s.cancelDownload} />
                ) : ready ? (
                  <>
                    <Button label={s.speaking === 'sample' ? 'Stop' : 'Play a sample'} icon={s.speaking === 'sample' ? 'stop_filled' : 'play'}
                      kind="outline" height={40} onPress={() => (s.speaking === 'sample' ? s.stop() : s.say('sample', SAMPLE))} />
                    <Button label="Remove" icon="delete" kind="outline" height={40} onPress={() => setConfirming(true)} />
                  </>
                ) : (
                  <Button label="Download" height={40} disabled={!online} onPress={s.downloadVoice} />
                )}
              </View>
            </Section>
            {s.sttAvailable && (
              <Section title="Conversation mode">
                <T muted>Hands-free two-way chat runs speech recognition and voice detection on this phone.</T>
                <T style={stt.state === 'failed' && stt.error ? { color: t.dangerText } : undefined}>{sttLine(stt)}</T>
                {!online && stt.state !== 'ready' && <T muted>{OFFLINE}</T>}
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  {stt.state === 'downloading' ? (
                    <Button label="Cancel" kind="outline" height={40} onPress={s.cancelSttDownload} />
                  ) : sttReady ? (
                    <Button label="Remove" icon="delete" kind="outline" height={40} onPress={() => setConfirmingStt(true)} />
                  ) : (
                    <Button label="Download" height={40} disabled={!online} onPress={s.downloadStt} />
                  )}
                </View>
              </Section>
            )}
            <Section title="Read aloud">
              <SwitchRow label="Read replies aloud" value={s.prefs.readReplies} onChange={x => void s.setPref('readReplies', x)}
                note="In the chat you are looking at, for messages you send from this phone." />
              <SwitchRow label="Read approvals aloud" value={s.prefs.readApprovals} onChange={x => void s.setPref('readApprovals', x)}
                note="The bot's name and what it wants, never the command." />
              <SwitchRow label="Play the morning briefing when I open the app" value={s.prefs.briefingOnOpen}
                onChange={x => void s.setPref('briefingOnOpen', x)}
                note="Not when your phone is on silent, or when Sonos already played it this morning." />
              <T muted style={{ fontSize: 13 }}>Nothing is read while the app is in the background.</T>
            </Section>
          </>
        )}
      </ScrollView>
      <ConfirmSheet visible={confirming} title="Remove the voice from this phone?"
        body="You can download it again from your computer." confirm="Remove" busy={removing}
        onCancel={() => setConfirming(false)}
        onConfirm={async () => {
          setRemoving(true);
          await s.removeVoice().catch(() => {});
          setRemoving(false);
          setConfirming(false);
        }} />
      <ConfirmSheet visible={confirmingStt} title="Remove speech recognition from this phone?"
        body="You can download it again from your computer." confirm="Remove" busy={removingStt}
        onCancel={() => setConfirmingStt(false)}
        onConfirm={async () => {
          setRemovingStt(true);
          await s.removeStt().catch(() => {});
          setRemovingStt(false);
          setConfirmingStt(false);
        }} />
    </MainScreen>
  );
}
