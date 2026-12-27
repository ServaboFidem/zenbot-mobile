// Compact bottom dock shown in place of the text composer while Conversation Mode is active (threads and rooms).
import { Pressable, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { SpinnerRing } from '@/components/overlays';
import { T } from '@/components/ui';
import { conversationStatusLine, type ConversationPhase } from '@/lib/conversationMode';
import { useTheme } from '@/lib/theme';

export function ConversationDock({
  phase,
  speakerName,
  error,
  lastHeard,
  muted,
  onToggleMute,
  onInterrupt,
  onExit,
}: {
  phase: ConversationPhase;
  speakerName: string;
  error: string;
  lastHeard: string;
  muted: boolean;
  onToggleMute: () => void;
  onInterrupt: () => void;
  onExit: () => void;
}) {
  const t = useTheme();
  const status = conversationStatusLine(phase, speakerName, error);
  const spinning = phase === 'starting' || phase === 'transcribing' || phase === 'sending' || phase === 'waiting';
  const speaking = phase === 'speaking';
  const hearing = phase === 'hearing';
  const listening = phase === 'listening';

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        {spinning ? (
          <SpinnerRing color={t.brandText} />
        ) : (
          <View
            style={{
              width: 10,
              height: 10,
              borderRadius: 5,
              backgroundColor: phase === 'error' ? t.dangerText : (hearing || speaking) ? t.brandFill : listening ? t.brandText : t.muted,
            }}
          />
        )}
        <View style={{ flex: 1, gap: 2 }}>
          <T style={[{ fontSize: 15, fontWeight: '600' }, phase === 'error' && { color: t.dangerText }]}>{status}</T>
          {!!lastHeard && (phase === 'sending' || phase === 'waiting') && (
            <T muted numberOfLines={1} style={{ fontSize: 13 }}>{`“${lastHeard}”`}</T>
          )}
        </View>
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {speaking ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Interrupt and speak"
            onPress={onInterrupt}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              height: 44,
              borderRadius: 22,
              backgroundColor: t.brandFill,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Icon name="mic" size={18} color={t.onFill} />
            <T style={{ color: t.onFill, fontSize: 15, fontWeight: '600' }}>Interrupt</T>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={muted || phase === 'error' ? 'Resume listening' : 'Mute microphone'}
            onPress={onToggleMute}
            style={({ pressed }) => ({
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              height: 44,
              borderRadius: 22,
              borderWidth: muted || phase === 'error' ? 0 : 1,
              borderColor: t.border,
              backgroundColor: muted || phase === 'error' ? t.brandFill : t.surface,
              opacity: pressed ? 0.8 : 1,
            })}
          >
            <Icon name={muted || phase === 'error' ? 'mic' : 'mic_off'} size={18} color={muted || phase === 'error' ? t.onFill : t.ink} />
            <T style={{ color: muted || phase === 'error' ? t.onFill : t.ink, fontSize: 15, fontWeight: '600' }}>
              {muted || phase === 'error' ? 'Resume' : 'Mute'}
            </T>
          </Pressable>
        )}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch to typing"
          onPress={onExit}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            height: 44,
            paddingHorizontal: 16,
            borderRadius: 22,
            borderWidth: 1,
            borderColor: t.border,
            backgroundColor: t.surface,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Icon name="keyboard" size={18} color={t.ink} />
          <T style={{ fontSize: 14, fontWeight: '600' }}>Type</T>
        </Pressable>
      </View>
    </View>
  );
}
