// Settings › Skills: SkillTuner's switch and status, its suggestions with Approve (then "Which bots should use it?")
// and Reject, and the installed skills, read only. GitHub repositories, recording a skill and removing one stay on the
// computer. Read every 15 s while open. A suggestion's text is untrusted: plain text only.
import { useFocusEffect } from 'expo-router';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { Chip } from '@/components/AllEvents';
import { MainScreen } from '@/components/overlays';
import { ConfirmSheet } from '@/components/Sheet';
import { OFFLINE, Section, SwitchRow, sentenceOf } from '@/components/settings';
import { BackHeader, Button, T } from '@/components/ui';
import { SignedOut } from '@/lib/http';
import {
  LEFT_OUT, NEED_DREAMING, PRIVACY, REPOS_NOTE, cardSource, doneLine, initialPicks, nextSteps, offeredBots, readBots, readCatalog,
  readFit, readSuggestions, readTunerStatus, statusLine,
  type BotLite, type CatalogSkill, type Fit, type Progress, type Suggestion, type TunerStatus,
} from '@/lib/skillsPanel';
import { useTheme } from '@/lib/theme';
import { useApp } from '@/state/app';

const EVERY_MS = 15_000;

/** An approved skill waiting for its bots: kept in the screen's memory until Done works. */
interface Choosing { slug: string; name: string; fit: Fit | null; bots: BotLite[]; picks: string[]; progress: Progress; error: string }

