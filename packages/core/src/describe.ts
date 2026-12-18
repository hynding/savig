/** A compact, token-cheap textual summary of a Project, for an agent to reason over instead of
 *  parsing raw JSON. Pure; root + symbol assets covered. */
import { WIDTH_PRESETS, WIDTH_PRESET_IDS, computeProjectDuration, frameKeySpans, projectScenes, isSwatchLinked, scale9Of, describeDriverSource, CAMERA_FOCAL } from '@savig/engine';
import { textFieldPlaceholders, clipLabels } from '@savig/engine';
import { describePublish } from './publish';
import { unusedLibraryItems } from '@savig/engine';
import type { Asset, AudioClip, Behavior, TextAsset, Project, PropertyModifier, SceneObject, TimeMarker } from '@savig/engine';

function assetKind(project: Project, o: SceneObject): string {
  if (o.isGroup) return o.frames ? 'frames' : o.bone ? 'bone' : 'group';
  const a = project.assets.find((x) => x.id === o.assetId);
  return a ? a.kind : 'unknown';
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Notes on one line for describe (roadmap 15 slice 7): newlines shown as " / ", long notes cut. */
function quoteNotes(notes: string, max = 160): string {
  const flat = notes.trim().replace(/\s*\n\s*/g, ' / ');
  return JSON.stringify(flat.length > max ? `${flat.slice(0, max - 1)}…` : flat);
}

function markerList(markers: TimeMarker[] | undefined): string {
  return (markers ?? []).map((m) => `${JSON.stringify(m.label)}@${round(m.time)}s`).join(', ');
}

/** Rich text (roadmap 17): "wrap 240 justify lh 1.5 3 styled runs bold FIELD input→name". */
function richTextParts(a: TextAsset): string[] {
  const parts: string[] = [`text ${JSON.stringify(a.content.length > 60 ? `${a.content.slice(0, 59)}…` : a.content)}`];
  const fmt = [
    a.width !== undefined ? `wrap ${round(a.width)}` : '',
    a.align && a.align !== 'left' ? a.align : '',
    a.lineHeight !== undefined ? `lh ${round(a.lineHeight)}` : '',
    a.paragraphSpacing ? `para +${round(a.paragraphSpacing)}` : '',
    a.bold ? 'bold' : '',
    a.italic ? 'italic' : '',
    a.underline ? 'underline' : '',
    a.letterSpacing ? `tracking ${round(a.letterSpacing)}` : '',
    a.styles?.length ? `${a.styles.length} styled run${a.styles.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  if (fmt.length) parts.push(fmt.join(' '));
  if (a.field?.kind === 'dynamic') {
    const vars = textFieldPlaceholders(a.content);
    parts.push(`FIELD dynamic${vars.length ? ` shows {${vars.join('}, {')}}` : ' (no placeholders)'}`);
  } else if (a.field?.kind === 'input') {
    parts.push(`FIELD input→${a.field.variable}${a.field.maxChars ? ` max ${a.field.maxChars}` : ''}${a.field.restrict ? ` [${a.field.restrict}]` : ''}`);
  }
  return parts;
}

function describeObject(project: Project, o: SceneObject): string {
  const kind = assetKind(project, o);
  const tracks = Object.entries(o.tracks)
    .filter(([, kf]) => kf && kf.length > 0)
    .map(([prop, kf]) => `${prop}@[${kf!.map((k) => round(k.time)).join(',')}]`);
  const parts = [`#${o.zOrder} ${o.id} "${o.name}" (${kind})`];
  parts.push(`base x=${round(o.base.x)} y=${round(o.base.y)} s=${round(o.base.scaleX)}×${round(o.base.scaleY)} r=${round(o.base.rotation)}° op=${round(o.base.opacity)}${o.base.skewX ? ` skx=${round(o.base.skewX)}°` : ''}${o.base.skewY ? ` sky=${round(o.base.skewY)}°` : ''}${o.base.rotationX ? ` rx=${round(o.base.rotationX)}°` : ''}${o.base.rotationY ? ` ry=${round(o.base.rotationY)}°` : ''}`);
  if (o.parentId) parts.push(`parent=${o.parentId}`);
  if (o.frameKeyId) parts.push(`key=${o.frameKeyId}`);
  // Mask layers: a mask lists what it reveals; a masked object names its mask.
  if (o.isMask) {
    const targets = project.objects.filter((c) => c.maskedBy === o.id).map((c) => c.id);
    const mode = `${o.maskType === 'luminance' ? ', luminance' : ''}${o.maskInvert ? ', inverted' : ''}`;
    parts.push(`MASK (not drawn${mode}) ${o.maskInvert ? 'hides' : 'reveals'}: ${targets.length ? targets.join(', ') : 'nothing'}`);
  }
  if (o.maskedBy) parts.push(`maskedBy=${o.maskedBy}`);
  if (o.guide) parts.push('GUIDE (editor only, not exported)');
  // Button symbols: "BUTTON states: glow=over, pad=hit" (members not listed show in up/over/down).
  const sym = !o.isGroup ? project.assets.find((x) => x.id === o.assetId) : undefined;
  if (sym?.kind === 'symbol' && sym.button) {
    const custom = sym.objects.filter((c) => c.buttonStates).map((c) => `${c.id}=${c.buttonStates!.join('/') || 'never'}`);
    parts.push(`BUTTON${custom.length ? ` states: ${custom.join(', ')}` : ' (all content in up/over/down)'}`);
  }
  // 9-slice scaling: "9-SLICE insets l/t/r/b=10/10/10/10 in 120x40".
  if (sym?.kind === 'symbol') {
    // Movie-clip control (roadmap 20): the frame labels clipGoto can jump to.
    const labels = clipLabels(sym);
    if (labels.length) parts.push(`labels=[${labels.join(', ')}]`);
    const g = scale9Of(sym);
    if (g) parts.push(`9-SLICE insets l/t/r/b=${[g.left, g.top, g.right, g.bottom].map((v) => +v.toFixed(2)).join('/')} in ${+g.width.toFixed(2)}x${+g.height.toFixed(2)}`);
  }
  if (o.blendMode) parts.push(`blend=${o.blendMode}`);
  // Layer opacity (roadmap 18): a translucent or fading group fades everything in it.
  if (o.isGroup && (o.base.opacity !== 1 || o.tracks.opacity?.length)) {
    parts.push(`layer opacity=${o.tracks.opacity?.length ? `keyed@[${o.tracks.opacity.map((k) => `${round(k.time)}:${round(k.value)}`).join(',')}]` : round(o.base.opacity)}`);
  }
  // Camera depth (roadmap 16): "depth=1000 (pans 50%)" / "ATTACHED to camera".
  // Accessibility (roadmap 19): a11y="Play" tab=1, or a11y=hidden.
  if (o.a11y?.hidden) parts.push('a11y=hidden');
  else if (o.a11y) parts.push([o.a11y.name ? `a11y=${JSON.stringify(o.a11y.name)}` : 'a11y', o.a11y.tabIndex ? `tab=${o.a11y.tabIndex}` : '', o.a11y.description ? 'described' : ''].filter(Boolean).join(' '));
  // Layer parenting (roadmap 20): "follows=arm" (its x / y / rotation / scale are in arm's space).
  if (o.followId && !o.parentId) parts.push(`follows=${o.followId}`);
  if (o.attachToCamera) parts.push('ATTACHED to camera');
  else if (typeof o.depth === 'number') parts.push(`depth=${o.depth} (pans ${Math.round((CAMERA_FOCAL / (CAMERA_FOCAL + o.depth)) * 100)}%)`);
  if (o.tags?.length) parts.push(`tags=[${o.tags.join(', ')}]`);
  if (o.notes) parts.push(`notes: ${quoteNotes(o.notes)}`);
  // Property modifiers: "x~wiggle(10@2Hz) rotation~pingpong".
  parts.push(...modifierParts(o.modifiers));
  // Drivers: "y<=Sales:units(x2+10)" per driven property (its keys hold the baked values).
  for (const [prop, d] of Object.entries(o.drivers ?? {})) {
    if (!d) continue;
    const shape = [d.scale !== undefined && d.scale !== 1 ? `x${d.scale}` : '', d.offset ? `${d.offset > 0 ? '+' : ''}${d.offset}` : '', d.smoothing ? ` smooth ${d.smoothing}s` : '', d.mode === 'add' ? ' add' : ''].join('');
    parts.push(`${prop}<=${describeDriverSource(d.source, project.assets).replace(': ', ':')}${shape ? `(${shape.trim()})` : ''}`);
  }
  const img = !o.isGroup ? project.assets.find((x) => x.id === o.assetId) : undefined;
  if (img?.kind === 'image') parts.push(`image ${img.width}×${img.height}px ${img.mimeType.slice(6)}`);
  // Bitmap fill (roadmap 18): "fill=picture img1 (Bricks) scale 2 rot 45".
  if (img?.kind === 'vector' && img.style.fillBitmap) {
    const f = img.style.fillBitmap;
    const pic = project.assets.find((x) => x.id === f.imageId);
    const tf = [f.x || f.y ? `offset ${round(f.x ?? 0)},${round(f.y ?? 0)}` : '', f.scale !== undefined ? `scale ${round(f.scale)}` : '', f.rotation ? `rot ${round(f.rotation)}` : ''].filter(Boolean).join(' ');
    parts.push(`fill=picture ${f.imageId}${pic ? ` (${pic.name})` : ' (missing)'}${tf ? ` ${tf}` : ''}`);
  }
  if (o.skin) {
    // Dominant bone per node ("weights Bone1×12 Bone2×9"), so painted weights are visible.
    const lead = new Map<string, number>();
    for (const row of o.skin.weights) {
      let b = 0;
      row.forEach((w, i) => { if (w > (row[b] ?? 0)) b = i; });
      const id = o.skin.bones[b];
      if (id) lead.set(id, (lead.get(id) ?? 0) + 1);
    }
    parts.push(`skin → ${o.skin.bones.join(', ')}${lead.size ? ` (leads: ${[...lead].map(([id, n]) => `${id}×${n}`).join(' ')})` : ''}`);
  }
  // Asset Warp (roadmap 18): "warp pins=3 (keyed: p2@[0,1])".
  if (o.pinWarp?.pins.length) {
    const keyed = o.pinWarp.pins.filter((p) => p.xTrack?.length || p.yTrack?.length).map((p) => `${p.id}@[${[...new Set([...(p.xTrack ?? []), ...(p.yTrack ?? [])].map((k) => round(k.time)))].join(',')}]`);
    parts.push(`warp pins=${o.pinWarp.pins.length} [${o.pinWarp.pins.map((p) => p.id).join(', ')}]${keyed.length ? ` keyed: ${keyed.join(' ')}` : ''}`);
  }
  if (img?.kind === 'text') parts.push(...richTextParts(img));
  if (o.textAnimator) {
    const a = o.textAnimator;
    const from = Object.entries(a.from).map(([k, v]) => `${k} ${v}`).join(', ');
    parts.push(`text-anim ${a.direction === 'out' ? 'out' : 'in'} by ${a.by} @${a.start}s stagger ${a.stagger}s dur ${a.duration}s${a.order && a.order !== 'forward' ? ` ${a.order}` : ''}${from ? ` from {${from}}` : ''}`);
  }
  // Filters: stack order, "(off)" when disabled, animated params in brackets.
  if (o.filters?.length) {
    const fs = o.filters.map((f) => {
      const anim = Object.entries(o.filterTracks ?? {})
        .filter(([k, t]) => k.startsWith(`${f.id}.`) && t.length > 0)
        .map(([k, t]) => `${k.slice(f.id.length + 1)}@[${t.map((x) => round(x.time)).join(',')}]`);
      return `${f.kind}:${f.id}${f.enabled === false ? ' (off)' : ''}${anim.length ? ` [${anim.join(' ')}]` : ''}`;
    });
    parts.push(`filters: ${fs.join(', ')}`);
  }
  if (o.isGroup && o.bone) {
    // Bones: rest length/direction, limits, pin, then what hangs off it (child bones + drawings).
    const b = o.bone;
    const kids = project.objects.filter((c) => c.parentId === o.id).sort((x, y) => x.zOrder - y.zOrder).map((c) => c.id);
    const limits = b.min !== undefined || b.max !== undefined ? ` limits ${b.min !== undefined ? `${round(b.min)}°` : '-∞'}..${b.max !== undefined ? `${round(b.max)}°` : '∞'}` : '';
    parts.push(`bone len=${round(b.length)} angle=${round(b.angle)}° joint=(${round(o.anchorX)},${round(o.anchorY)})${limits}${b.pinned ? ' pinned' : ''}${b.spring && b.spring.strength > 0 ? ` spring=${round(b.spring.strength)}/${round(b.spring.damping)}` : ''}${kids.length ? ` → ${kids.join(', ')}` : ''}`);
  }
  if (o.frames) {
    // Each key's held span [start, end) and how many drawings (direct children) it shows.
    const keys = frameKeySpans(o.frames).map((k) => {
      const n = project.objects.filter((c) => c.parentId === o.id && c.frameKeyId === k.id).length;
      const key = o.frames!.keys.find((x) => x.id === k.id);
      const label = key?.label;
      const e = key?.tween?.easing;
      const nh = key?.tween?.hints?.length ?? 0;
      const tween = key?.tween ? ` →tween${e && e !== 'linear' ? `(${typeof e === 'string' ? e : 'bezier'})` : ''}${nh ? ` hints×${nh}` : ''}` : '';
      return `${k.id}${label ? ` "${label}"` : ''} ${round(k.start)}–${round(k.end)}s ${n ? `${n} obj${n === 1 ? '' : 's'}` : 'blank'}${tween}`;
    });
    parts.push(`frames end=${round(o.frames.end)}s keys: ${keys.join(', ')}`);
  }
  if (o.shapeBase) parts.push(`shape ${Object.entries(o.shapeBase).map(([k, v]) => `${k}=${round(v as number)}`).join(' ')}`);
  if (tracks.length) parts.push(`tracks: ${tracks.join(' ')}`);
  if (o.shapeTrack?.length) parts.push(`morph@[${o.shapeTrack.map((k) => round(k.time)).join(',')}]`);
  if (o.motionPath) parts.push('motion-path');
  // Variable-width stroke: the matching preset name, else the stations as t:w.
  const asset = project.assets.find((x) => x.id === o.assetId);
  const profile = asset?.kind === 'vector' ? asset.style.widthProfile : undefined;
  if (profile?.length) {
    const preset = WIDTH_PRESET_IDS.find((id) => JSON.stringify(WIDTH_PRESETS[id]) === JSON.stringify(profile));
    parts.push(`width ${preset ?? profile.map((s) => `${round(s.t)}:${round(s.w)}`).join(' ')}`);
  }
  if (asset?.kind === 'vector' && asset.style.strokeScale) parts.push(`stroke-scale ${asset.style.strokeScale}`);
  if (asset?.kind === 'vector' && asset.style.strokeBrush) {
    const b = asset.style.strokeBrush;
    const name = project.assets.find((x) => x.id === b.assetId)?.name;
    parts.push(`brush ${b.mode} "${b.assetId}"${name ? ` (${name})` : ' (missing)'}${b.scale !== undefined ? ` scale=${round(b.scale)}` : ''}${b.spacing !== undefined ? ` spacing=${round(b.spacing)}` : ''}${b.flip ? ' flipped' : ''}`);
  }
  if (o.symbolTime || o.symbolTimeTrack?.length) parts.push('time-remapped');
  if (o.trim) {
    const tracks = (['start', 'end', 'offset'] as const)
      .map((p) => ({ p, track: o.trim![`${p}Track` as const] }))
      .filter((x) => x.track?.length)
      .map((x) => `${x.p}@[${x.track!.map((k) => round(k.time)).join(',')}]`);
    parts.push(`trim ${round(o.trim.start)}..${round(o.trim.end)}${tracks.length ? ' ' + tracks.join(' ') : ''}`);
  }
  if (o.repeat) {
    const r = o.repeat;
    const bits: string[] = [];
    if (r.dx !== 0 || r.dy !== 0) bits.push(`${round(r.dx)},${round(r.dy)}`);
    if (r.rotate !== 0) bits.push(`${round(r.rotate)}°`);
    if (r.scale !== 1) bits.push(`×${round(r.scale)}`);
    if (r.stagger !== 0) bits.push(`stagger ${round(r.stagger)}s`);
    parts.push(`repeat ×${r.count}${bits.length ? ` (${bits.join(', ')})` : ''}`);
  }
  return '  ' + parts.join(' | ');
}

function assetCounts(assets: Asset[]): string {
  const by: Record<string, number> = {};
  for (const a of assets) by[a.kind] = (by[a.kind] ?? 0) + 1;
  return Object.entries(by)
    .map(([k, n]) => `${n} ${k}`)
    .join(', ') || 'none';
}

/** ": setVar, clipPlay(inst)" — each action's kind and its target (roadmap 20). */
function actionKinds(actions: Behavior['actions']): string {
  if (!actions.length) return '';
  return `: ${actions.map((a) => `${a.kind}${a.args?.targetId ? `(${a.args.targetId})` : a.args?.name ? `(${a.args.name})` : ''}`).join(', ')}`;
}

/** Interactions block (M9): variable list, then a summary line per object behavior and per global
 *  handler. Cross-scene (behaviors are project-wide, not per-scene) via `projectScenes`, which also
 *  covers the no-`scenes` single-scene case uniformly. Omitted entirely when there is no
 *  `interactions` model — mirrors the audio block's "only when non-empty" convention. */
function describeInteractions(project: Project): string[] {
  const model = project.interactions;
  const variables = model?.variables ?? [];
  const handlers = model?.handlers ?? [];
  // Object `.behaviors` is a SEPARATE field from `project.interactions` (SceneObject, not
  // InteractionModel) — a project can have object behaviors with no `interactions` model at all,
  // so the block's presence is gated on ANY interactivity, not just a truthy model.
  const objectLines: string[] = [];
  for (const scene of projectScenes(project)) {
    for (const o of scene.objects) {
      for (const b of o.behaviors ?? []) {
        objectLines.push(`  - "${o.name}": ${b.event} → ${b.actions.length} action(s)${actionKinds(b.actions)}`);
      }
    }
  }
  if (variables.length === 0 && handlers.length === 0 && objectLines.length === 0) return [];
  const lines: string[] = [`Interactions: ${variables.length} variable(s), ${handlers.length} handler(s)`];
  for (const v of variables) lines.push(`  - ${v.name} = ${v.initial}`);
  lines.push(...objectLines);
  for (const b of handlers) {
    const qualifier = b.key ?? b.sceneId;
    lines.push(`  - ${b.event}${qualifier ? `[${qualifier}]` : ''} → ${b.actions.length} action(s)${actionKinds(b.actions)}`);
  }
  return lines;
}

/** Human/agent-readable one-screen summary: meta, computed duration, assets, and every object
 *  (z-ordered) with its base transform + animated track times. */
/** "x~wiggle(10@2Hz) rotation~pingpong" per modified channel. */
function modifierParts(mods: Partial<Record<string, PropertyModifier>> | undefined): string[] {
  const out: string[] = [];
  for (const [prop, m] of Object.entries(mods ?? {})) {
    const bits = [m?.wiggle ? `wiggle(${m.wiggle.amplitude}@${m.wiggle.frequency}Hz${m.wiggle.seed ? ` seed ${m.wiggle.seed}` : ''})` : '', m?.loop ?? ''].filter(Boolean);
    if (bits.length) out.push(`${prop}~${bits.join('+')}`);
  }
  return out;
}

/** Sound sync, repeats, symbol and button sounds (roadmap 19), only when any are used. */
function describeSounds(project: Project): string[] {
  const lines: string[] = [];
  const clipNote = (c: AudioClip) =>
    [c.sync && c.sync !== 'stream' ? c.sync : '', c.loop ? 'loop' : c.repeat ? `×${c.repeat}` : ''].filter(Boolean).join(' ');
  const noted = project.audioClips.filter((c) => clipNote(c));
  if (noted.length) lines.push(`  - sync/repeats: ${noted.map((c) => `"${c.id}" ${clipNote(c)}`).join(', ')}`);
  for (const a of project.assets) {
    if (a.kind !== 'symbol') continue;
    const name = (id: string) => project.assets.find((x) => x.id === id)?.name ?? id;
    if (a.audioClips?.length) {
      lines.push(`Symbol sounds "${a.name}": ${a.audioClips.map((c) => `${name(c.assetId)} @${round(c.startTime)}s${clipNote(c) ? ' ' + clipNote(c) : ''}`).join(', ')}`);
    }
    const bs = Object.entries(a.buttonSounds ?? {}).filter(([, id]) => id);
    if (bs.length) lines.push(`Button sounds "${a.name}": ${bs.map(([st, id]) => `${st} ${name(id!)}`).join(', ')}`);
  }
  return lines;
}

export function describeProject(project: Project): string {
  const { meta } = project;
  const duration = computeProjectDuration(project);
  const lines: string[] = [];
  lines.push(`Short "${meta.name}" — ${meta.width}×${meta.height} @ ${meta.fps}fps · duration ${round(duration)}s (${meta.durationMode})${meta.loop ? ' · loop' : ''}`);
  lines.push(`Assets (${project.assets.length}): ${assetCounts(project.assets)}`);
  if (project.audioClips.length || project.audioTracks?.length) {
    const tracks = project.audioTracks ?? [];
    const trackIds = new Set(tracks.map((t) => t.id));
    const untracked = project.audioClips.filter((c) => !c.trackId || !trackIds.has(c.trackId));
    lines.push(`Audio: ${project.audioClips.length} clip(s), ${tracks.length} track(s)`);
    if (untracked.length) lines.push(`  - [default lane] ${untracked.length} clip(s)`);
    for (const t of tracks) {
      const n = project.audioClips.filter((c) => c.trackId === t.id).length;
      const flags = [t.muted ? 'muted' : '', t.solo ? 'solo' : ''].filter(Boolean).join(' ');
      const fx = [t.pan ? `pan ${t.pan}` : '', t.filter ? `${t.filter.kind}@${t.filter.frequency}Hz` : ''].filter(Boolean).join(' · ');
      lines.push(`  - "${t.name}" ${n} clip(s) · gain ${t.gain}${flags ? ' · ' + flags : ''}${fx ? ' · ' + fx : ''}`);
    }
  }
  lines.push(...describeSounds(project));
  // Captions (roadmap 19): one line per track.
  for (const t of project.captions ?? []) {
    const last = t.cues[t.cues.length - 1];
    lines.push(`Captions "${t.label}" (${t.id}${t.lang ? `, ${t.lang}` : ''}${t.default ? ', default' : ''}): ${t.cues.length} cue(s), ${round(t.cues[0]?.start ?? 0)}s-${round(last?.end ?? 0)}s`);
  }
  lines.push(...describeInteractions(project));
  if (project.tags?.length) lines.push(`Tags: ${project.tags.join(', ')}`);
  if (project.notes) lines.push(`Notes: ${quoteNotes(project.notes, 400)}`);
  if (project.markers?.length) lines.push(`Markers: ${markerList(project.markers)}`);
  if (project.guides?.length) lines.push(`Guides: ${project.guides.map((g) => `${g.axis}=${g.pos}`).join(', ')}`);
  lines.push(...describeLibraryFolders(project));
  lines.push(...describePublish(project));
  // Library management (roadmap 17): what Delete Unused would remove.
  const unused = unusedLibraryItems(project);
  if (unused.length) {
    const names = unused.map((id) => JSON.stringify(project.assets.find((a) => a.id === id)!.name));
    lines.push(`Unused library items (${unused.length}): ${names.slice(0, 12).join(', ')}${names.length > 12 ? ', …' : ''}`);
  }
  lines.push(...describeSwatches(project));
  // Saved eases (roadmap 18): usable by name wherever an easing is accepted.
  if (project.eases?.length) {
    lines.push(`Saved eases: ${project.eases.map((e) => `"${e.name}" cubic-bezier(${[e.easing.p1, e.easing.p2, e.easing.p3, e.easing.p4].map(round).join(', ')})`).join('; ')}`);
  }
  const tables = project.assets.filter((a) => a.kind === 'data');
  if (tables.length) lines.push(`Data tables: ${tables.map((t) => `${t.id} "${t.name}" ${t.rows.length} rows [${t.columns.join(', ')}]`).join('; ')}`);
  const camMods = modifierParts(project.camera?.modifiers);
  if (camMods.length) lines.push(`Camera modifiers: ${camMods.join(' ')}`);
  if (project.scenes) {
    lines.push(`Scenes (${project.scenes.length}):`);
    for (const s of project.scenes) {
      lines.push(`  - "${s.name}" ${s.duration}s, ${s.objects.length} objs${s.tags?.length ? ` · tags=[${s.tags.join(', ')}]` : ''}`);
      if (s.notes) lines.push(`    notes: ${quoteNotes(s.notes, 400)}`);
      if (s.markers?.length) lines.push(`    markers: ${markerList(s.markers)}`);
    }
  } else {
    lines.push(`Objects (${project.objects.length}):`);
    for (const o of [...project.objects].sort((a, b) => a.zOrder - b.zOrder)) {
      lines.push(describeObject(project, o));
    }
  }
  return lines.join('\n');
}

/** Color swatches (roadmap 12): one line per swatch; a global one names the objects linked to it. */
function describeSwatches(project: Project): string[] {
  const swatches = project.swatches ?? [];
  if (!swatches.length) return [];
  const out = ['Swatches:'];
  for (const sw of swatches) {
    let line = `  - "${sw.name}" [${sw.id}] ${sw.color}`;
    if (sw.global) {
      const linked: string[] = [];
      for (const o of project.objects) {
        const a = o.assetId ? project.assets.find((x) => x.id === o.assetId) : undefined;
        if (!a) continue;
        for (const paint of ['fill', 'stroke'] as const) if (isSwatchLinked(a, paint, sw)) linked.push(`${o.id}.${paint}`);
      }
      line += ` global${linked.length ? ` -> ${linked.join(', ')}` : ' (unused)'}`;
    }
    out.push(line);
  }
  return out;
}

/** Library folders (roadmap 11): one line per folder, indented by depth, naming what it holds. */
function describeLibraryFolders(project: Project): string[] {
  const folders = project.libraryFolders ?? [];
  if (!folders.length) return [];
  const ids = new Set(folders.map((f) => f.id));
  const out = ['Library folders:'];
  const walk = (parent: string | undefined, depth: number, seen: Set<string>) => {
    for (const f of folders) {
      const p = f.parentId !== undefined && ids.has(f.parentId) ? f.parentId : undefined;
      if (p !== parent || seen.has(f.id)) continue;
      const items = project.assets.filter((a) => 'folderId' in a && a.folderId === f.id).map((a) => `"${a.name}"`);
      out.push(`${'  '.repeat(depth + 1)}- "${f.name}" [${f.id}]${items.length ? ': ' + items.join(', ') : ''}`);
      walk(f.id, depth + 1, new Set([...seen, f.id]));
    }
  };
  walk(undefined, 0, new Set());
  return out;
}
