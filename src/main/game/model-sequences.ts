/**
 * A model put under another model's path that numbers its sequences as that one does.
 *
 * Online the server picks a unit's animation in its own copy of the plain model and sends the
 * client a number: the place of the sequence in the model's name list (ASEQ
 * m_localSequenceNameArray), which also counts the clips a sequence plays under a name of its own.
 * A model from an item lists them in an order of its own. Infernus, Invoker's forged spirit, has 24
 * names where the plain spirit has 8, and number 2, the plain idle, is its turn_center: put under
 * the plain path as it is, the spirit would play its turns for its idle in a lobby.
 *
 * So the plain model's names come first, in the plain order, each matched to the item's sequence of
 * the same name (written any case, with or without underscores) or, failing that, of the same
 * activity (the plain run is Infernus's runx); the rest
 * follow in their own order, and every reference into the list is moved with its entry.
 *
 * A plain name with nothing left in the item to stand for it gets a stand-in: a copy of the item's
 * own sequence for that activity, under the plain name, so one clip answers to two numbers. The
 * flying donkey runs two ways (donkey_wings_run, donkey_wings_run_alt) and a courier flies one; the
 * plain donkey idles two ways and many couriers one. Without stand-ins those models were dropped
 * whole, and 143 of 216 couriers went back to the donkey for their flight, their walk or both
 * (#403). A name the server never sends, a part with no activity, holds its place with the item's
 * bind pose. A model with no run or no idle of its own still gets none: the donkey beats a courier
 * standing still while it travels.
 */
import { readKv3, numberOf, setNumber, type Kv3Block, type Kv3Node } from './kv3';
import { writeKv3 } from './kv3-write';
import { resourceBlock, resourceBlocks } from './resource';

type Num = Extract<Kv3Node, { kind: 'number' }>;
const member = (n: Kv3Node | undefined, key: string) => (n?.kind === 'object' ? n.members.get(key) : undefined);
const items = (n: Kv3Node | undefined) => (n?.kind === 'array' ? n.items : []);
const text = (n: Kv3Node | undefined) => (n?.kind === 'string' ? n.value : '');

/** A sequence's name and the activity it plays (the first ACT_ of its list), or null for none. */
function described(kv: Kv3Block) {
  return items(member(kv.root, 'm_localS1SeqDescArray')).map((d) => {
    const acts = items(member(d, 'm_activityArray')).map((a) => text(member(a, 'm_name'))).filter(Boolean);
    return {
      name: text(member(d, 'm_sName')),
      acts,
      act: acts.find((n) => n.startsWith('ACT_')) ?? null,
      desc: d,
    };
  });
}

/** Tokens of a sequence name, used to prefer the arcana sequence that mirrors a plain one. */
function nameTokens(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 1 && t !== 'anim' && t !== 'the' && t !== 'dota')
  );
}

function nameSimilarity(plain: string, candidate: string): number {
  const a = nameTokens(plain)
  const b = nameTokens(candidate)
  let score = 0
  for (const t of a) {
    if (b.has(t)) score += 1
    else if (t.length >= 4 && [...b].some((x) => x.length >= 4 && (x.includes(t) || t.includes(x)))) score += 0.35
  }
  return score
}

/** The numbers in a sequence that point into the name list: what it fetches and the layers it plays. */
function pointers(desc: Kv3Node): { node: Num; set(n: Num): void }[] {
  const out: { node: Num; set(n: Num): void }[] = [];
  const refs = member(member(desc, 'm_fetch'), 'm_localReferenceArray');
  if (refs?.kind === 'array') {
    // A typed array writes its items in its element's storage, and a 0 or 1 stored as a type has
    // none: a number with bytes put in among them shifted every value after it, and the model came
    // out unreadable (Brightskye, Spooly). Untyped, each item carries its own type.
    refs.items.forEach((r, i) => { if (r.kind === 'number') out.push({ node: r, set: (n) => { refs.items[i] = n; delete refs.element; } }); });
  }
  for (const layer of items(member(desc, 'm_autoLayerArray'))) {
    const r = member(layer, 'm_nLocalReference');
    if (r?.kind === 'number' && layer.kind === 'object') out.push({ node: r, set: (n) => { layer.members.set('m_nLocalReference', n); } });
  }
  return out;
}

