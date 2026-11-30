// Name this phone, then POST /phones/pair. A refusal shows the harness's own sentence, word for word.
import * as Device from 'expo-device';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { BackHeader, Button, Screen, T } from '@/components/ui';
import { NAME_MAX, cleanCode, cleanHost, isCodeRefusal, machineOf, nameProblem } from '@/lib/pairing';
import { MONO, useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const BAD_ADDRESS = 'Type the address shown on your computer, ending in .ts.net.';
const NO_CODE = 'Type the code shown under the QR on your computer.';

const defaultName = () => `My ${Device.modelName || 'phone'}`.slice(0, NAME_MAX);

export default function Pair() {
  const t = useTheme();
  const { pair } = useApp();
  const params = useLocalSearchParams<{ host?: string; code?: string; manual?: string }>();
  const manual = params.manual === '1';
  const [address, setAddress] = useState(params.host ?? '');
  const [code, setCode] = useState(params.code ?? '');
  const [name, setName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const host = cleanHost(address);

  const submit = async () => {
    setError('');
    if (!host) { setError(BAD_ADDRESS); return; }
    const c = cleanCode(code);
    if (!c) { setError(NO_CODE); return; }
    const problem = nameProblem(name);
    if (problem) { setError(problem); return; }
    setBusy(true);
    const refused = await pair(host, c, name);
    setBusy(false);
    if (refused) setError(refused);
    // on success the app moves to Paired on its own
  };

  const input = { height: 44, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1, borderColor: t.border, borderBottomWidth: 2,
    borderBottomColor: t.muted, backgroundColor: t.surface, color: t.ink, fontFamily: MONO, fontSize: 15 } as const;

  return (
    <Screen>
      <BackHeader title="Pair this phone" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, gap: 20, paddingHorizontal: 24, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 26, fontWeight: '600' }}>Name this phone</T>
            <T muted style={{ fontSize: 16 }}>Your computer lists paired phones by this name.</T>
          </View>
          {manual && (
            <View style={{ gap: 14 }}>
              <View style={{ gap: 6 }}>
                <T style={{ fontSize: 14, fontWeight: '600' }}>Computer address</T>
                <TextInput value={address} onChangeText={setAddress} placeholder="machine.tailnet.ts.net" placeholderTextColor={t.muted}
                  autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Computer address" style={input} />
              </View>
              <View style={{ gap: 6 }}>
                <T style={{ fontSize: 14, fontWeight: '600' }}>Pairing code</T>
                <TextInput value={code} onChangeText={setCode} placeholder="The code under the QR" placeholderTextColor={t.muted}
                  autoCapitalize="none" autoCorrect={false} accessibilityLabel="Pairing code" style={[input, { letterSpacing: 1 }]} />
              </View>
            </View>
          )}
          {host && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 8, backgroundColor: t.surface, borderWidth: 1, borderColor: t.line }}>
              <Icon name="lock_closed" color={t.successText} />
              <View style={{ flex: 1 }}>
                <T style={{ fontSize: 14, fontWeight: '600' }}>Pairing with {machineOf(host)}</T>
                <Text style={{ color: t.muted, fontFamily: MONO, fontSize: 12 }}>{host}</Text>
              </View>
            </View>
          )}
          <View style={{ gap: 6 }}>
            <T style={{ fontSize: 14, fontWeight: '600' }}>Name</T>
            <TextInput value={name} onChangeText={s => setName(s.slice(0, NAME_MAX))} maxLength={NAME_MAX} accessibilityLabel="Name"
              style={{ height: 48, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1, borderColor: t.border, borderBottomWidth: 2, borderBottomColor: t.brandText, backgroundColor: t.surface, color: t.ink, fontSize: 16 }} />
            <T muted style={{ fontSize: 12, textAlign: 'right' }}>{`${name.length} / ${NAME_MAX}`}</T>
          </View>
          {!!error && (
            <View accessibilityLiveRegion="assertive" style={{ flexDirection: 'row', gap: 12, padding: 14, borderRadius: 8, backgroundColor: t.dangerTint, borderWidth: 1, borderColor: t.dangerText }}>
              <Icon name="dismiss_circle" color={t.dangerText} />
              <View style={{ flex: 1, gap: 6 }}>
                <T style={{ fontWeight: '600' }}>{error}</T>
                {isCodeRefusal(error) && (
                  <>
                    <T muted style={{ fontSize: 14 }}>After 5 wrong tries a code stops working.</T>
                    <Button label="Scan a new code" kind="outline" height={36} style={{ alignSelf: 'flex-start' }} onPress={() => router.replace('/scan')} />
                  </>
                )}
              </View>
            </View>
          )}
        </ScrollView>
        <View style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 28 }}>
          <Button label={busy ? 'Pairing…' : 'Pair'} busy={busy} onPress={submit} />
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}