export default function Skills() {
  const t = useTheme();
  const { load, connection, showToast } = useApp();
  const [status, setStatus] = useState<TunerStatus | null>(null);
  const [dreaming, setDreaming] = useState<boolean | null>(null);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [catalog, setCatalog] = useState<CatalogSkill[] | null>(null);
  const [choosing, setChoosing] = useState<Choosing[]>([]);
  const [problem, setProblem] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<Suggestion | null>(null);
  const [pulling, setPulling] = useState(false);
  const [focused, setFocused] = useState(false);
  const seq = useRef(0);
  const online = connection === 'online';

  const refresh = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const [s, list, skills, dream] = await Promise.all([
        load(c => c.request<unknown>('GET', '/skilltuner/status')),
        load(c => c.request<unknown>('GET', '/skilltuner/suggestions')),
        load(c => c.request<unknown>('GET', '/skills')),
        load(c => c.request<{ enabled?: unknown }>('GET', '/dream/status')),
      ]);
      if (mine !== seq.current) return;
      setStatus(readTunerStatus(s));
      setSuggestions(readSuggestions(list));
      setCatalog(readCatalog(skills));
      setDreaming(dream?.enabled === true);
      setProblem('');
    } catch (e) {
      if (e instanceof SignedOut || mine !== seq.current) return;
      setProblem(sentenceOf(e, 'Skills could not be loaded.'));
    }
  }, [load]);

  useFocusEffect(useCallback(() => {
    setFocused(true);
    setError('');
    void refresh();
    return () => setFocused(false);
  }, [refresh]));

  useEffect(() => {
    if (!focused) return;
    const timer = setInterval(() => { void refresh(); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [focused, refresh]);

  // One action at a time, as on the desktop: a second Approve, Reject or Done waits for none, it is simply refused.
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    setError('');
    seq.current++;
    try {
      await fn();
    } catch (e) {
      if (!(e instanceof SignedOut)) setError(sentenceOf(e, 'That did not work. Try again.'));
    }
    setBusy(null);
    void refresh();
  };

  const setEnabled = (enabled: boolean) => run('switch', async () => {
    setStatus(readTunerStatus(await load(c => c.request<unknown>('PUT', '/skilltuner/settings', { enabled }))));
  });

  const approve = (s: Suggestion) => run(`approve:${s.id}`, async () => {
    const out = await load(c => c.request<{ skill?: { ref?: unknown; name?: unknown }; fit?: unknown }>('POST', `/skilltuner/suggestions/${encodeURIComponent(s.id)}/approve`, {}));
    const fit = readFit(out?.fit);
    const bots = offeredBots(readBots(await load(c => c.request<unknown>('GET', '/bots'))));
    const slug = typeof out?.skill?.ref === 'string' ? out.skill.ref : s.slug;
    const name = typeof out?.skill?.name === 'string' ? out.skill.name : s.name;
    setSuggestions(list => list?.filter(x => x.id !== s.id) ?? null);
    setChoosing(list => [...list, { slug, name, fit, bots, picks: initialPicks(bots, fit), progress: { confirmed: [], updated: [] }, error: '' }]);
    showToast(`${name} is installed.`);
  });

  const reject = (s: Suggestion) => run(`reject:${s.id}`, async () => {
    await load(c => c.request('POST', `/skilltuner/suggestions/${encodeURIComponent(s.id)}/reject`, {}));
    setSuggestions(list => list?.filter(x => x.id !== s.id) ?? null);
    setRejecting(null);
    showToast('Rejected. It will not be suggested again.');
  });

  const pick = (slug: string, id: string) => setChoosing(list => list.map(c => (c.slug !== slug ? c
    : { ...c, picks: c.picks.includes(id) ? c.picks.filter(x => x !== id) : [...c.picks, id] })));

  // Done: the bots' skills are read fresh first (an update replaces the whole list), then the fit is confirmed for the
  // first ticked bot it proposed and every other ticked bot is updated. A step that worked is not repeated on a retry.
  const done = (c: Choosing) => {
    if (busy) return;
    setBusy(`done:${c.slug}`);
    setError('');
    const progress: Progress = { confirmed: [...c.progress.confirmed], updated: [...c.progress.updated] };
    void (async () => {
      try {
        const bots = readBots(await load(x => x.request<unknown>('GET', '/bots')));
        const steps = nextSteps(c.fit, c.picks, bots, c.slug, progress);
        for (const id of steps.confirm) {
          await load(x => x.request('POST', `/fits/${encodeURIComponent(c.fit!.id)}/confirm`, { bot_id: id }));
          progress.confirmed.push(id);
        }
        for (const u of steps.update) {
          await load(x => x.request('PATCH', `/bots/${encodeURIComponent(u.id)}`, { skills: u.skills }));
          progress.updated.push(u.id);
        }
        if (c.fit && !progress.confirmed.length) {
          await load(x => x.request('POST', `/fits/${encodeURIComponent(c.fit!.id)}/deny`, {})).catch(() => undefined);
        }
        const names = [...progress.confirmed, ...progress.updated].map(id => bots.find(b => b.id === id)?.name || id);
        setChoosing(list => list.filter(x => x.slug !== c.slug));
        showToast(doneLine(names));
      } catch (e) {
        if (!(e instanceof SignedOut)) {
          const why = sentenceOf(e, 'Not every bot could be given the skill. Try again.');
          setChoosing(list => list.map(x => (x.slug === c.slug ? { ...x, progress, error: why } : x)));
        }
      }
      setBusy(null);
      void refresh();
    })();
  };

  const line = statusLine(status);
  const canSwitchOn = dreaming === true;

  return (
    <MainScreen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ gap: 16, padding: 16, paddingTop: 0, paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
        <T style={{ fontSize: 28, fontWeight: '600' }}>Skills</T>
        {!!problem && <T muted>{problem}</T>}
        {!online && !!status && <T muted>{OFFLINE}</T>}
        {choosing.map(c => (
          <Section key={c.slug} title={`Which bots should use ${c.name}?`}>
            {!c.bots.length ? <T muted>There is no bot to give it to.</T> : (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {c.bots.map(b => (
                  <Chip key={b.id} label={c.fit?.bot_ids.includes(b.id) ? `${b.name} (suggested)` : b.name}
                    on={c.picks.includes(b.id)} onPress={() => pick(c.slug, b.id)} />
                ))}
              </View>
            )}
            {!!c.error && <T style={{ color: t.dangerText }}>{c.error}</T>}
            <Button label={c.picks.length ? 'Done' : 'Done, no bot for now'} height={44} busy={busy === `done:${c.slug}`}
              disabled={!online || (!!busy && busy !== `done:${c.slug}`)} onPress={() => done(c)} />
          </Section>
        ))}
        {!!suggestions?.length && (
          <Section title="Suggested by SkillTuner">
            {suggestions.map((s, i) => (
              <Fragment key={s.id}>
                {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                <View style={{ gap: 6 }}>
                  <T style={{ fontSize: 16, fontWeight: '600' }}>{s.name}</T>
                  {!!s.use && <T>{s.use}</T>}
                  {!!s.topic && <T muted style={{ fontSize: 13 }}>{`For: ${s.topic}`}</T>}
                  <T muted style={{ fontSize: 13 }}>{cardSource(s)}</T>
                  {s.left_out && <T muted style={{ fontSize: 13 }}>{LEFT_OUT}</T>}
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    <Button label="Approve" height={40} busy={busy === `approve:${s.id}`} disabled={!online || !!busy}
                      onPress={() => void approve(s)} />
                    <Button label="Reject" kind="outline" height={40} disabled={!online || !!busy} onPress={() => setRejecting(s)} />
                  </View>
                </View>
              </Fragment>
            ))}
            <T muted style={{ fontSize: 13 }}>The original and converted text of each suggestion can be read on your computer.</T>
          </Section>
        )}
        {!status ? (!problem && <T muted>Loading…</T>) : (
          <Section title="SkillTuner">
            <T muted>While ZenBot dreams, SkillTuner looks for skills you keep needing and suggests them here.</T>
            <SwitchRow label="Look for new skills" value={status.enabled}
              disabled={!online || !!busy || (!status.enabled && !canSwitchOn)} onChange={v => void setEnabled(v)} />
            {!status.enabled && dreaming === false && <T muted style={{ fontSize: 13 }}>{NEED_DREAMING}</T>}
            {!!line && <T>{line}</T>}
            {!!error && <T style={{ color: t.dangerText }}>{error}</T>}
            <T muted style={{ fontSize: 13 }}>{PRIVACY}</T>
            <T muted style={{ fontSize: 13 }}>{REPOS_NOTE}</T>
          </Section>
        )}
        {!!catalog && (
          <Section title={`Installed skills (${catalog.length})`}>
            {!catalog.length ? <T muted>No skills yet.</T> : catalog.map((k, i) => (
              <Fragment key={k.ref}>
                {i > 0 && <View style={{ height: 1, backgroundColor: t.line }} />}
                <View style={{ gap: 2 }}>
                  <T style={{ fontSize: 15, fontWeight: '600' }}>{k.name}</T>
                  {!!k.use && <T muted style={{ fontSize: 13 }}>{k.use}</T>}
                </View>
              </Fragment>
            ))}
            <T muted style={{ fontSize: 13 }}>Giving a skill to a bot, recording one or removing one is done on your computer.</T>
          </Section>
        )}
      </ScrollView>
      <ConfirmSheet visible={!!rejecting} title={`Reject ${rejecting?.name ?? 'this skill'}?`} body="SkillTuner will not suggest it again."
        confirm="Reject" busy={!!rejecting && busy === `reject:${rejecting.id}`}
        onConfirm={() => { if (rejecting) void reject(rejecting); }} onCancel={() => { if (!busy) setRejecting(null); }} />
    </MainScreen>
  );
}