/** A number written anew, for one stored as its type alone (a 0 or 1), which cannot take another value. */
const madeInt = (v: number): Num => {
  const raw = Buffer.alloc(4);
  raw.writeInt32LE(v);
  return { kind: 'number', type: 11, cell: null, typeAt: null, raw };
};

/** `v` as a number of the same type and width as `like`, which a typed array's lane needs. */
const madeLike = (like: Num, v: number): Num => {
  const width = like.cell?.width ?? like.raw?.length;
  if (!width) return madeInt(v);
  const raw = Buffer.alloc(width);
  if (width === 8) raw.writeBigInt64LE(BigInt(v));
  else raw.writeIntLE(v, 0, width);
  return { kind: 'number', type: like.type, cell: null, typeAt: null, raw };
};

/** The "<word>_" every one of these names starts with ("donkey_", "donkey_wings_"), or ''. */
function namePrefix(names: string[]): string {
  if (!names.length) return '';
  const lower = names.map((n) => n.toLowerCase());
  let prefix = lower[0].slice(0, lower[0].lastIndexOf('_') + 1);
  while (prefix && !lower.every((n) => n.startsWith(prefix))) prefix = prefix.slice(0, prefix.lastIndexOf('_', prefix.length - 2) + 1);
  return prefix;
}

/*
 * A sequence that plays no activity, found by its name without the plain model's own prefix:
 * the courier's "@donkey_turns_lookframe_0" is "@turns_lookFrame_0" in Murrissey and
 * "@run_turns_lookFrame_0" in Drodo, and "donkey_turns" their "turns" and "run_turns". Those
 * four were what left two couriers in three unnumbered, and so the plain donkey online.
 * The whole rest of the name first, then the end of one, at a word's start; "@" only for "@".
 */
function sameRest(names: string[], used: Set<number>, name: string, prefix: string): number {
  const at = name.startsWith('@') ? '@' : '';
  const rest = name.slice(at.length).toLowerCase();
  if (!prefix || !rest.startsWith(prefix) || rest === prefix) return -1;
  const tail = rest.slice(prefix.length);
  const free = names.map((n, i) => ({ n: n.toLowerCase(), i })).filter(({ n, i }) => !used.has(i) && n.startsWith('@') === !!at);
  const whole = free.find(({ n }) => n.slice(at.length) === tail);
  return (whole ?? free.find(({ n }) => n.endsWith(`_${tail}`)))?.i ?? -1;
}

/*
 * Any sequence left over, for a plain one that plays no activity and has no namesake in the model.
 * The server picks what a unit plays by activity, so it never sends the number of such a sequence:
 * it is a part another one plays (the donkey's turns, layered over its run), and the model's own
 * run plays its own parts, moved with it. Gama Sennin and the F2P courier have no turns at all.
 */
function spare(names: string[], used: Set<number>, name: string): number {
  const free = names.map((n, i) => ({ n, i })).filter(({ i }) => !used.has(i));
  return (free.find(({ n }) => n.startsWith('@') === name.startsWith('@')) ?? free[0])?.i ?? -1;
}

type Described = ReturnType<typeof described>[number];

/*
 * The item's sequence to copy for a plain one that has nothing left: the same activity, then the
 * same without _RARE (the donkey's IDLE_RARE is a courier's idle), then the idle for anything that
 * is neither a run nor an idle (a spawn, a capture). A part with no activity takes the bind pose.
 */
