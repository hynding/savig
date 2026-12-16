import { describe, expect, it } from 'vitest';
import { captionOverlaySvg, captionTextAt, captionsToSrt, captionsToVtt, defaultCaptionTrack, parseCaptions } from './captions';

const SRT = `1
00:00:01,000 --> 00:00:02,500
Hello <i>there</i>

2
00:00:02,000 --> 00:00:04,000
Second line
and more
`;

const VTT = `WEBVTT - demo

NOTE a comment --> with an arrow

intro
00:01.000 --> 00:02.500 align:start
<v Ann>Hi &amp; bye

00:00:03.000 --> 00:00:03.000
zero length, skipped
`;

describe('captions', () => {
  it('parses SRT and WebVTT into plain-text cues', () => {
    expect(parseCaptions(SRT)).toEqual([
      { start: 1, end: 2.5, text: 'Hello there' },
      { start: 2, end: 4, text: 'Second line\nand more' },
    ]);
    expect(parseCaptions(VTT)).toEqual([{ start: 1, end: 2.5, text: 'Hi & bye' }]);
    expect(() => parseCaptions('nothing here')).toThrow(/No captions/);
  });

  it('round-trips through SRT and VTT', () => {
    const cues = parseCaptions(SRT);
    expect(parseCaptions(captionsToSrt(cues))).toEqual(cues);
    expect(parseCaptions(captionsToVtt(cues))).toEqual(cues);
    expect(captionsToVtt(cues).startsWith('WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n')).toBe(true);
  });

  it('finds the text at a time, stacking overlaps', () => {
    const track = { id: 't', label: 'English', cues: parseCaptions(SRT) };
    expect(captionTextAt(track, 0.5)).toBe('');
    expect(captionTextAt(track, 1)).toBe('Hello there');
    expect(captionTextAt(track, 2.2)).toBe('Hello there\nSecond line\nand more');
    expect(captionTextAt(track, 4)).toBe('');
    expect(defaultCaptionTrack([track, { ...track, id: 'u', default: true }])!.id).toBe('u');
  });

  it('draws an escaped overlay for burned-in video', () => {
    const svg = captionOverlaySvg('Fish & <chips>', { width: 640, height: 360 });
    expect(svg).toContain('data-savig-captions');
    expect(svg).toContain('Fish &amp; &lt;chips&gt;');
    expect(captionOverlaySvg('', { width: 640, height: 360 })).toBe('');
  });
});
