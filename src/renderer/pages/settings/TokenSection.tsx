// src/renderer/pages/settings/TokenSection.tsx
//
// start.gg API token (required for imports) and the optional Liquipedia key.
import { useState } from 'react';
import { Anchor, Badge, Button, Code, Group, PasswordInput, Stack, Text } from '@mantine/core';
import { IconCircleCheck, IconCircleX, IconExternalLink, IconPlugConnected } from '@tabler/icons-react';
import type { AppSettings, OkResult } from '../../../shared/api';
import { api } from '../../lib/api';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';
import { LiquipediaCredit, Panel } from '../../components/ui';
import { SettingRow } from './parts';

const TOKEN_DOCS = 'https://developer.start.gg/docs/authentication';

function storageNote(platform?: string) {
  if (platform === 'win32') return 'It is stored in your database, encrypted with your Windows account.';
  if (platform === 'darwin') return 'It is stored in your database, encrypted with your macOS keychain.';
  return 'It is stored in your database on this computer.';
}

export function TokenSection({ settings, platform, onSettings }: { settings: AppSettings; platform?: string; onSettings: (s: AppSettings) => void }) {
  const app = useApp();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  const [test, setTest] = useState<OkResult | null>(null);
  const [lpDraft, setLpDraft] = useState('');
  const [lpBusy, setLpBusy] = useState(false);

  const runTest = async () => {
    setBusy('test');
    setTest(null);
    try {
      setTest(await api.settings.testStartgg());
    } catch (err) {
      setTest({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    const token = draft.trim();
    if (!token) return;
    setBusy('save');
    try {
      onSettings(await api.settings.setToken('startgg', token));
      setDraft('');
      notifyOk('Checking it with start.gg…', 'Token saved');
    } catch (err) {
      notifyError(err, 'Couldn’t save the token');
      setBusy(null);
      return;
    }
    await runTest();
  };

  const remove = async () => {
    const { confirmed } = await app.confirm({
      title: 'Remove the start.gg token?',
      message: 'Imports, updates and player lookups stop working until you add a token again.',
      confirmLabel: 'Remove token',
      danger: true,
    });
    if (!confirmed) return;
    setBusy('remove');
    try {
      onSettings(await api.settings.setToken('startgg', null));
      setTest(null);
      notifyOk('The start.gg token was removed.');
    } catch (err) {
      notifyError(err);
    } finally {
      setBusy(null);
    }
  };

  const [reportBusy, setReportBusy] = useState(false);
  const [report, setReport] = useState<{ counts: Record<string, number>; untiered: number; flagged: Array<{ tournament: string; event: string; date: number; entrants: number; tier: string; lpTier: string; note: string }> } | null>(null);
  const loadReport = async () => {
    setReportBusy(true);
    try {
      setReport(await window.afgc.invoke('liquipedia:tierReport'));
    } catch (err) {
      notifyError(err);
    } finally {
      setReportBusy(false);
    }
  };
  const [tierBusy, setTierBusy] = useState(false);
  const [tiers, setTiers] = useState<{ fetched: number; matched: number; eventsWithTier: number; calls: number; guessed: { events: number; weekly: number; monthly: number; byTier: Record<string, number> }; games: Array<{ code: string; game: string | null; pages: number }>; unmatched: Array<{ pagename: string; name: string; date: string; tier: string; type: string }> } | null>(null);
  const runTiers = async () => {
    setTierBusy(true);
    try {
      setTiers(await window.afgc.invoke('liquipedia:syncTiers'));
      notifyOk('Liquipedia tiers saved to your events.');
    } catch (err) {
      notifyError(err);
    } finally {
      setTierBusy(false);
    }
  };
  const [playerBusy, setPlayerBusy] = useState(false);
  const [playersRes, setPlayersRes] = useState<{ fetched: number; linkedExact: number; linkedByName: number; filledCountry: number; filledTwitter: number; calls: number } | null>(null);
  const runPlayers = async () => {
    setPlayerBusy(true);
    try {
      setPlayersRes(await window.afgc.invoke('liquipedia:syncPlayers'));
      notifyOk('Liquipedia players linked to yours.');
    } catch (err) {
      notifyError(err);
    } finally {
      setPlayerBusy(false);
    }
  };
  const [probeBusy, setProbeBusy] = useState(false);
  const [probeText, setProbeText] = useState('');
  const runProbe = async () => {
    setProbeBusy(true);
    setProbeText('');
    try {
      const r = await window.afgc.invoke<{ file: string; ok: number; failed: number; notes: string[] }>('liquipedia:probe');
      setProbeText(`Done: ${r.ok} answered, ${r.failed} failed${r.notes.length ? ` (${r.notes.slice(0, 2).join('; ')})` : ''}. Saved to ${r.file}.`);
    } catch (err) {
      notifyError(err);
    } finally {
      setProbeBusy(false);
    }
  };

  const saveLiquipedia = async (value: string | null) => {
    setLpBusy(true);
    try {
      onSettings(await api.settings.setToken('liquipedia', value));
      setLpDraft('');
      notifyOk(value ? 'Liquipedia key saved.' : 'Liquipedia key removed.');
    } catch (err) {
      notifyError(err);
    } finally {
      setLpBusy(false);
    }
  };

  return (
    <Panel
      title="start.gg connection"
      tone={settings.startggTokenSet ? undefined : 'action'}
      actions={
        settings.startggTokenSet ? (
          <Badge color="mint" variant="light">
            Token saved
          </Badge>
        ) : (
          <Badge color="gold" variant="light">
            No token yet
          </Badge>
        )
      }
    >
      <Text size="sm" c="dimmed" maw={640} mb="md" style={{ lineHeight: 1.55 }}>
        Imports, updates and player lookups use your personal start.gg API token. {storageNote(platform)}{' '}
        <Anchor size="sm" component="button" type="button" onClick={() => api.app.openExternal(TOKEN_DOCS)} style={{ verticalAlign: 'baseline' }}>
          How to create a token
          <IconExternalLink size={13} style={{ marginLeft: 3, verticalAlign: -1 }} />
        </Anchor>
      </Text>

      <Stack gap="sm">
        {settings.startggTokenSet && (
          <Group gap="xs">
            <Text size="sm" c="dimmed">
              Current token
            </Text>
            <Code>{settings.startggTokenPreview}</Code>
          </Group>
        )}
        <Group gap="xs" align="flex-end" wrap="wrap">
          <PasswordInput
            label={settings.startggTokenSet ? 'Replace the token' : 'API token'}
            placeholder="Paste your token"
            value={draft}
            onChange={(e) => setDraft(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void save();
            }}
            w={380}
            autoComplete="off"
            spellCheck={false}
          />
          <Button onClick={save} disabled={!draft.trim()} loading={busy === 'save'}>
            Save
          </Button>
        </Group>
        <Group gap="xs">
          <Button
            variant="default"
            leftSection={<IconPlugConnected size={16} />}
            onClick={runTest}
            loading={busy === 'test'}
            disabled={!settings.startggTokenSet || busy === 'save'}
          >
            Test connection
          </Button>
          {settings.startggTokenSet && (
            <Button variant="subtle" color="red" c="red.4" onClick={remove} loading={busy === 'remove'}>
              Remove token
            </Button>
          )}
        </Group>
        {test && (
          <Group gap={6} wrap="nowrap" aria-live="polite">
            {test.ok ? <IconCircleCheck size={18} color="var(--afgc-mint)" /> : <IconCircleX size={18} color="#ff6b6b" />}
            <Text size="sm" c={test.ok ? 'mint.4' : 'red.4'} fw={500}>
              {test.message}
            </Text>
          </Group>
        )}
      </Stack>

      <div style={{ marginTop: 18, borderTop: '1px solid var(--afgc-line-soft)' }}>
        <SettingRow
          first
          label="Liquipedia API key"
          description={
            settings.liquipediaTokenSet
              ? `Optional. Saved (${settings.liquipediaTokenPreview}). Used to look up tournament and player details on Liquipedia.`
              : 'Optional. Only needed to look up tournament and player details on Liquipedia.'
          }
        >
          <Group gap="xs" wrap="nowrap">
            <PasswordInput
              placeholder={settings.liquipediaTokenSet ? 'Paste a new key' : 'Paste a key'}
              value={lpDraft}
              onChange={(e) => setLpDraft(e.currentTarget.value)}
              w={220}
              autoComplete="off"
              spellCheck={false}
              aria-label="Liquipedia API key"
            />
            <Button variant="default" onClick={() => saveLiquipedia(lpDraft.trim())} disabled={!lpDraft.trim()} loading={lpBusy}>
              Save
            </Button>
            {settings.liquipediaTokenSet && (
              <Button variant="subtle" color="gray" onClick={() => saveLiquipedia(null)} disabled={lpBusy}>
                Remove
              </Button>
            )}
          </Group>
        </SettingRow>
        {settings.liquipediaTokenSet && (
          <div style={{ marginTop: 10 }}>
            <div style={{ marginBottom: 8 }}>
              <LiquipediaCredit what="Event tiers, player details and past champions come" /> <span style={{ fontSize: 11, opacity: 0.7 }}>· read through their API only, fighters wiki.</span>
            </div>
            <Group gap="xs" wrap="nowrap" align="center">
              <Button size="xs" onClick={() => void runTiers()} loading={tierBusy}>
                Get tiers from Liquipedia
              </Button>
              <Text size="xs" c="dimmed">
                Liquipedia’s Tier 1–3 and Weekly / Monthly / Showmatch for your events (weeklies the app spots itself where Liquipedia has nothing). Data: Liquipedia. Weeklies then count less in the world rating, exhibitions not at all. Takes a minute or two. Data: Liquipedia.
              </Text>
            </Group>
            {tiers && (
              <div style={{ marginTop: 8, padding: 10, borderRadius: 6, background: 'rgba(0,0,0,0.18)' }}>
                <Text size="xs" fw={600}>
                  {tiers.eventsWithTier} events have Liquipedia’s tier ({tiers.matched} pages matched out of {tiers.fetched} fetched, {tiers.calls} calls). The ratings rebuild next time they run.
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  Of the {tiers.guessed.events} events Liquipedia doesn’t have, {tiers.guessed.weekly} look weekly and {tiers.guessed.monthly} monthly (the same series run every week or month).
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  Liquipedia games matched to yours:{' '}
                  {tiers.games
                    .filter((g) => g.game)
                    .map((g) => `${g.code} → ${g.game} (${g.pages})`)
                    .join(' · ') || 'none yet'}
                </Text>
                {tiers.unmatched.length > 0 && (
                  <>
                    <Text size="xs" c="dimmed" mt={6}>
                      Liquipedia events of your games that didn’t match an event of yours (maybe not imported, or named differently):
                    </Text>
                    <div style={{ maxHeight: 160, overflow: 'auto', marginTop: 2 }}>
                      {tiers.unmatched.map((u) => (
                        <Text key={u.pagename} size="xs">
                          {u.date} · {u.name} <Text span size="xs" c="dimmed">(Tier {u.tier || '?'}{u.type ? `, ${u.type}` : ''})</Text>
                        </Text>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
        {settings.liquipediaTokenSet && (
          <div style={{ marginTop: 12 }}>
            <Group gap="xs" wrap="nowrap" align="center">
              <Button size="xs" onClick={() => void runPlayers()} loading={playerBusy}>
                Get players from Liquipedia
              </Button>
              <Text size="xs" c="dimmed">
                Real names, teams and sponsors, nationality, earnings and socials for your players. Players are linked by the start.gg link on their Liquipedia page, else by an exact, one-of-a-kind tag. Fills a missing country or Twitter (your edits always win). About a minute. Data: Liquipedia.
              </Text>
            </Group>
            {playersRes && (
              <div style={{ marginTop: 8, padding: 10, borderRadius: 6, background: 'rgba(0,0,0,0.18)' }}>
                <Text size="xs" fw={600}>
                  {playersRes.linkedExact + playersRes.linkedByName} of your players linked ({playersRes.linkedExact} by their start.gg link, {playersRes.linkedByName} by tag), out of {playersRes.fetched} Liquipedia players ({playersRes.calls} calls).
                </Text>
                <Text size="xs" c="dimmed" mt={4}>
                  Filled {playersRes.filledCountry} missing countries and {playersRes.filledTwitter} missing Twitter handles. Players linked by tag say so in their window, where you can confirm or unlink them.
                </Text>
              </div>
            )}
          </div>
        )}
        <div style={{ marginTop: 12 }}>
          <Group gap="xs" wrap="nowrap" align="center">
            <Button variant="default" size="xs" onClick={() => void loadReport()} loading={reportBusy}>
              Event tiers
            </Button>
            <Text size="xs" c="dimmed">
              Every event’s tier from how strong its bracket was (SP, P+, P, S+, S, A+, A, B+, B, C, D), after UltRank’s system: entrants, where it was held, and the ranked players who came, ranked as of that month. Scaled to each game, worked out after each rankings update.
            </Text>
          </Group>
          {report && (
            <div style={{ marginTop: 8, padding: 10, borderRadius: 6, background: 'rgba(0,0,0,0.18)' }}>
              <Text size="xs" fw={600}>
                {['SP', 'P+', 'P', 'S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D', '—'].map((t) => `${t} ${report.counts[t] || 0}`).join(' · ')}
                {report.untiered ? ` · not tiered yet ${report.untiered} (upcoming, or rankings not updated since)` : ''}
              </Text>
              {report.flagged.length > 0 ? (
                <>
                  <Text size="xs" c="dimmed" mt={6}>
                    Far from Liquipedia’s tier (worth a look; often a side bracket matched to the main event’s page, or a tour stop with a thin bracket):
                  </Text>
                  <div style={{ maxHeight: 180, overflow: 'auto', marginTop: 2 }}>
                    {report.flagged.map((f, i) => (
                      <Text key={i} size="xs">
                        {new Date(f.date * 1000).toISOString().slice(0, 10)} · {f.tournament} — {f.event} <Text span size="xs" c="dimmed">({f.entrants} entrants: {f.note})</Text>
                      </Text>
                    ))}
                  </div>
                </>
              ) : (
                <Text size="xs" c="dimmed" mt={4}>
                  No events far from Liquipedia’s tier.
                </Text>
              )}
            </div>
          )}
        </div>
        {settings.liquipediaTokenSet && (
          <Group gap="xs" mt={8} wrap="nowrap" align="center">
            <Button variant="default" size="xs" onClick={() => void runProbe()} loading={probeBusy}>
              Check Liquipedia
            </Button>
            <Text size="xs" c="dimmed">
              {probeText || 'About a minute of small sample calls (fighting games only), saved to liquipedia-probe.json in the app’s data folder so the Liquipedia features can be built on the real data.'}
            </Text>
          </Group>
        )}
      </div>
    </Panel>
  );
}