function standIn(seqs: Described[], act: string | null | undefined): Described | null {
  if (!act) {
    return seqs.find((s) => !s.act && /bind_?pose$/i.test(s.name))
      ?? seqs.find((s) => !s.act)
      ?? seqs.find((s) => !s.name.startsWith('@'))
      ?? seqs[0]
      ?? null;
  }
  const by = (a: string) => seqs.find((s) => s.act === a && !s.name.startsWith('@')) ?? seqs.find((s) => s.act === a) ?? null;
  const common = act.replace(/_RARE$/, '');
  // Io's arcana (Benevolent Companion) has no run clip of its own; its idle motion stands in
  // for run as well so every sequence number the server sends has a clip on the body.
  return by(act) ?? by(common) ?? (common === 'ACT_DOTA_IDLE' ? null : by('ACT_DOTA_IDLE'));
}

/* A copy of a sequence's tree. The numbers stay the original's nodes, so the copy's references
 * must be given new ones (madeInt), never written where they lie: that would move the original's. */
function copyTree(n: Kv3Node): Kv3Node {
  if (n.kind === 'object') return { ...n, members: new Map([...n.members].map(([k, v]) => [k, copyTree(v)])) };
  if (n.kind === 'array') return { ...n, items: n.items.map(copyTree) };
  return n;
}

/** A copy of a node tree: objects/arrays are cloned, leaf values (numbers/strings) stay shared as they are not changed. */
function cloneTree(n: Kv3Node): Kv3Node {
  if (n.kind === 'object') return { ...n, members: new Map([...n.members].map(([k, v]) => [k, cloneTree(v)])) }
  if (n.kind === 'array') return { ...n, items: n.items.map(cloneTree) }
  return n
}

/**
 * Copies the motion (animation fetch, weight list, layers, keys, foot motion) of sequence `from`
 * onto sequence `to`, keeping `to`'s name and activity list. Used after `numberedAs`: the server
 * online picks a plain sequence by number in the stock model's name list, while the item variant
 * (e.g. Desolation run: claws scraping the ground) is selected by its activity modifier. With the
 * stock index now naming `to`, it plays the animation of `from`.
 */
export function withMotionOf(model: Buffer, pairs: Array<[to: string, from: string]>): Buffer {
  try {
    if (!resourceBlocks(model).some((b) => b.name === 'ASEQ')) return model
    const block = resourceBlock(model, 'ASEQ')
    const kv = readKv3(block.data)
    const descs = items(member(kv.root, 'm_localS1SeqDescArray'))
    const byName = new Map<string, Extract<Kv3Node, { kind: 'object' }>>()
    for (const d of descs) {
      if (d.kind !== 'object') continue
      const name = text(member(d, 'm_sName')).toLowerCase()
      if (name) byName.set(name, d)
    }
    let changed = false
    for (const [toName, fromName] of pairs) {
      const to = byName.get(toName.toLowerCase())
      const from = byName.get(fromName.toLowerCase())
      if (!to || !from || to === from) continue
      for (const [key, value] of from.members) {
        if (key === 'm_sName' || key === 'm_activityArray') continue
        to.members.set(key, cloneTree(value))
      }
      changed = true
    }
    return changed ? block.replace(writeKv3(kv)) : model
  } catch {
    return model
  }
}

type SeqInfo = ReturnType<typeof described>[number];

/**
 * Picks the item sequence that should answer for a plain sequence of the same primary activity.
 * Prefers matching the full activity set after active item modifiers are taken off, the same
 * name/frame cues as the plain sequence, and sequences that actually use an active modifier.
 */
function pickByActivity(
  plainName: string,
  info: SeqInfo | undefined,
  seqs: SeqInfo[],
  names: string[],
  used: Set<number>,
  active: Set<string>,
): number {
  const act = info?.act;
  if (!act) return -1;
  const candidates = seqs.filter((s) => s.act === act && names.indexOf(s.name) >= 0 && !used.has(names.indexOf(s.name)));
  if (!candidates.length) return -1;
  if (candidates.length === 1) return names.indexOf(candidates[0].name);
  const plainActSet = new Set((info?.acts ?? []).filter((a) => a.startsWith('ACT_')).map((a) => a.toLowerCase()));
  const plainMods = new Set((info?.acts ?? []).filter((a) => !a.startsWith('ACT_')).map((a) => a.toLowerCase()));
  const harpoonEquipped = active.has('harpoon');
  const scored = candidates.map((cand) => {
    const rawActs = cand.acts.map((a) => a.toLowerCase());
    const hadActive = rawActs.filter((a) => active.has(a)).length;
    const hadHarpoon = harpoonEquipped && rawActs.includes('harpoon');
    const eff = cand.acts.filter((a) => !active.has(a.toLowerCase()));
    const effActs = eff.filter((a) => a.startsWith('ACT_')).map((a) => a.toLowerCase());
    const effMods = eff.filter((a) => !a.startsWith('ACT_')).map((a) => a.toLowerCase());
    const effActSet = new Set(effActs);
    const effModSet = new Set(effMods);
    const missingAct = [...plainActSet].filter((a) => !effActSet.has(a)).length;
    const extraAct = effActs.filter((a) => !plainActSet.has(a)).length;
    const missingMod = [...plainMods].filter((a) => !effModSet.has(a)).length;
    const extraMod = effMods.filter((a) => !plainMods.has(a)).length;
    const fit = missingAct * 5 + extraAct * 4 + missingMod * 4 + extraMod * 2.5;
    return { cand, hadActive, hadHarpoon, fit, sim: nameSimilarity(plainName, cand.name) };
  });
  // An exact-name stock sequence normally stays, unless the item has an active-modifier variant
  // that fits the plain activity at least as well (fiery_soul loadout over the plain loadout,
  // qop_2022 idle over the base idle). A non-active variant of the same activity must not take
  // an exact-name sequence's place just because it comes earlier in the list.
  const exact = scored.find((x) => x.cand.name.toLowerCase() === plainName.toLowerCase());
  const activeJustAsGood = exact ? scored.some((x) => x !== exact && x.hadActive > 0 && x.fit <= exact.fit + 1e-9) : false;
  let best = Infinity;
  let pick: SeqInfo | undefined;
  for (const x of scored) {
    // A sequence that uses the equipped item modifiers (harpoon for Golden Ripper, the ti7 arm
    // style, ...) is the clip authored for this loadout: it puts item sockets like Pudge's
    // hh_base into the hand. Prefer it over a plain sibling even when the sibling's name looks
    // more like the stock sequence (arc_mid_pudge_idle vs hh_idle, arc_high_pudge_loadout_ti7 vs
    // hh_loadout_ti7), as long as the effective activity set fits. Golden Ripper's harpoon clips
    // get an extra edge over other modified variants: only they pose the hook socket hh_base in
    // the hand (pudge_ti7_immortal_run_haste leaves it at the belt, pudge_hh_ti7_immortal_run_haste
    // keeps it in the hand).
    let score = x.fit - x.sim * 1.5 - x.hadActive * 3 - (x.hadHarpoon ? 3 : 0);
    if (x.cand.name.startsWith('@')) score += 10;
    if (x === exact && !activeJustAsGood) score -= 20;
    if (score < best - 1e-9) {
      best = score;
      pick = x.cand;
    }
  }
  return pick ? names.indexOf(pick.name) : -1;
}

/**
 * Plain stock sequence names whose index in `model` (already numbered as `plain`) now names another
 * sequence. Those stock duplicates stay in the model after renumbering and must not keep their
 * primary activity after asModel strips the item modifier, or the game would pick them instead of
 * the arcana variant that took their place. Plain names that already need an active modifier are
 * the item's own variants and are left for asModel to activate, not silenced.
 */
export function displacedSequenceNames(model: Buffer, plain: Buffer, activeModifiers: Iterable<string> = []): string[] {
  try {
    const read = (file: Buffer) => {
      const kv = readKv3(resourceBlock(file, 'ASEQ').data)
      const names = items(member(kv.root, 'm_localSequenceNameArray')).map(text)
      const byName = new Map<string, string[]>()
      for (const d of items(member(kv.root, 'm_localS1SeqDescArray'))) {
        const n = text(member(d, 'm_sName'))
        byName.set(n.toLowerCase(), items(member(d, 'm_activityArray')).map((a) => text(member(a, 'm_name'))).filter(Boolean))
      }
      return { names, byName }
    }
    const theirs = read(plain)
    const ours = read(model)
    const active = new Set([...activeModifiers].map((m) => m.toLowerCase()).filter(Boolean))
    const needsActive = (acts: string[] | undefined) => (acts ?? []).some((a) => active.has(a.toLowerCase()))
    // Targets that answer a plain sequence playable without the item's modifier must keep their
    // activity, even if their own plain index was remapped elsewhere (a persona model whose `attack`
    // answers the plain `attack_anim`, while the plain statue `attack` maps to `attack_effigy`).
    const protectedTargets = new Set<string>()
    for (let i = 0; i < theirs.names.length; i++) {
      const plainName = theirs.names[i]
      const got = ours.names[i]
      if (!plainName || !got) continue
      const acts = theirs.byName.get(plainName.toLowerCase())
      if (acts && !needsActive(acts)) protectedTargets.add(got.toLowerCase())
    }
    const keyOf = (acts: string[] | undefined) => [...new Set((acts ?? []).map((a) => a.toLowerCase()).filter(Boolean))].sort().join('|')
    // Sequences the item activates with an equipped modifier (harpoon, ...) define the effective
    // activity sets the game can choose. A leftover plain variant with the same effective set
    // would compete with them in the activity lookup (Pudge's arc_mid_pudge_idle / arc_pudge_loadout
    // next to hh_idle / hh_loadout), so it loses its activities unless it is the exact-name stock
    // sequence at its own stock slot (Lina's loadout_alt_facial).
    const activeKeys = new Set<string>()
    const harpoonKeys = new Set<string>()
    const exactStock = new Set<string>()
    for (let i = 0; i < theirs.names.length && i < ours.names.length; i++) {
      const plainName = theirs.names[i]
      const got = ours.names[i]
      if (plainName && got && plainName.toLowerCase() === got.toLowerCase()) exactStock.add(got.toLowerCase())
    }
    const harpoonActive = active.has('harpoon')
    for (const [name, acts] of ours.byName) {
      if (!acts.some((a) => active.has(a.toLowerCase()))) continue
      const eff = acts.filter((a) => !active.has(a.toLowerCase()))
      activeKeys.add(keyOf(eff))
      if (harpoonActive && acts.some((a) => a.toLowerCase() === 'harpoon')) harpoonKeys.add(keyOf(eff))
    }
    const out: string[] = []
    for (let i = 0; i < theirs.names.length; i++) {
      const plainName = theirs.names[i]
      const got = ours.names[i]
      if (!plainName || !got) continue
      const key = plainName.toLowerCase()
      if (got.toLowerCase() === key) continue
      // A plain-model sequence that already needs the item's modifier (Lina's fiery_soul loadout)
      // is the item variant itself, not a stock duplicate to silence: it is the one that should
      // become active once asModel takes the modifier off.
      const acts = theirs.byName.get(key) ?? []
      if (needsActive(acts)) continue
      if (protectedTargets.has(key)) continue
      if (!out.includes(key)) out.push(key)
    }
    // Leftover plain variants that would compete with an activated one for the same effective
    // activity set lose their activities unless they are an exact-name stock sequence. With
    // Golden Ripper the harpoon clips win over the arcana's own plain action variants: rare idle
    // (arc_idle_rare_buttscratch), attacks (arc_attack_alt_*) and the ti7 loadout move hh_base to
    // the belt/ground, while their harpoon versions keep the hook in the hand.
    for (const [name, acts] of ours.byName) {
      const key = name.toLowerCase()
      if (exactStock.has(key) || out.includes(key)) continue
      const raw = acts.map((a) => a.toLowerCase())
      const eff = acts.filter((a) => !active.has(a.toLowerCase()))
      const effKey = keyOf(eff)
      if (harpoonKeys.has(effKey) && !raw.includes('harpoon') && eff.some((a) => a.startsWith('ACT_'))) {
        out.push(key)
        continue
      }
      if (needsActive(acts)) continue
      if (eff.some((a) => a.startsWith('ACT_')) && activeKeys.has(effKey)) out.push(key)
    }
    // Sequences the item brings beyond the stock list were not placed at any stock index. If they
    // do not use an active modifier, their plain activity would let the game pick them over the
    // numbered stock slot (Pudge's arc_mid_pudge_idle next to hh_idle), so silence them too.
    const placed = new Set<string>()
    for (let i = 0; i < theirs.names.length && i < ours.names.length; i++) {
      const got = ours.names[i]
      if (got) placed.add(got.toLowerCase())
    }
    for (let i = theirs.names.length; i < ours.names.length; i++) {
      const extra = ours.names[i]
      if (!extra) continue
      const key = extra.toLowerCase()
      if (placed.has(key) || out.includes(key)) continue
      const acts = ours.byName.get(key)
      if (!acts || needsActive(acts)) continue
      out.push(key)
    }
    return out
  } catch {
    return []
  }
}

/**
 * `model` with its sequences numbered as `plain` numbers its own, or null where that cannot be
 * done: a plain run or idle with nothing in the model to play it, a list either one has not got,
 * or sequences of kinds this does not move the references of (multi, synth, command).
 */
export function numberedAs(model: Buffer, plain: Buffer, activeModifiers: Iterable<string> = []): Buffer | null {
  try {
    if (![model, plain].every((f) => resourceBlocks(f).some((b) => b.name === 'ASEQ'))) return null;
    const theirs = readKv3(resourceBlock(plain, 'ASEQ').data);
    const block = resourceBlock(model, 'ASEQ');
    const kv = readKv3(block.data);
    const list = member(kv.root, 'm_localSequenceNameArray');
    const plainList = member(theirs.root, 'm_localSequenceNameArray');
    if (list?.kind !== 'array' || plainList?.kind !== 'array') return null;
    for (const key of ['m_localMultiSeqDescArray', 'm_localSynthAnimDescArray', 'm_localCmdSeqDescArray']) {
      if (items(member(kv.root, key)).length) return null;
    }
    const names = list.items.map(text);
    const wanted = plainList.items.map(text);
    const active = new Set([...activeModifiers].map((m) => m.toLowerCase()).filter(Boolean));
    if (active.size === 0 && names.length === wanted.length && names.every((n, i) => n === wanted[i])) return model;

    const plainSeqs = described(theirs);
    const plainActs = new Map(plainSeqs.map((s) => [s.name, s.act]));
    const plainInfo = new Map(plainSeqs.map((s) => [s.name, s]));
    const seqs = described(kv);
    const used = new Set<number>();
    // "bindPose" is "bind_pose" in half of Invoker's spirits, and it plays no activity to find it by
    const loose = (n: string) => n.toLowerCase().replace(/[^a-z0-9@]/g, '');
    const prefix = namePrefix([...plainActs].filter(([, act]) => act).map(([n]) => n));
    // Plain sequences that play without any modifier (the stock animations the server picks without
    // the item) choose first, then plain cosmetic variants, then sequences that already require the
    // item's active modifier. Otherwise an injured or cosmetic variant listed earlier in the plain
    // model can consume the sequence a core animation needs (Anti-Mage's plain `attack` taken by
    // `attack_injured`, leaving `attack_anim` with `attack_fast`).
    const priorityOf = (name: string) => {
      const acts = plainInfo.get(name)?.acts ?? [];
      if (acts.some((a) => active.has(a.toLowerCase()))) return 2;
      if (acts.some((a) => !a.startsWith('ACT_'))) return 1;
      return 0;
    };
    const pickOrder = wanted.map((name, idx) => ({ name, idx })).sort((a, b) => priorityOf(a.name) - priorityOf(b.name) || a.idx - b.idx);
    const chosen: Array<number | { from: Described }> = new Array(wanted.length);
    for (const { name, idx } of pickOrder) {
      const info = plainInfo.get(name);
      const act = info?.act ?? plainActs.get(name);
      const compatible = (candidate: Described | undefined) => !!candidate && (!act || candidate.act === act);
      let at = -1;
      // A plain sequence with a primary activity only accepts a sequence of that same activity: a
      // same-named statue/effigy variant or another set's sequence must not take its place. Within
      // that activity pickByActivity prefers the variant using the item's active modifier (arcana
      // style, qop_2022, fiery_soul) and the closest name/activity set.
      if (act) at = pickByActivity(name, info, seqs, names, used, active);
      if (at === -1) {
        const exact = names.indexOf(name);
        if (exact !== -1 && !used.has(exact) && compatible(seqs.find((s) => s.name === names[exact]))) at = exact;
      }
      if (at === -1) {
        const near = names.findIndex((n, i) => !used.has(i) && loose(n) === loose(name));
        if (near !== -1 && compatible(seqs.find((s) => s.name === names[near]))) at = near;
      }
      if (at === -1) at = sameRest(names, used, name, prefix);
      if (at === -1 && !plainActs.get(name)) at = spare(names, used, name);
      if (at === -1) {
        const from = standIn(seqs, plainActs.get(name));
        if (!from) return null;
        chosen[idx] = { from };
        continue;
      }
      used.add(at);
      chosen[idx] = at;
    }
    const order: number[] = [];
    const standIns: { place: number; name: string; act: string | null; from: Described }[] = [];
    for (let idx = 0; idx < wanted.length; idx++) {
      const name = wanted[idx];
      const pick = chosen[idx];
      if (typeof pick === 'number') {
        order.push(pick);
        continue;
      }
      standIns.push({ place: order.length, name: names.includes(name) ? `${name}_d2mm` : name, act: plainActs.get(name) ?? null, from: pick.from });
      order.push(-1);
    }
    names.forEach((_, i) => { if (!used.has(i)) order.push(i); });
    const placeOf = new Map(order.flatMap((old, place) => (old < 0 ? [] : [[old, place] as const])));

    // the copies' references, read before any original is renumbered: they share its cells
    const copies = standIns.map((s) => {
      const desc = copyTree(s.from.desc);
      return { ...s, desc, refs: pointers(desc).map((p) => ({ p, old: numberOf(kv, p.node) })) };
    });

    for (const s of seqs) {
      for (const p of pointers(s.desc)) {
        const old = numberOf(kv, p.node);
        if (old < 0) continue;
        const place = placeOf.get(old);
        if (place === undefined) return null;
        if (place !== old && !setNumber(kv, p.node, place)) p.set(madeInt(place));
      }
    }
    const descs = member(kv.root, 'm_localS1SeqDescArray');
    if (copies.length && descs?.kind !== 'array') return null;
    for (const c of copies) {
      for (const { p, old } of c.refs) {
        const place = placeOf.get(old);
        if (place === undefined) return null;
        p.set(madeLike(p.node, place));
      }
      if (c.desc.kind !== 'object') return null;
      c.desc.members.set('m_sName', { kind: 'string', value: c.name });
      // played for the plain activity: a courier's idle standing in for the donkey's rare one is
      // its rare one now, as the donkey's was; a part with no activity keeps no activity, so a
      // placeholder copy of an idle/run clip cannot compete with the real animation
      if (!c.act) {
        const acts = member(c.desc, 'm_activityArray');
        if (acts?.kind === 'array') acts.items = [];
      } else if (c.act !== c.from.act) {
        for (const a of items(member(c.desc, 'm_activityArray'))) {
          if (a.kind === 'object' && text(member(a, 'm_name')).startsWith('ACT_')) { a.members.set('m_name', { kind: 'string', value: c.act }); break; }
        }
      }
      (descs as Extract<Kv3Node, { kind: 'array' }>).items.push(c.desc);
    }
    list.items = order.map((i, place) => (i < 0 ? { kind: 'string', value: copies.find((c) => c.place === place)!.name } : list.items[i]));
    return block.replace(writeKv3(kv));
  } catch {
    return null;
  }
}

